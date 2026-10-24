import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { pushDevicesApi } from './pushDevicesApi';
import { readPushToken, writePushToken } from './pushTokenStore';

/** Canal de Android al que llegan los push (el back manda channelId: 'default'). */
export const ANDROID_CHANNEL_ID = 'default';

const log = (message: string, error?: unknown) => {
  // Solo el mensaje: nunca el token.
  console.warn(`[push] ${message}`, error instanceof Error ? error.message : (error ?? ''));
};

/** projectId de EAS (app.json → extra.eas.projectId): sin él Expo no emite tokens. */
const easProjectId = (): string | undefined => {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
};

/** Pide el token de Expo y lo registra; si cambió, da de baja el anterior. */
const syncToken = async (projectId: string): Promise<void> => {
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const previous = await readPushToken();
  await pushDevicesApi.register(token, 'android');
  await writePushToken(token);
  if (previous && previous !== token) {
    await pushDevicesApi.unregister(previous).catch(() => undefined);
  }
};

/**
 * Registra este teléfono para recibir push (solo Android, solo dispositivo físico).
 * Pide el permiso solo si todavía no se decidió: si el usuario lo denegó, no
 * insiste. Best effort: cualquier error va al log y la app sigue igual.
 *
 * Devuelve cómo dejar de escuchar cambios de token (al cerrar sesión o cambiar de
 * usuario).
 */
export async function registerForPush(): Promise<() => void> {
  const noop = () => undefined;
  if (Platform.OS !== 'android' || !Device.isDevice) return noop;

  try {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: 'Menciones y mensajes directos',
      importance: Notifications.AndroidImportance.HIGH,
    });

    let { status } = await Notifications.getPermissionsAsync();
    if (status === 'denied') return noop;
    if (status !== 'granted') {
      ({ status } = await Notifications.requestPermissionsAsync());
      if (status !== 'granted') return noop;
    }

    const projectId = easProjectId();
    if (!projectId) {
      log('missing extra.eas.projectId in app.json: push disabled');
      return noop;
    }

    await syncToken(projectId);

    // El token nativo (FCM) cambió: Expo emite otro token, que se registra de nuevo.
    const subscription = Notifications.addPushTokenListener(() => {
      syncToken(projectId).catch((error: unknown) => log('could not refresh the push token', error));
    });
    return () => subscription.remove();
  } catch (error) {
    log('could not register for push notifications', error);
    return noop;
  }
}
