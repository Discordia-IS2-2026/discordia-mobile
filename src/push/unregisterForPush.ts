import { pushDevicesApi } from './pushDevicesApi';
import { clearPushToken, readPushToken } from './pushTokenStore';

/** Lo máximo que el logout espera al back (como unsubscribeThisBrowser de la web). */
const UNREGISTER_TIMEOUT_MS = 3000;

/**
 * Da de baja este teléfono antes de cerrar sesión, mientras todavía hay token de
 * acceso. Nunca rechaza ni demora el logout más de 3 s, y siempre borra el token
 * guardado: si el DELETE no llegó, el back lo limpia cuando Expo lo dé por no
 * registrado (o lo reasigna al próximo usuario que inicie sesión en el teléfono).
 */
export async function unregisterForPush(): Promise<void> {
  try {
    const token = await readPushToken();
    if (!token) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve();
      }, UNREGISTER_TIMEOUT_MS);
    });
    await Promise.race([
      pushDevicesApi.unregister(token, controller.signal).catch(() => undefined),
      timeout,
    ]);
    clearTimeout(timer);
  } catch {
    // Best effort: el logout sigue igual.
  } finally {
    await clearPushToken();
  }
}
