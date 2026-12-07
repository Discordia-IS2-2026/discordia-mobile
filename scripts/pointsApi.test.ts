import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@discordia/core';
import type * as Core from '@discordia/core';
import { isPointCheckoutUrl, pointsApi } from '../src/points/api';

vi.mock('@discordia/core', async (original) => ({
  ...(await original<typeof Core>()),
  getAuthHeaders: () => ({ Authorization: 'Bearer test-access' }),
}));
const id = '11111111-1111-4111-8111-111111111111';
const packageId = '22222222-2222-4222-8222-222222222222';
const purchase = {
  id,
  packageId,
  packageName: 'Un paquete',
  points: '550',
  amountMinor: '500000',
  currency: 'ARS',
  status: 'PENDING_PAYMENT',
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 1800000).toISOString(),
  creditedAt: null,
  reviewRequired: false,
  checkout: {
    status: 'READY',
    checkoutUrl: 'https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=ORD123',
  },
};
describe('Points API through authenticated Gateway', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('aborts a timed-out POST without retrying it or changing its key', async () => {
    vi.useFakeTimers();
    const post = vi.spyOn(apiClient, 'post').mockImplementation(
      (_path, _body, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Timed out', 'AbortError')),
            { once: true },
          );
        }),
    );
    const result = pointsApi.start(packageId, 'preserved-key').catch((error) => error);
    await vi.advanceTimersByTimeAsync(20000);
    expect(await result).toBeInstanceOf(DOMException);
    expect(post).toHaveBeenCalledTimes(1);
    expect(new Headers(post.mock.calls[0][2]?.headers).get('Idempotency-Key')).toBe(
      'preserved-key',
    );
  });
  it('POST contains only packageId and reuses the caller key, with authentication and cancellation', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: purchase });
    await pointsApi.start(packageId, 'points-same-key');
    await pointsApi.start(packageId, 'points-same-key');
    for (const [path, body, options] of post.mock.calls) {
      expect(path).toBe('/billing/me/point-purchases');
      expect(body).toEqual({ packageId });
      expect(new Headers(options?.headers).get('Idempotency-Key')).toBe('points-same-key');
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer test-access');
      expect(options?.signal).toBeDefined();
    }
  });
  it('consumes dynamic packages and int64 strings, never a direct Billing URL', async () => {
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: [
          {
            id: packageId,
            code: 'custom',
            name: 'Oferta',
            points: '550',
            amountMinor: '500000',
            currency: 'ARS',
          },
        ],
      })
      .mockResolvedValueOnce({ data: { balance: '9223372036854775807', version: '12' } })
      .mockResolvedValueOnce({ data: purchase });
    expect((await pointsApi.packages())[0].code).toBe('custom');
    expect((await pointsApi.wallet()).balance).toBe('9223372036854775807');
    expect((await pointsApi.purchase(id)).id).toBe(id);
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/billing/point-packages',
      '/billing/me/wallet',
      `/billing/me/point-purchases/${id}`,
    ]);
  });
  it('validates envelopes, purchase identity and safe checkout host/path before redirect', async () => {
    const get = vi.spyOn(apiClient, 'get');
    for (const data of [
      null,
      { ...purchase, id: packageId },
      { ...purchase, points: 550 },
      { ...purchase, status: 'unknown' },
      { ...purchase, checkout: { status: 'READY', checkoutUrl: 'https://evil.example/pay' } },
    ]) {
      get.mockResolvedValueOnce({ data });
      await expect(pointsApi.purchase(id)).rejects.toThrow();
    }
    for (const url of [
      'javascript:alert(1)',
      'https://mercadopago.com.ar.evil.test/checkout/v1/redirect?order_id=ORD',
      'https://user:secret@mercadopago.com.ar/checkout/v1/redirect?order_id=ORD',
      'https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_id=123',
    ])
      expect(isPointCheckoutUrl(url)).toBe(false);
    expect(isPointCheckoutUrl(purchase.checkout.checkoutUrl)).toBe(true);
  });
  it('paginates with the server cursor and rejects stale/non-progressing ledger pages', async () => {
    const movement = {
      id,
      type: 'POINT_PURCHASE',
      delta: '100',
      balanceAfter: '100',
      version: '2',
      originType: 'point.purchase',
      originId: packageId,
      createdAt: new Date().toISOString(),
    };
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [movement], nextCursor: '2' });
    expect((await pointsApi.movements('1')).nextCursor).toBe('2');
    expect(get.mock.calls[0][0]).toBe('/billing/me/wallet/movements?limit=20&cursor=1');
    get.mockResolvedValueOnce({ data: [movement], nextCursor: '2' });
    await expect(pointsApi.movements('2')).rejects.toThrow();
    get.mockResolvedValueOnce({ data: [movement], nextCursor: '99' });
    await expect(pointsApi.movements()).rejects.toThrow();
  });
  it('lists authenticated own purchases using opaque cursors and validates resumable owner keys', async () => {
    const item = { ...purchase, idempotencyKey: 'original-key' };
    const get = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [item], nextCursor: 'next_page' });
    expect(await pointsApi.purchases(null, undefined, 'PENDING_PAYMENT')).toEqual({
      data: [item],
      nextCursor: 'next_page',
    });
    expect(get.mock.calls[0][0]).toBe(
      '/billing/me/point-purchases?limit=100&status=PENDING_PAYMENT',
    );
    expect(new Headers(get.mock.calls[0][1]?.headers).get('Authorization')).toBe(
      'Bearer test-access',
    );
    get.mockResolvedValueOnce({ data: [], nextCursor: null });
    await pointsApi.purchases('next_page', undefined, 'PENDING_PAYMENT');
    expect(get.mock.calls[1][0]).toBe(
      '/billing/me/point-purchases?limit=100&cursor=next_page&status=PENDING_PAYMENT',
    );
    for (const value of [
      { data: [purchase], nextCursor: null },
      { data: [{ ...item, idempotencyKey: 'bad key' }], nextCursor: null },
      { data: [item, item], nextCursor: null },
      { data: [], nextCursor: 'next_page' },
      { data: [item], nextCursor: 'next_page' },
      {
        data: [{ ...item, checkout: { status: 'READY', checkoutUrl: 'https://evil.example' } }],
        nextCursor: null,
      },
    ]) {
      get.mockResolvedValueOnce(value);
      await expect(pointsApi.purchases('next_page')).rejects.toThrow();
    }
  });
});
