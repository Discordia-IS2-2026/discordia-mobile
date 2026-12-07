import { apiClient, getAuthHeaders } from '@discordia/core';

export interface PointPackage {
  id: string;
  code: string;
  name: string;
  points: string;
  amountMinor: string;
  currency: string;
}
export interface PointPurchase {
  id: string;
  packageId: string;
  packageName: string;
  points: string;
  amountMinor: string;
  currency: string;
  status: 'PENDING_PAYMENT' | 'PAYMENT_CONFIRMED' | 'EXPIRED' | 'FAILED' | 'CANCELED';
  createdAt: string;
  expiresAt: string;
  creditedAt: string | null;
  reviewRequired: boolean;
  checkout: {
    status:
      'PREPARED' | 'CREATING' | 'READY' | 'UNCERTAIN' | 'REJECTED' | 'REVIEW_REQUIRED' | 'EXPIRED';
    checkoutUrl: string | null;
  } | null;
}
export interface PointWallet {
  balance: string;
  version: string;
}
export interface PointPurchaseListItem extends PointPurchase {
  idempotencyKey: string;
}
export interface PointPurchases {
  data: PointPurchaseListItem[];
  nextCursor: string | null;
}
export interface PointMovement {
  id: string;
  type: string;
  delta: string;
  balanceAfter: string;
  version: string;
  originType: string;
  originId: string;
  createdAt: string;
}
export interface PointMovements {
  data: PointMovement[];
  nextCursor: string | null;
}
export const isPointUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const integer = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^(0|[1-9]\d*)$/.test(v) &&
  v.length <= 19 &&
  BigInt(v) <= 9223372036854775807n;
const date = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const price = (v: Record<string, unknown>) =>
  integer(v.points) &&
  integer(v.amountMinor) &&
  typeof v.currency === 'string' &&
  /^[A-Z]{3}$/.test(v.currency);
export function isPointCheckoutUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try {
    const u = new URL(v);
    return (
      u.protocol === 'https:' &&
      ['www.mercadopago.com.ar', 'mercadopago.com.ar'].includes(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      u.pathname === '/checkout/v1/redirect' &&
      u.searchParams.getAll('order_id').length === 1 &&
      /^[A-Za-z0-9-]{1,128}$/.test(u.searchParams.get('order_id') ?? '')
    );
  } catch {
    return false;
  }
}
const pack = (v: unknown): v is PointPackage =>
  record(v) && isPointUuid(v.id) && text(v.code) && text(v.name) && price(v);
const purchase = (v: unknown): v is PointPurchase =>
  record(v) &&
  isPointUuid(v.id) &&
  isPointUuid(v.packageId) &&
  text(v.packageName) &&
  price(v) &&
  ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'EXPIRED', 'FAILED', 'CANCELED'].includes(
    String(v.status),
  ) &&
  date(v.createdAt) &&
  date(v.expiresAt) &&
  (v.creditedAt === null || date(v.creditedAt)) &&
  typeof v.reviewRequired === 'boolean' &&
  (v.checkout === null ||
    (record(v.checkout) &&
      [
        'PREPARED',
        'CREATING',
        'READY',
        'UNCERTAIN',
        'REJECTED',
        'REVIEW_REQUIRED',
        'EXPIRED',
      ].includes(String(v.checkout.status)) &&
      (v.checkout.checkoutUrl === null || isPointCheckoutUrl(v.checkout.checkoutUrl))));
