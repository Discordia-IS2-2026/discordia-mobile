import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** Permiso de notificaciones del sistema (Android). 'undetermined' si no se pudo leer. */
export const getNotificationPermission = async (): Promise<NotificationPermission> => {
  if (Platform.OS !== 'android') return 'undetermined';
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted' || status === 'denied' ? status : 'undetermined';
  } catch {
    return 'undetermined';
  }
};

/** Ajustes de la app en el sistema, para volver a habilitar las notificaciones. */
export const openNotificationSettings = (): void => {
  void Linking.openSettings().catch(() => undefined);
};
