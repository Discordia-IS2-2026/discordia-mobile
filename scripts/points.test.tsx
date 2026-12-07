import { useEffect } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  ApiError,
  AuthContext,
  configureDiscordia,
  createMemoryStorage,
  storeSession,
} from '@discordia/core';
import type { AuthContextValue } from '@discordia/core';
import { Alert, Linking, pressHardwareBack, setAppState } from './nativeTestHost';
import { NavigationProvider, useNav } from '../src/navigation';
import type { Route } from '../src/navigation';
import { PointsScreen } from '../src/screens/PointsScreen';
import { pointsApi } from '../src/points/api';
import type { PointPurchase, PointPurchases } from '../src/points/api';
import { usePointStore } from '../src/points/usePointStore';
import { readPointState, savePointIntent, observePointNotice } from '../src/points/storage';
import { pointNumber, pointPackageBonus, pointPrice } from '../src/points/state';
import { pointNumberCases, pointPriceCases } from './pointFormatting.cases';

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));
const disk = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    getAllKeys: vi.fn(async () => [...values.keys()]),
    getItem: vi.fn(async (key: string) => values.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    multiGet: vi.fn(async (keys: string[]) => keys.map((key) => [key, values.get(key) ?? null])),
  };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: disk }));
const actor = '11111111-1111-4111-8111-111111111111';
const other = '44444444-4444-4444-8444-444444444444';
const packageId = '22222222-2222-4222-8222-222222222222';
const idA = '33333333-3333-4333-8333-333333333333';
const idB = '55555555-5555-4555-8555-555555555555';
const idC = '66666666-6666-4666-8666-666666666666';
const pack = {
  id: packageId,
  code: 'basico',
  name: 'Básico',
  points: '100',
  amountMinor: '100000',
  currency: 'ARS',
};
const url = 'https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=ORD123';
const purchase = (id = idA, paid = false): PointPurchase => ({
  id,
  packageId,
  packageName: pack.name,
  points: pack.points,
  amountMinor: pack.amountMinor,
  currency: pack.currency,
  status: paid ? 'PAYMENT_CONFIRMED' : 'PENDING_PAYMENT',
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 1800000).toISOString(),
  creditedAt: paid ? new Date().toISOString() : null,
  reviewRequired: false,
  checkout: { status: 'READY', checkoutUrl: paid ? null : url },
});
const movement = (version: string, delta = '100') => ({
  id: version === '1' ? idA : idB,
  type: delta.startsWith('-') ? 'COMPENSATION' : 'POINT_PURCHASE',
  delta,
  balanceAfter: version === '1' ? '100' : '75',
  version,
  originType: 'point.purchase',
  originId: idA,
  createdAt: '2026-12-01T12:00:00.000Z',
});
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const auth = (id: string | null): AuthContextValue => ({
  user: id ? { id, name: 'Ana', email: 'ana@example.test', role: 'user', created_at: '' } : null,
  accessToken: 'test-token',
  isAuthenticated: !!id,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
});
function session(id = actor) {
  storeSession({
    user: auth(id).user!,
    access_token: 'test-token',
    refresh_token: 'test-refresh',
    expires_in: 3600,
  });
}
function Tree({ id = actor, back }: { id?: string | null; back?: Route }) {
  return (
    <AuthContext.Provider value={auth(id)}>
      <NavigationProvider>
        <PointsScreen back={back} />
      </NavigationProvider>
    </AuthContext.Provider>
  );
}
const ready = async () =>
  waitFor(() =>
    expect(screen.getByRole('button', { name: 'Comprar Básico' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    ),
  );
const hookReady = async (
  hook: ReturnType<typeof renderHook<ReturnType<typeof usePointStore>, unknown>>,
) =>
  waitFor(() => {
    expect(hook.result.current.discovering).toBe(false);
    expect(hook.result.current.loading).toBe(false);
  });

beforeEach(() => {
  vi.clearAllMocks();
  disk.values.clear();
  disk.setItem.mockImplementation(async (key, value) => {
    disk.values.set(key, value);
  });
  disk.getAllKeys.mockImplementation(async () => [...disk.values.keys()]);
  configureDiscordia({
    apiUrl: 'https://gateway.invalid',
    messagingUrl: 'https://gateway.invalid',
    storage: createMemoryStorage(),
  });
  session();
  setAppState('active');
  vi.spyOn(pointsApi, 'packages').mockResolvedValue([pack]);
  vi.spyOn(pointsApi, 'wallet').mockResolvedValue({ balance: '0', version: '0' });
  vi.spyOn(pointsApi, 'movements').mockResolvedValue({ data: [], nextCursor: null });
  vi.spyOn(pointsApi, 'purchases').mockResolvedValue({ data: [], nextCursor: null });
  vi.spyOn(pointsApi, 'purchase').mockImplementation(async (id) => purchase(id));
  vi.spyOn(pointsApi, 'start').mockResolvedValue(purchase());
  vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each(pointNumberCases)('formats points %s exactly as %s', (value, expected) => {
  expect(pointNumber(value)).toBe(expected);
});

it.each(pointPriceCases)('formats minor units %s in %s exactly as %s', (value, currency, expected) => {
  expect(pointPrice(value, currency)).toBe(expected);
});

it('renders the store without Intl.NumberFormat, preserving large balances and cents', async () => {
  vi.spyOn(Intl, 'NumberFormat').mockImplementation(() => {
    throw new TypeError('Intl.NumberFormat must not format point values');
  });
  vi.mocked(pointsApi.wallet).mockResolvedValue({ balance: '9223372036854775807', version: '0' });
  vi.mocked(pointsApi.packages).mockResolvedValue([
    { ...pack, points: '9007199254740993', amountMinor: '9223372036854775807' },
  ]);
  render(<Tree />);
  await ready();
  expect(screen.getByText('9.223.372.036.854.775.807')).toBeVisible();
  expect(screen.getByText('9.007.199.254.740.993')).toBeVisible();
  expect(screen.getByText('ARS 92.233.720.368.547.758,07')).toBeVisible();
});

it('keeps bonus multiplication and percentages exact beyond safe Number precision', () => {
  expect(pointPackageBonus(
    { ...pack, points: '9223372036854775807', amountMinor: '100' },
    { ...pack, points: '1', amountMinor: '100' },
  )).toBe('922337203685477580600');
});

it('uses the dynamic catalog, price ordering and real bonus ratios; accordions start closed', async () => {
  const popular = { ...pack, id: idB, name: 'Popular', points: '550', amountMinor: '500000' };
  vi.mocked(pointsApi.packages).mockResolvedValue([popular, pack]);
  render(<Tree />);
  await ready();
  const buttons = screen.getAllByRole('button', { name: /^Comprar / });
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Comprar Básico',
    'Comprar Popular',
  ]);
  expect(screen.getByText('+10 % de puntos extra')).toBeVisible();
  expect(screen.getByText('ARS 1.000,00')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Volver' })).toHaveTextContent('Volver');
  expect(screen.getByRole('button', { name: 'Actualizar saldo e historial' })).toHaveTextContent('Actualizar');
  expect(screen.getByText('El pago se realiza a través de Mercado Pago. Tus puntos se acreditarán cuando se confirme el pago')).toBeVisible();
  expect(screen.queryByText(/independiente|Ocultar un aviso|Billing|reconcili|idempoten/i)).toBeNull();
  expect(screen.getByRole('button', { name: 'Historial de movimientos' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(pointPackageBonus({ ...popular, currency: 'USD' }, pack)).toBeNull();
  expect(pointPrice('9223372036854775807', 'ARS')).toBe('ARS 92.233.720.368.547.758,07');
});

it('persists before POST, deduplicates double taps, opens only the returned checkout and allows an independent second purchase', async () => {
  const response = deferred<PointPurchase>();
  vi.mocked(pointsApi.start)
    .mockImplementationOnce(async (_pack, key) => {
      expect((await readPointState(actor)).intents).toEqual([{ packageId, key }]);
      return response.promise;
    })
    .mockResolvedValueOnce(purchase(idB));
  render(<Tree />);
  await ready();
  const buy = screen.getByRole('button', { name: 'Comprar Básico' });
  fireEvent.click(buy);
  fireEvent.click(buy);
  await waitFor(() => expect(pointsApi.start).toHaveBeenCalledOnce());
  expect(Linking.openURL).not.toHaveBeenCalled();
  await act(async () => response.resolve(purchase()));
  await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(url));
  expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument();
  fireEvent.click(buy);
  await waitFor(() => expect(pointsApi.start).toHaveBeenCalledTimes(2));
  const keys = vi.mocked(pointsApi.start).mock.calls.map((call) => call[1]);
  expect(new Set(keys).size).toBe(2);
  expect((await readPointState(actor)).intents).toHaveLength(2);
});

it('keeps an ambiguous intention through a restart and retries only with its original key', async () => {
  vi.mocked(pointsApi.start).mockRejectedValueOnce(new Error('timeout'));
  const view = render(<Tree />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Comprar Básico' }));
  await screen.findByRole('button', { name: 'Retomar pago' });
  const key = (await readPointState(actor)).intents[0].key;
  view.unmount();
  render(<Tree />);
  await ready();
  expect(pointsApi.start).toHaveBeenCalledOnce();
  fireEvent.click(await screen.findByRole('button', { name: 'Retomar pago' }));
  await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(url));
  expect(vi.mocked(pointsApi.start).mock.calls.map((call) => call[1])).toEqual([key, key]);
});

it('discovers purchases from other devices across pages and merges a lost response by its original key, without automatic POST', async () => {
  await savePointIntent(actor, { packageId, key: 'lost' });
  await savePointIntent(actor, { packageId, key: 'unknown' });
  vi.mocked(pointsApi.purchases)
    .mockResolvedValueOnce({
      data: [{ ...purchase(), idempotencyKey: 'lost' }],
      nextCursor: 'page2',
    })
    .mockResolvedValueOnce({
      data: [{ ...purchase(idB), idempotencyKey: 'remote' }],
      nextCursor: null,
    });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  expect(vi.mocked(pointsApi.purchases).mock.calls.map((call) => call[0])).toEqual([null, 'page2']);
  expect(hook.result.current.operations).toHaveLength(3);
  expect((await readPointState(actor)).intents).toEqual(
    expect.arrayContaining([
      { packageId, key: 'lost', purchaseId: idA },
      { packageId, key: 'remote', purchaseId: idB },
      { packageId, key: 'unknown' },
    ]),
  );
  expect(pointsApi.purchase).not.toHaveBeenCalled();
  expect(pointsApi.start).not.toHaveBeenCalled();
  await act(async () => hook.result.current.continuePayment('remote'));
  expect(Linking.openURL).toHaveBeenCalledWith(url);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('persists pending notice dismissal across restarts/login without changing financial state, then shows a late accreditation', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'remote' }],
    nextCursor: null,
  });
  const view = render(<Tree />);
  await ready();
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar aviso de compra' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Cerrar aviso de compra' }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.queryByRole('button', { name: 'Compras pendientes' })).not.toBeInTheDocument();
  view.unmount();
  render(<Tree />);
  await ready();
  expect(screen.queryByRole('button', { name: 'Cerrar aviso de compra' })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Continuar en Mercado Pago' }),
  ).not.toBeInTheDocument();
  expect((await readPointState(actor)).intents).toEqual([
    { packageId, key: 'remote', purchaseId: idA },
  ]);
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(idA, true), idempotencyKey: 'remote' }],
    nextCursor: null,
  });
  vi.mocked(pointsApi.wallet).mockResolvedValue({ balance: '100', version: '1' });
  act(() => {
    setAppState('background');
    setAppState('active');
  });
  await screen.findByText('¡Compra exitosa!');
  await screen.findByText('100 puntos acreditados en tu cuenta.');
  expect((await readPointState(actor)).dismissed.has(idA)).toBe(true);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('retains loaded history, accordion expansion, balance and buttons while refreshing, and paginates without nesting scrolls', async () => {
  vi.mocked(pointsApi.wallet).mockResolvedValue({ balance: '100', version: '1' });
  vi.mocked(pointsApi.movements).mockImplementation(async (cursor) =>
    cursor
      ? { data: [movement('2', '-25')], nextCursor: null }
      : { data: [movement('1')], nextCursor: '1' },
  );
  render(<Tree />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Historial de movimientos' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cargar más movimientos' }));
  await screen.findByText('−25');
  expect(screen.getByText('Saldo: 75')).toBeVisible();
  const balance = deferred<{ balance: string; version: string }>();
  vi.mocked(pointsApi.wallet).mockReturnValueOnce(balance.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar saldo e historial' }));
  expect(screen.getByText('−25')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Comprar Básico' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Historial de movimientos' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await act(async () => balance.resolve({ balance: '75', version: '2' }));
  expect(screen.getByText('−25')).toBeVisible();
  expect(screen.getByText('Saldo: 75')).toBeVisible();
  expect(vi.mocked(pointsApi.movements).mock.calls.filter((call) => call[0] === '1')).toHaveLength(
    2,
  );
});

