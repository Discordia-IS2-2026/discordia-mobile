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
