import * as SecureStore from 'expo-secure-store';

/**
 * Todo lo del PIN (SCRUM-48) vive en SecureStore: Keystore en Android, Keychain en
 * iOS. THIS_DEVICE_ONLY: no viaja a backups ni a otro dispositivo (CA4). El plugin
 * de expo-secure-store además lo excluye del Auto Backup de Android.
 */
export const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Hash, salt e iteraciones del PIN, y de qué usuario es. */
export const PIN_RECORD_KEY = 'discordia.pin.record';
/** Intentos fallidos y hasta cuándo está bloqueado. */
export const PIN_ATTEMPTS_KEY = 'discordia.pin.attempts';
/** La sesión de core mientras el PIN está activo (en AsyncStorage no queda nada). */
export const PIN_SESSION_KEY = 'discordia.pin.session';

export interface PinRecord {
  version: 1;
  userId: string;
  algorithm: 'pbkdf2-sha256';
  iterations: number;
  /** Hex, 16 bytes aleatorios de expo-crypto. */
  salt: string;
  /** Hex, 32 bytes. */
  hash: string;
  createdAt: string;
}

export interface PinAttempts {
  failures: number;
  /** epoch ms; null = sin bloqueo. */
  lockedUntil: number | null;
}

export const readSecure = (key: string) => SecureStore.getItemAsync(key, SECURE_OPTIONS);
export const writeSecure = (key: string, value: string) =>
  SecureStore.setItemAsync(key, value, SECURE_OPTIONS);
export const deleteSecure = (key: string) => SecureStore.deleteItemAsync(key, SECURE_OPTIONS);

export async function readSecureJson<T>(key: string): Promise<T | null> {
  const raw = await readSecure(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