it('keeps success dismissal after restart and account changes without losing the intention', async () => {
  await observePointNotice(actor, 'a', purchase());
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(idA, true), idempotencyKey: 'a' }],
    nextCursor: null,
  });
  const view = render(<Tree />);
  await screen.findByText('¡Compra exitosa!');
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso de compra' }));
  await waitFor(() => expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument());
  expect((await readPointState(actor)).dismissedSuccess.has(idA)).toBe(true);
  view.unmount();
  const again = render(<Tree />);
  await ready();
  expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument();
  act(() => {
    setAppState('background');
    setAppState('active');
  });
  await waitFor(() => expect(pointsApi.purchases).toHaveBeenCalledTimes(3));
  expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument();
  expect((await readPointState(actor)).intents).toEqual([{ packageId, key: 'a', purchaseId: idA }]);
  again.unmount();
  session(other);
  await observePointNotice(other, 'a', purchase());
  render(<Tree id={other} />);
  await screen.findByText('¡Compra exitosa!');
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('recovers historical paid and expired purchases without generating purchase notices on restart', async () => {
  await savePointIntent(actor, {
    packageId,
    key: 'historical',
    purchaseId: idA,
  });
  vi.mocked(pointsApi.purchase).mockResolvedValue(purchase(idA, true));
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [
      { ...purchase(idA, true), idempotencyKey: 'historical' },
      { ...purchase(idB), status: 'EXPIRED', idempotencyKey: 'expired' },
    ],
    nextCursor: null,
  });
  const view = render(<Tree />);
  await ready();
  expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cerrar aviso de compra' })).not.toBeInTheDocument();
  expect((await readPointState(actor)).intents).toHaveLength(2);
  view.unmount();
  render(<Tree />);
  await ready();
  expect(screen.queryByText('¡Compra exitosa!')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Compras pendientes' })).not.toBeInTheDocument();
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('selects the newest pending before dismissal and never substitutes an older pending on restart', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [
      {
        ...purchase(idA),
        packageName: 'Anterior',
        createdAt: '2026-01-01T00:00:00Z',
        idempotencyKey: 'a',
      },
      {
        ...purchase(idB),
        packageName: 'Reciente',
        createdAt: '2026-01-02T00:00:00Z',
        idempotencyKey: 'b',
      },
    ],
    nextCursor: null,
  });
  const view = render(<Tree />);
  await ready();
  await screen.findByText(/^Reciente/);
  expect(screen.getByRole('button', { name: 'Compra pendiente' })).toHaveTextContent('Reciente');
  expect(screen.getAllByRole('button', { name: 'Cerrar aviso de compra' })).toHaveLength(1);
  expect(screen.queryByText(/^Anterior/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso de compra' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Cerrar aviso de compra' }),
    ).not.toBeInTheDocument(),
  );
  view.unmount();
  render(<Tree />);
  await ready();
  expect(screen.queryByRole('button', { name: 'Cerrar aviso de compra' })).not.toBeInTheDocument();
  expect((await readPointState(actor)).intents).toHaveLength(2);
  expect((await readPointState(actor)).started.get('b')).toBe(Date.parse('2026-01-02T00:00:00Z'));
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [
      { ...purchase(idA, true), idempotencyKey: 'a' },
      {
        ...purchase(idB),
        createdAt: '2026-01-02T00:00:00Z',
        idempotencyKey: 'b',
      },
    ],
    nextCursor: null,
  });
  act(() => {
    setAppState('background');
    setAppState('active');
  });
  await screen.findByText('¡Compra exitosa!');
  expect(screen.getAllByRole('button', { name: 'Cerrar aviso de compra' })).toHaveLength(1);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('limits notices to one pending and one latest success, without revealing an older success after dismissal', async () => {
  await observePointNotice(actor, 'a', purchase(idA));
  await observePointNotice(actor, 'b', purchase(idB));
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [
      {
        ...purchase(idA, true),
        creditedAt: '2026-01-01T00:00:00Z',
        points: '550',
        idempotencyKey: 'a',
      },
      {
        ...purchase(idB, true),
        creditedAt: '2026-01-02T00:00:00Z',
        idempotencyKey: 'b',
      },
      { ...purchase(idC), idempotencyKey: 'c' },
    ],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  const { latestPointNotice } = await import('../src/points/state');
  expect(latestPointNotice(hook.result.current.operations, 'success')?.purchase?.id).toBe(idB);
  expect(latestPointNotice(hook.result.current.operations, 'pending')?.purchase?.id).toBe(idC);
  await act(async () => hook.result.current.dismiss('b'));
  expect(latestPointNotice(hook.result.current.operations, 'success')?.dismissed).toBe(true);
  expect(hook.result.current.operations).toHaveLength(3);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('does not let a delayed pending dismissal hide a new credit of the same purchase', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'a' }],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  const write = deferred<void>();
  disk.setItem.mockImplementationOnce(async (key, value) => {
    await write.promise;
    disk.values.set(key, value);
  });
  let dismissal!: Promise<void>;
  act(() => {
    dismissal = hook.result.current.dismiss('a');
  });
  vi.mocked(pointsApi.purchase).mockResolvedValue(purchase(idA, true));
  await act(async () => {
    await hook.result.current.check('a');
  });
  expect(hook.result.current.operations[0].successNotice).toBe(true);
  expect(hook.result.current.operations[0].dismissed).toBe(false);
  await act(async () => {
    write.resolve();
    await dismissal;
  });
  expect(hook.result.current.operations[0].dismissed).toBe(false);
  expect((await readPointState(actor)).dismissed.has(idA)).toBe(true);
  expect((await readPointState(actor)).dismissedSuccess.has(idA)).toBe(false);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('keeps prior data and local uncertain intentions after network failures; a list retry never creates a checkout', async () => {
  await savePointIntent(actor, { packageId, key: 'unknown' });
  vi.mocked(pointsApi.purchases).mockRejectedValueOnce(new Error('offline'));
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  expect(hook.result.current.purchasesError).toBeTruthy();
  expect(hook.result.current.operations[0].intent.key).toBe('unknown');
  vi.mocked(pointsApi.wallet).mockRejectedValueOnce(new Error('offline'));
  await act(async () => hook.result.current.refresh());
  expect(hook.result.current.wallet).toEqual({ balance: '0', version: '0' });
  expect(hook.result.current.readErrors).toContain('No pudimos actualizar el saldo.');
  await act(async () => hook.result.current.sync());
  expect(hook.result.current.purchasesError).toBeNull();
  expect(hook.result.current.error).toBeNull();
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('does not dispatch a POST if durable intention storage fails', async () => {
  render(<Tree />);
  await ready();
  disk.setItem.mockRejectedValueOnce(new Error('disk full'));
  fireEvent.click(screen.getByRole('button', { name: 'Comprar Básico' }));
  await screen.findByRole('alert');
  expect(pointsApi.start).not.toHaveBeenCalled();
  expect(Linking.openURL).not.toHaveBeenCalled();
});

it('honors Retry-After and preserves the same key for retry after throttling', async () => {
  vi.mocked(pointsApi.start).mockRejectedValueOnce(new ApiError('limited', 429, {}, 3));
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  await act(async () => hook.result.current.buy(packageId));
  const key = (await readPointState(actor)).intents[0].key;
  await act(async () => {
    await hook.result.current.retry(key);
    await hook.result.current.buy(packageId);
  });
  expect(pointsApi.start).toHaveBeenCalledOnce();
  vi.spyOn(Date, 'now').mockReturnValue(hook.result.current.retryAt + 1);
  await act(async () => hook.result.current.retry(key));
  expect(vi.mocked(pointsApi.start).mock.calls.map((call) => call[1])).toEqual([key, key]);
});

it('ignores an older list after a newer detail and never downgrades credited purchases', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'a' }],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  const old = deferred<PointPurchases>();
  vi.mocked(pointsApi.purchases).mockReturnValueOnce(old.promise);
  let sync!: Promise<boolean>;
  act(() => {
    sync = hook.result.current.sync();
  });
  vi.mocked(pointsApi.purchase).mockResolvedValueOnce(purchase(idA, true));
  await act(async () => hook.result.current.check('a'));
  await act(async () => {
    old.resolve({ data: [{ ...purchase(), idempotencyKey: 'a' }], nextCursor: null });
    await sync;
  });
  expect(hook.result.current.operations[0].purchase?.status).toBe('PAYMENT_CONFIRMED');
  await act(async () => hook.result.current.check('a'));
  expect(hook.result.current.operations[0].purchase?.status).toBe('PAYMENT_CONFIRMED');
});

