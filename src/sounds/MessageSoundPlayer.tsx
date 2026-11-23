import { resolveMessageSound, useMessageAlerts, useSoundPreferences } from '@discordia/core';

import { playMessageSound } from './soundPlayer';

/**
 * Hace sonar el sonido de mensaje elegido con cada mensaje que lo merece, con la
 * app abierta (menciones, canales con notificaciones en "todos" y DMs).
 */
export function MessageSoundPlayer() {
  const { preferences } = useSoundPreferences();
  useMessageAlerts(() => playMessageSound(resolveMessageSound(preferences)));
  return null;
}
