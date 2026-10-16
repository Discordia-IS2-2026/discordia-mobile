import { useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { UnreadProvider, createNotificationsSocket } from '@discordia/core';

import { isAppActive } from '../appState';
import { createForegroundReconnector } from './foregroundReconnect';

/**
 * UnreadProvider de core con el ciclo de vida de la app:
 * - en segundo plano nada cuenta como "visible": la actividad del canal abierto
 *   lo marca sin leer (nadie lo está viendo);
 * - al volver de segundo plano se reconecta el socket, y core recarga los no
 *   leídos en ese `connect`.
 */
export function MobileUnreadProvider({ children }: PropsWithChildren) {
  const [reconnector] = useState(() => createForegroundReconnector(createNotificationsSocket));

  useEffect(() => {
    let wasInBackground = false;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        wasInBackground = true;
      } else if (state === 'active' && wasInBackground) {
        wasInBackground = false;
        reconnector.reconnect();
      }
    });
    return () => subscription.remove();
  }, [reconnector]);

  return (
    <UnreadProvider createSocket={reconnector.createSocket} isVisible={isAppActive}>
      {children}
    </UnreadProvider>
  );
}