it('aborts and isolates late responses when the user logs out or switches accounts', async () => {
  const old = deferred<PointPurchases>();
  vi.mocked(pointsApi.purchases).mockReturnValueOnce(old.promise);
  const view = render(<Tree />);
  await waitFor(() => expect(pointsApi.purchases).toHaveBeenCalledOnce());
  session(other);
  view.rerender(<Tree id={other} />);
  await ready();
  await act(async () =>
    old.resolve({ data: [{ ...purchase(), idempotencyKey: 'old-actor' }], nextCursor: null }),
  );
  expect((await readPointState(actor)).intents).toEqual([]);
  expect((await readPointState(other)).intents).toEqual([]);
  expect(
    screen.queryByRole('button', { name: 'Continuar en Mercado Pago' }),
  ).not.toBeInTheDocument();
  // El título coincide con la fila del perfil y la sección de la web.
  expect(screen.getByText('Puntos')).toHaveAttribute('role', 'header');
  view.rerender(<Tree id={null} />);
  expect(screen.queryByText('Puntos')).not.toBeInTheDocument();
});

it('deduplicates manual purchase queries and bounds simultaneous queries to two', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [idA, idB, idC].map((id, i) => ({ ...purchase(id), idempotencyKey: String(i) })),
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  const a = deferred<PointPurchase>(),
    b = deferred<PointPurchase>(),
    c = deferred<PointPurchase>();
  vi.mocked(pointsApi.purchase).mockImplementation((id) =>
    id === idA ? a.promise : id === idB ? b.promise : c.promise,
  );
  let one!: Promise<PointPurchase | null>, duplicate!: Promise<PointPurchase | null>;
  act(() => {
    one = hook.result.current.check('0');
    duplicate = hook.result.current.check('0');
    void hook.result.current.check('1');
    void hook.result.current.check('2');
  });
  expect(one).toBe(duplicate);
  await waitFor(() => expect(pointsApi.purchase).toHaveBeenCalledTimes(2));
  await act(async () => a.resolve(purchase()));
  await waitFor(() => expect(pointsApi.purchase).toHaveBeenCalledTimes(3));
  await act(async () => {
    b.resolve(purchase(idB));
    c.resolve(purchase(idC));
  });
});

