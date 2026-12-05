// Mismo criterio que discordia-web (src/components/mentionCount.ts).

/** Tope visible de los badges de menciones: más que eso se muestra "99+". */
export const MAX_VISIBLE_MENTIONS = 99;

export function formatMentionCount(count: number, max = MAX_VISIBLE_MENTIONS): string {
  return count > max ? `${max}+` : String(count);
}

/** Texto accesible: "1 mención", "3 menciones". */
export function mentionCountLabel(count: number): string {
  return count === 1 ? '1 mención' : `${count} menciones`;
}

/** Texto accesible de solicitudes de amistad recibidas (US Amigos). */
export function friendRequestsLabel(count: number): string {
  return count === 1 ? '1 solicitud de amistad' : `${count} solicitudes de amistad`;
}

/** Texto accesible de DMs sin leer: "1 mensaje sin leer", "3 mensajes sin leer". */
export function unreadMessagesLabel(count: number): string {
  return count === 1 ? '1 mensaje sin leer' : `${count} mensajes sin leer`;
}

/** Texto accesible de solicitudes de transferencia de propiedad recibidas. */
export function ownershipRequestsLabel(count: number): string {
  return count === 1 ? '1 solicitud de transferencia' : `${count} solicitudes de transferencia`;
}