function payload<T>(v: unknown, valid: (v: unknown) => v is T): T {
  if (!record(v) || !valid(v.data)) throw new Error('Respuesta de Puntos inválida');
  return v.data;
}
async function bounded<T>(work: (signal: AbortSignal) => Promise<T>, external?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (external?.aborted) abort();
  else external?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 20000);
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', abort);
  }
}
const options = (signal: AbortSignal) => ({
  headers: getAuthHeaders(),
  signal,
  cache: 'no-store' as const,
});
export const pointsApi = {
  packages: (signal?: AbortSignal) =>
    bounded(
      async (s) =>
        payload(
          await apiClient.get('/billing/point-packages', options(s)),
          (v): v is PointPackage[] => Array.isArray(v) && v.every(pack),
        ),
      signal,
    ),
  wallet: (signal?: AbortSignal) =>
    bounded(
      async (s) =>
        payload(
          await apiClient.get('/billing/me/wallet', options(s)),
          (v): v is PointWallet => record(v) && integer(v.balance) && integer(v.version),
        ),
      signal,
    ),
  purchase: (id: string, signal?: AbortSignal) =>
    bounded(async (s) => {
      if (!isPointUuid(id)) throw new Error('Compra inválida');
      const result = payload(
        await apiClient.get(`/billing/me/point-purchases/${encodeURIComponent(id)}`, options(s)),
        purchase,
      );
      if (result.id.toLowerCase() !== id.toLowerCase()) throw new Error('Compra inválida');
      return result;
    }, signal),
  purchases: (
    cursor: string | null = null,
    signal?: AbortSignal,
    status?: PointPurchase['status'],
  ) =>
    bounded(async (s) => {
      const validCursor = (value: unknown): value is string =>
        typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
      if (cursor !== null && !validCursor(cursor)) throw new Error('Cursor de compras inválido');
      const query = new URLSearchParams({ limit: '100' });
      if (cursor) query.set('cursor', cursor);
      if (status) query.set('status', status);
      const value: unknown = await apiClient.get(
        '/billing/me/point-purchases?' + query,
        options(s),
      );
      if (
        !record(value) ||
        !Array.isArray(value.data) ||
        value.data.length > 100 ||
        !value.data.every(
          (p: unknown) =>
            purchase(p) &&
            record(p) &&
            typeof p.idempotencyKey === 'string' &&
            /^[a-zA-Z0-9._:-]{1,128}$/.test(p.idempotencyKey) &&
            (!status || p.status === status),
        ) ||
        !(
          value.nextCursor === null ||
          (validCursor(value.nextCursor) && value.nextCursor !== cursor)
        ) ||
        (value.nextCursor !== null && value.data.length === 0)
      )
        throw new Error('Listado de compras inválido');
      const page = value as unknown as PointPurchases;
      if (
        new Set(page.data.map((p) => p.id)).size !== page.data.length ||
        new Set(page.data.map((p) => p.idempotencyKey)).size !== page.data.length
      )
        throw new Error('Compras duplicadas en el listado');
      return page;
    }, signal),
  start: (packageId: string, key: string, signal?: AbortSignal) =>
    bounded(async (s) => {
      if (!isPointUuid(packageId)) throw new Error('Paquete inválido');
      if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) throw new Error('Clave de compra inválida');
      const headers = new Headers(getAuthHeaders());
      headers.set('Idempotency-Key', key);
      const result = payload(
        await apiClient.post('/billing/me/point-purchases', { packageId }, { headers, signal: s }),
        purchase,
      );
      if (result.packageId !== packageId) throw new Error('Paquete de compra inválido');
      return result;
    }, signal),
  movements: (cursor: string | null = null, signal?: AbortSignal) =>
    bounded(async (s) => {
      if (cursor !== null && (!integer(cursor) || cursor === '0'))
        throw new Error('Cursor inválido');
      const v: unknown = await apiClient.get(
        '/billing/me/wallet/movements?limit=20' +
          (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''),
        options(s),
      );
      if (
        !record(v) ||
        !Array.isArray(v.data) ||
        !v.data.every(
          (m: unknown) =>
            record(m) &&
            isPointUuid(m.id) &&
            text(m.type) &&
            typeof m.delta === 'string' &&
            /^-?[1-9]\d{0,18}$/.test(m.delta) &&
            integer(m.balanceAfter) &&
            integer(m.version) &&
            m.version !== '0' &&
            text(m.originType) &&
            text(m.originId) &&
            date(m.createdAt),
        ) ||
        !(v.nextCursor === null || (integer(v.nextCursor) && v.nextCursor !== '0'))
      )
        throw new Error('Movimientos inválidos');
      const result = v as unknown as PointMovements;
      let previous = BigInt(cursor ?? '0');
      for (const m of result.data) {
        if (BigInt(m.version) <= previous) throw new Error('Orden de movimientos inválido');
        previous = BigInt(m.version);
      }
      if (
        result.nextCursor !== null &&
        (result.data.length === 0 || result.nextCursor !== result.data.at(-1)!.version)
      )
        throw new Error('Cursor de movimientos inválido');
      return result;
    }, signal),
};