it('serializes concurrent writes and never erases or substitutes a learned purchase ID', async () => {
  await Promise.all([
    savePointIntent(actor, { packageId, key: 'a', purchaseId: idA }),
    savePointIntent(actor, { packageId, key: 'a' }),
  ]);
  expect((await readPointState(actor)).intents[0].purchaseId).toBe(idA);
  await expect(savePointIntent(actor, { packageId, key: 'a', purchaseId: idB })).rejects.toThrow();
  expect((await readPointState(other)).intents).toEqual([]);
});

it('refreshes on foreground, coalesces duplicate active signals and never assumes returning means paid', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'remote' }],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  const call = deferred<PointPurchases>();
  vi.mocked(pointsApi.purchases).mockReturnValueOnce(call.promise);
  act(() => {
    setAppState('background');
    setAppState('active');
    setAppState('active');
  });
  await waitFor(() => expect(pointsApi.purchases).toHaveBeenCalledTimes(2));
  await act(async () =>
    call.resolve({ data: [{ ...purchase(), idempotencyKey: 'remote' }], nextCursor: null }),
  );
  expect(hook.result.current.wallet?.balance).toBe('0');
  expect(hook.result.current.operations[0].purchase?.status).toBe('PENDING_PAYMENT');
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('waits for asynchronous Billing confirmation with a bounded foreground followup', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'a' }],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  vi.useFakeTimers();
  act(() => {
    setAppState('background');
    setAppState('active');
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  vi.mocked(pointsApi.purchase).mockResolvedValue(purchase(idA, true));
  vi.mocked(pointsApi.wallet).mockResolvedValue({ balance: '100', version: '1' });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(hook.result.current.operations[0].purchase?.status).toBe('PAYMENT_CONFIRMED');
  expect(hook.result.current.wallet?.balance).toBe('100');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(pointsApi.purchase).toHaveBeenCalledOnce();
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('returns to the entry screen with Android Back and sanitizes a revoked server return route', async () => {
  function Destination() {
    const { route, go, exitRevokedServer } = useNav();
    useEffect(
      () =>
        go({
          name: 'points',
          back: {
            name: 'server',
            server: { id: 'revoked', name: 'Servidor', ownerId: actor, iconUrl: null },
          },
        }),
      [go],
    );
    return route.name === 'points' ? (
      <>
        <PointsScreen back={route.back} />
        <button onClick={() => exitRevokedServer('revoked')}>Revoke</button>
      </>
    ) : (
      <p data-testid="destination">{route.name}</p>
    );
  }
  render(
    <AuthContext.Provider value={auth(actor)}>
      <NavigationProvider>
        <Destination />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
  await ready();
  fireEvent.click(screen.getByText('Revoke'));
  act(() => {
    pressHardwareBack();
  });
  expect(screen.getByTestId('destination')).toHaveTextContent('home');
});

it('preserves review and the original key internally without resurrecting a dismissed pending notice', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), idempotencyKey: 'a' }],
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  await act(async () => hook.result.current.dismiss('a'));
  expect(hook.result.current.operations[0].dismissed).toBe(true);
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [{ ...purchase(), reviewRequired: true, idempotencyKey: 'a' }],
    nextCursor: null,
  });
  await act(async () => hook.result.current.sync());
  expect(hook.result.current.operations[0].dismissed).toBe(true);
  expect(hook.result.current.operations[0].purchase?.reviewRequired).toBe(true);
  expect(hook.result.current.operations[0].intent.key).toBe('a');
  expect(pointsApi.start).not.toHaveBeenCalled();
  expect((await readPointState(actor)).dismissed.has(idA)).toBe(true);
});

