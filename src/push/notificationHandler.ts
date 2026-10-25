import * as Notifications from 'expo-notifications';

import { isAppActive } from '../appState';

const HIDDEN = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
} as const;

const SHOWN = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
} as const;

/**
 * Qué hacer con un push que llega con la app abierta (como el Service Worker de la
 * web): en primer plano no se muestra nada, porque el socket de notificaciones ya
 * actualiza los badges y el centro de notificaciones. Con la app en segundo plano o
 * cerrada lo muestra Android, sin pasar por acá.
 *
 * Se registra al importar este módulo (App.tsx), una sola vez.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => (isAppActive() ? HIDDEN : SHOWN),
});
