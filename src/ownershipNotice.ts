// Mismo criterio que discordia-web (src/components/ownershipNotice.ts).
import type { OwnershipHistoryItem } from '@discordia/core';

import type { Route } from './navigation';

/** Estado de una solicitud ya resuelta (no se ofrece aceptarla). */
const RESOLVED_LABEL: Record<OwnershipHistoryItem['status'], string | null> = {
  PENDING: null,
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
  CANCELLED: 'Cancelada',
};

/**
 * Texto de un aviso de transferencia (Historial y No leídos de Notificaciones).
 * `actorName`: el dueño en una solicitud, el destinatario en un resultado.
 * `serverName`: undefined si el servidor no está en tu lista.
 */
export function describeOwnershipNotice(
  item: Pick<OwnershipHistoryItem, 'kind'>,
  actorName: string | undefined,
  serverName: string | undefined,
): string {
  const actor = actorName ?? 'Alguien';
  if (item.kind === 'request') {
    return `${actor} te pidió que aceptes la propiedad de ${serverName ?? 'un servidor'}`;
  }
  const verb = item.kind === 'accepted' ? 'aceptó' : 'rechazó';
  return `${actor} ${verb} la transferencia de ${serverName ?? 'tu servidor'}`;
}

/** Segunda línea de una solicitud: su estado. null en los resultados. */
export function ownershipNoticeDetail(
  item: Pick<OwnershipHistoryItem, 'kind' | 'status'>,
): string | null {
  if (item.kind !== 'request') return null;
  return RESOLVED_LABEL[item.status] ?? 'Pendiente';
}

/**
 * A dónde lleva un aviso (como el push): una solicitud pendiente, a las
 * transferencias de ese servidor; un resultado o una solicitud ya resuelta, al servidor.
 */
export function ownershipNoticeRoute(
  item: Pick<OwnershipHistoryItem, 'kind' | 'status' | 'serverId'>,
  back?: Route,
): Route {
  return item.kind === 'request' && item.status === 'PENDING'
    ? { name: 'transfers', serverId: item.serverId }
    : { name: 'server-link', serverId: item.serverId, back };
}
