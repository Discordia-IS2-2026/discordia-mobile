// Hermes supports BigInt arithmetic, but Intl.NumberFormat coerces it to Number.
// Group decimal digits directly to preserve values beyond MAX_SAFE_INTEGER.
export const formatInteger = (value: string) =>
  String(BigInt(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function formatMoney(amountMinor: string, currency: string) {
  const cents = BigInt(amountMinor);
  const absolute = cents < 0n ? -cents : cents;
  return `${currency} ${cents < 0n ? '-' : ''}${formatInteger(String(absolute / 100n))},${String(absolute % 100n).padStart(2, '0')}`;
}
