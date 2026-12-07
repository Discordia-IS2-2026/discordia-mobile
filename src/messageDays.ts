// Separadores por día de la lista de mensajes, como en la web (messageFormat.ts de
// discordia-web): la fecha siempre completa ("30 de octubre de 2026"), sin "Hoy"/"Ayer",
// en la zona horaria del teléfono. Los meses van a mano (como relativeTime.ts) para no
// depender de los datos de Intl de Hermes.

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const pad = (value: number) => String(value).padStart(2, '0');

/** Día local del mensaje ("2026-10-30"), o '' si la fecha no sirve. Sin fecha (pendiente): hoy. */
export function dayKey(iso: string | null | undefined, now: Date = new Date()): string {
  const date = iso ? new Date(iso) : now;
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "30 de octubre de 2026" a partir de una clave de dayKey. */
export function formatDayKey(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  if (!year || !month || !day) return '';
  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}

/**
 * Si la fila abre un día: la primera de la lista o de un día distinto al de la fila
 * anterior en el tiempo. Una fila sin fecha válida no abre ni corta días.
 */
export function startsDay(key: string, previousKey: string | null | undefined): boolean {
  return key !== '' && key !== previousKey;
}