it.each(['PAYMENT_CONFIRMED', 'EXPIRED', 'FAILED', 'CANCELED'] as const)(
  'does not revive an older pending after the newest intention is %s or after restart',
  async (status) => {
    const older = { ...purchase(idA), points: '550', createdAt: '2026-01-01T00:00:00Z', idempotencyKey: 'a' };
    const newer = { ...purchase(idB), createdAt: '2026-01-02T00:00:00Z', idempotencyKey: 'b' };
    vi.mocked(pointsApi.purchases).mockResolvedValue({ data: [older, newer], nextCursor: null });
    const view = render(<Tree />);
    await screen.findByRole('button', { name: 'Compra pendiente' });
    const terminal = {
      ...newer,
      status,
      creditedAt: status === 'PAYMENT_CONFIRMED' ? new Date().toISOString() : null,
    };
    vi.mocked(pointsApi.purchases).mockResolvedValue({ data: [older, terminal], nextCursor: null });
    act(() => {
      setAppState('background');
      setAppState('active');
    });
    await waitFor(() => expect(pointsApi.purchases).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Compra pendiente' })).not.toBeInTheDocument(),
    );
    view.unmount();
    render(<Tree />);
    await ready();
    expect(screen.queryByRole('button', { name: 'Compra pendiente' })).not.toBeInTheDocument();
    vi.mocked(pointsApi.purchases).mockResolvedValue({
      data: [
        { ...older, status: 'PAYMENT_CONFIRMED', creditedAt: new Date(Date.now() + 1000).toISOString() },
        terminal,
      ],
      nextCursor: null,
    });
    act(() => {
      setAppState('background');
      setAppState('active');
    });
    await screen.findByText('550 puntos acreditados en tu cuenta.');
    expect(screen.queryByRole('button', { name: 'Compra pendiente' })).not.toBeInTheDocument();
    expect((await readPointState(actor)).intents).toHaveLength(2);
    expect(pointsApi.start).not.toHaveBeenCalled();
  },
);

