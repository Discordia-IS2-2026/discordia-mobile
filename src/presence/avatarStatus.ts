import type { UserPresenceStatus } from '@discordia/core';

import type { AvatarStatus } from '../components/Avatar';

/**
 * Estado visible de presencia -> punto del Avatar. `idle` (ausente) usa el color "away";
 * sin dato se muestra desconectado.
 */
export function toAvatarStatus(status: UserPresenceStatus | undefined): AvatarStatus {
  switch (status) {
    case 'online':
      return 'online';
    case 'idle':
      return 'away';
    case 'dnd':
      return 'dnd';
    default:
      return 'offline';
  }
}

const PRESENCE_LABEL: Record<UserPresenceStatus, string> = {
  online: 'En línea',
  idle: 'Ausente',
  dnd: 'No molestar',
  offline: 'Desconectado',
};

/** Texto del estado visible; sin dato, desconectado (igual que el punto). */
export function presenceLabel(status: UserPresenceStatus | undefined): string {
  return PRESENCE_LABEL[status ?? 'offline'];
}
