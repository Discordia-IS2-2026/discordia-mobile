// Mismo criterio que discordia-web (src/components/relativeTime.ts), sin
// Intl.RelativeTimeFormat: Hermes no lo trae en todas las versiones de Android.

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "ahora", "hace 5 min", "hace 3 h", "ayer", "hace 4 días". Desde 30 días: la
 * fecha ("21 oct"). El historial solo trae los últimos 30 días, así que casi
 * nunca llega ahí.
 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const elapsed = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (elapsed < MINUTE) return 'ahora';
  if (elapsed < HOUR) return `hace ${Math.trunc(elapsed / MINUTE)} min`;
  if (elapsed < DAY) return `hace ${Math.trunc(elapsed / HOUR)} h`;
  if (elapsed >= 30 * DAY) return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  const days = Math.trunc(elapsed / DAY);
  return days === 1 ? 'ayer' : `hace ${days} días`;
}
