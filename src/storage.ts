import AsyncStorage from '@react-native-async-storage/async-storage';

import { AUTH_SESSION_KEY } from '@discordia/core';
import type { AuthSession, StorageAdapter } from '@discordia/core';

import {
  PIN_ATTEMPTS_KEY,
  PIN_RECORD_KEY,
  PIN_SESSION_KEY,
  deleteSecure,
  readSecureJson,
  writeSecure,
} from './pin/secureStorage';
import type { PinRecord } from './pin/secureStorage';

let cache = new Map<string, string>();

/**
 * Con el PIN activo (SCRUM-48) la sesión vive en SecureStore y no en AsyncStorage.
 * `pinUserId` es de quién es el PIN: una sesión de otro usuario lo desactiva.
 */
let pinUserId: string | null = null;

// Las escrituras a SecureStore van en orden: dos storeSession seguidos no se pisan.
// La cola nunca rechaza (una escritura fallida no frena a las siguientes), pero el
// que espera su escritura recibe el error: activar el PIN no puede "salir bien" sin
// haber guardado la sesión.
let secureWrites: Promise<unknown> = Promise.resolve();
const queueSecure = <T,>(write: () => Promise<T>): Promise<T> => {
  const result = secureWrites.then(write, write);
  secureWrites = result.catch(() => undefined);
  return result;
};

/** Escrituras que dispara core (storeSession, 401): la sesión sigue en memoria aunque fallen. */
const queueSecureInBackground = (write: () => Promise<unknown>) => {
  queueSecure(write).catch(() => {});
};

const sessionUserId = (value: string): string | null => {
  try {
    return (JSON.parse(value) as AuthSession).user?.id ?? null;
  } catch {
    return null;
  }
};

/** Sesión al modo de siempre (AsyncStorage) y el PIN, si lo había, desactivado. */
function dropPin(value: string | null) {
  pinUserId = null;
  queueSecureInBackground(async () => {
    await deleteSecure(PIN_SESSION_KEY);
    await deleteSecure(PIN_RECORD_KEY);
    await deleteSecure(PIN_ATTEMPTS_KEY);
  });
  if (value !== null) AsyncStorage.setItem(AUTH_SESSION_KEY, value).catch(() => {});
}

/**
 * AsyncStorage es async; el core lee la sesión de forma síncrona. Por eso
 * pre-cargamos las keys en un cache antes de configurar el core y escribimos
 * en memoria + fire-and-forget al disco.
 *
 * Con el PIN activo, la sesión NO se precarga: core arranca sin usuario y la app
 * muestra la pantalla del PIN, que la lee de SecureStore (readProtectedSession) y
 * entra con login(). Todo login posterior (contraseña, 2FA, Google, PIN) y cada
 * refresh la vuelven a guardar en SecureStore.
 */
export async function createMobileStorage(): Promise<StorageAdapter> {
  const [entries, record] = await Promise.all([
    AsyncStorage.multiGet([AUTH_SESSION_KEY]),
    readSecureJson<PinRecord>(PIN_RECORD_KEY).catch(() => null),
  ]);
  pinUserId = record?.userId ?? null;
  cache = new Map(
    entries.filter((entry): entry is [string, string] => entry[1] !== null),
  );
  if (pinUserId) {
    // Una copia vieja en AsyncStorage (por ejemplo, de antes de activar el PIN) no
    // puede saltear el PIN.
    cache.delete(AUTH_SESSION_KEY);
    AsyncStorage.removeItem(AUTH_SESSION_KEY).catch(() => {});
  }

  return {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => {
      cache.set(key, value);
      if (key === AUTH_SESSION_KEY && pinUserId) {
        if (sessionUserId(value) !== pinUserId) {
          // Entró otro usuario en este teléfono: el PIN era del anterior.
          dropPin(value);
          return;
        }
        // Un login completo (o el del PIN) reinicia los intentos fallidos (CA3).
        queueSecureInBackground(async () => {
          await writeSecure(PIN_SESSION_KEY, value);
          await deleteSecure(PIN_ATTEMPTS_KEY);
        });
        return;
      }
      AsyncStorage.setItem(key, value).catch(() => {
        // La sesión sigue en memoria aunque falle la persistencia.
      });
    },
    removeItem: (key) => {
      cache.delete(key);
      if (key === AUTH_SESSION_KEY && pinUserId) {
        // 401 o sesión vencida: se borra la sesión pero el PIN queda configurado.
        // El que borra el PIN es el logout (clearAll).
        queueSecureInBackground(() => deleteSecure(PIN_SESSION_KEY));
      }
      AsyncStorage.removeItem(key).catch(() => {});
    },
  };
}

/** La sesión guardada bajo el PIN, sin entregársela a core (la usa la pantalla del PIN). */
export async function readProtectedSession(): Promise<AuthSession | null> {
  await secureWrites;
  return readSecureJson<AuthSession>(PIN_SESSION_KEY);
}

/**
 * Al activar el PIN: la sesión pasa a SecureStore y sale de AsyncStorage. Espera a
 * que quede escrita (si la app muere justo después, el PIN no queda a medias).
 */
export async function protectSession(session: AuthSession): Promise<void> {
  await queueSecure(() => writeSecure(PIN_SESSION_KEY, JSON.stringify(session)));
  await AsyncStorage.removeItem(AUTH_SESSION_KEY);
  pinUserId = session.user.id;
}

/** Al desactivar el PIN: la sesión vuelve a AsyncStorage, como antes. */
export async function unprotectSession(): Promise<void> {
  pinUserId = null;
  const value = cache.get(AUTH_SESSION_KEY) ?? null;
  await queueSecure(() => deleteSecure(PIN_SESSION_KEY));
  if (value !== null) await AsyncStorage.setItem(AUTH_SESSION_KEY, value);
}

/**
 * Logout (D1): borra el PIN y la sesión de SecureStore. La copia en memoria queda
 * para que el logout de core la revoque en el servidor y después la borre.
 */
export async function forgetProtectedSession(): Promise<void> {
  pinUserId = null;
  await queueSecure(async () => {
    await deleteSecure(PIN_SESSION_KEY);
    await deleteSecure(PIN_RECORD_KEY);
    await deleteSecure(PIN_ATTEMPTS_KEY);
  });
}
