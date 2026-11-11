// Logica pura de las llamadas privadas (sin React ni react-native) para testearla con node:test.

/** Datos del evento call:ended que importan para el aviso. */
export interface EndedInfo {
  reason: string;
  endedBy: string | null;
}

/**
 * Aviso para quien estaba en la llamada cuando el servidor la termino. null = no hace falta
 * avisar (colgue yo, o rechace yo). Mismos textos que la web.
 */
export function endNotice(event: EndedInfo, myId: string | undefined, peerName: string): string | null {
  const byMe = event.endedBy !== null && event.endedBy === myId;
  switch (event.reason) {
    case 'rejected':
      return byMe ? null : `${peerName} rechazó la llamada.`;
    case 'missed':
      return `${peerName} no respondió.`;
    case 'cancelled':
    case 'hangup':
      return byMe ? null : `${peerName} terminó la llamada.`;
    case 'disconnected':
      return 'Se cortó la conexión de la llamada.';
    default:
      return 'No se pudo completar la llamada.';
  }
}

/** Mensaje para un fallo del servidor al iniciar o atender, segun su `code` y status. null = usar el generico. */
export function callErrorFromCode(code: unknown, status: number): string | null {
  if (code === 'caller_busy') return 'Ya estás en otra llamada.';
  if (code === 'callee_busy') return 'Esa persona está en otra llamada.';
  if (code === 'call_blocked') return 'No podés llamar a este usuario.';
  if (code === 'call_ended') return 'La llamada ya terminó.';
  if (status === 503) return 'El servicio de llamadas no está disponible.';
  return null;
}

/** Aviso cuando una llamada entrante se pierde antes de atenderla. */
export function missedCallNotice(reason: string, callerName: string): string | null {
  return reason === 'missed' || reason === 'cancelled' ? `Llamada perdida de ${callerName}.` : null;
}