it('limits foreground followup to eight reads total for several pending purchases, then stops', async () => {
  vi.mocked(pointsApi.purchases).mockResolvedValue({
    data: [idA, idB].map((id, i) => ({ ...purchase(id), idempotencyKey: String(i) })),
    nextCursor: null,
  });
  const hook = renderHook(() => usePointStore(actor));
  await hookReady(hook);
  vi.useFakeTimers();
  act(() => {
    setAppState('background');
    setAppState('active');
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(90000);
  });
  expect(pointsApi.purchase).toHaveBeenCalledTimes(8);
  expect(new Set(vi.mocked(pointsApi.purchase).mock.calls.map((call) => call[0])).size).toBe(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(90000);
  });
  expect(pointsApi.purchase).toHaveBeenCalledTimes(8);
  expect(pointsApi.start).not.toHaveBeenCalled();
});

it('guards Android Back during creation and still allows leaving after checkout opens', async () => {
  const response = deferred<PointPurchase>();
  vi.mocked(pointsApi.start).mockReturnValueOnce(response.promise);
  const alert = vi.spyOn(Alert, 'alert');
  function Destination() {
    const { route, go } = useNav();
    useEffect(() => go({ name: 'points', back: { name: 'home' } }), [go]);
    return route.name === 'points' ? (
      <PointsScreen back={route.back} />
    ) : (
      <p data-testid="destination">{route.name}</p>
    );
  }
  render(
    <AuthContext.Provider value={auth(actor)}>
      <NavigationProvider>
        <Destination />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Comprar Básico' }));
  await waitFor(() => expect(pointsApi.start).toHaveBeenCalledOnce());
  act(() => {
    pressHardwareBack();
  });
  expect(alert).toHaveBeenCalledWith('Operación en curso', expect.any(String));
  expect(screen.queryByTestId('destination')).not.toBeInTheDocument();
  await act(async () => response.resolve(purchase()));
  act(() => {
    pressHardwareBack();
  });
  expect(screen.getByTestId('destination')).toHaveTextContent('home');
});
