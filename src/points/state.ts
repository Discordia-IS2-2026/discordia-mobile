import { ApiError } from '@discordia/core';
import { isPointCheckoutUrl } from './api';
import type { PointPackage, PointPurchase } from './api';

export interface PointIntent {
  packageId: string;
  key: string;
  purchaseId?: string;
}
export interface PointOperation {
  intent: PointIntent;
  purchase?: PointPurchase;
  checking?: boolean;
  opening?: boolean;
  creating?: boolean;
  error?: string;
  dismissed?: boolean;
  successNotice?: boolean;
  noticeStartedAt?: number;
}
interface NoticeCandidate {
  intent: PointIntent;
  purchase?: PointPurchase;
  error?: string;
  noticeStartedAt?: number;
  successNotice?: boolean;
}
/** Pending belongs to the newest intention, even if it is already terminal or dismissed. */
export function latestPointNotice<T extends NoticeCandidate>(
  rows: T[],
  type: 'pending' | 'success',
  now = Date.now(),
): T | undefined {
  const candidates =
    type === 'success'
      ? rows.filter((row) => row.purchase && credited(row.purchase) && row.successNotice)
      : rows;
  const time = (row: T) =>
    type === 'success'
      ? Date.parse(row.purchase!.creditedAt!)
      : row.purchase
        ? Date.parse(row.purchase.createdAt)
        : (row.noticeStartedAt ?? 0);
  const latest = candidates.reduce<T | undefined>(
    (latest, row) =>
      !latest ||
      time(row) > time(latest) ||
      (time(row) === time(latest) &&
        (row.purchase?.id ?? row.intent.purchaseId ?? row.intent.key) >
          (latest.purchase?.id ?? latest.intent.purchaseId ?? latest.intent.key))
        ? row
        : latest,
    undefined,
  );
  if (!latest || type === 'success') return latest;
  const p = latest.purchase;
  const waiting = p
    ? (p.status === 'PENDING_PAYMENT' && Date.parse(p.expiresAt) > now) ||
      (p.status === 'PAYMENT_CONFIRMED' && !credited(p))
    : !latest.intent.purchaseId || !!latest.error;
  return waiting ? latest : undefined;
}
export const credited = (p: PointPurchase) =>
  p.status === 'PAYMENT_CONFIRMED' && p.creditedAt !== null;
export const pending = (p?: PointPurchase) =>
  !p || p.status === 'PENDING_PAYMENT' || (p.status === 'PAYMENT_CONFIRMED' && !credited(p));
export const payable = (p?: PointPurchase) =>
  Boolean(
    p &&
    p.status === 'PENDING_PAYMENT' &&
    !p.reviewRequired &&
    p.checkout?.status === 'READY' &&
    Date.parse(p.expiresAt) > Date.now() &&
    isPointCheckoutUrl(p.checkout.checkoutUrl),
  );
export const recoverable = (p?: PointPurchase) =>
  !p ||
  (p.status === 'PENDING_PAYMENT' &&
    !p.reviewRequired &&
    Date.parse(p.expiresAt) > Date.now() &&
    (!p.checkout || ['PREPARED', 'CREATING', 'UNCERTAIN'].includes(p.checkout.status)));
export function purchaseMessage(p?: PointPurchase) {
  if (!p)
    return 'Conservamos tu intento. Retomá esta misma operación para recuperar el resultado sin iniciar otra compra.';
  if (p.reviewRequired || p.checkout?.status === 'REVIEW_REQUIRED')
    return 'Tu compra necesita revisión. No vuelvas a pagar; conservamos la operación.';
  if (credited(p)) return `${pointNumber(p.points)} puntos acreditados en tu cuenta.`;
  if (p.status === 'PAYMENT_CONFIRMED')
    return 'El pago está confirmado. Estamos esperando la acreditación de tus puntos.';
  if (p.status === 'EXPIRED' || p.checkout?.status === 'EXPIRED')
    return 'El enlace de pago venció. Si ya pagaste, un pago tardío todavía puede confirmarse.';
  if (p.status === 'FAILED' || p.checkout?.status === 'REJECTED')
    return 'No se pudo completar la compra. Consultá el estado antes de iniciar otra.';
  if (p.status === 'CANCELED') return 'Esta compra está cancelada.';
  if (p.checkout?.status === 'UNCERTAIN')
    return 'Estamos verificando tu compra. No vuelvas a pagar mientras esperamos la confirmación.';
  if (!p.checkout || ['PREPARED', 'CREATING'].includes(p.checkout.status))
    return 'Estamos preparando tu enlace de pago. Tu compra sigue guardada.';
  return 'Tu compra está pendiente. Los puntos se acreditarán cuando se confirme el pago.';
}
export function pointsError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401)
      return 'Tu sesión venció. Volvé a iniciar sesión; conservamos tus compras.';
    if (error.status === 403) return 'No tenés autorización para esta operación.';
    if (error.status === 429)
      return 'Demasiados intentos. Esperá el tiempo indicado y reintentá la misma compra.';
    if (error.status === 503)
      return 'La tienda no está disponible temporalmente. Conservamos tu intento.';
    if (error.status === 404)
      return 'No encontramos la compra o el paquete para esta cuenta. Si ya pagaste, no repitas el pago.';
    if (error.status === 409)
      return 'Esta compra cambió o el enlace venció. Consultá su estado antes de continuar.';
  }
  return 'No pudimos confirmar el resultado. Revisá tu conexión y reintentá esta misma operación.';
}
export const pointNumber = (value: string) => new Intl.NumberFormat('es-AR').format(BigInt(value));
export function pointPrice(amount: string, currency: string) {
  const cents = BigInt(amount);
  return `${currency} ${pointNumber(String(cents / 100n))},${String(cents % 100n).padStart(2, '0')}`;
}
/** Presentation only, using real catalog ratios and integer arithmetic. */
export function pointPackageBonus(pack: PointPackage, base: PointPackage): string | null {
  if (pack.currency !== base.currency) return null;
  const denominator = BigInt(base.points) * BigInt(pack.amountMinor);
  if (denominator <= 0n || BigInt(base.amountMinor) <= 0n) return null;
  const percent =
    ((BigInt(pack.points) * BigInt(base.amountMinor) - denominator) * 100n) / denominator;
  return percent > 0n ? String(percent) : null;
}
