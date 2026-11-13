import { useEffect, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';

import type { Route } from '../navigation';
import { pushDestination } from './pushDestination';

/**
 * Abre la conversación del push que tocó el usuario:
 * - con la app abierta o en segundo plano, por addNotificationResponseReceivedListener;
 * - en arranque en frío, por getLastNotificationResponseAsync.
 *
 * El destino queda pendiente hasta que haya sesión (`userId`) y la navegación
 * inicial esté resuelta (al restaurar la sesión, o después del login). Cada
 * respuesta se procesa una sola vez (por identifier), y la de arranque en frío se
 * limpia para que no vuelva a abrirse en el próximo arranque.
 */
export function usePushNavigation(userId: string | null, go: (route: Route) => void): void {
  const [pending, setPending] = useState<Route | null>(null);
  const handled = useRef(new Set<string>());

  useEffect(() => {
    const handle = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      const destination = pushDestination(response.notification.request.content.data);
      if (destination) setPending(destination);
    };

    let active = true;
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!active) return;
        handle(response);
        if (response) void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      })
      .catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!userId || !pending) return;
    // Después del efecto de App que manda a login sin sesión: con sesión, va directo.
    go(pending);
    setPending(null);
  }, [userId, pending, go]);
}
