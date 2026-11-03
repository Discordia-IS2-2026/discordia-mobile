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
  /**
   * sha256: SHA-256 nativo (expo-crypto) de salt ‖ PIN, el de los PIN nuevos.
   * pbkdf2-sha256: PBKDF2 en JS de los PIN creados antes; se migran a sha256 la
   * próxima vez que se ingresan bien.
   */
  algorithm: 'sha256' | 'pbkdf2-sha256';
  /** Solo para pbkdf2-sha256; en sha256 es 1. */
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

/**
 * Tope de cada llamada nativa (SecureStore, bytes aleatorios). Si el Keystore no
 * responde, la operación falla con un error en vez de dejar "Guardando…" para
 * siempre. El hash no entra acá: es JS y siempre termina.
 */
export const NATIVE_TIMEOUT_MS = 10_000;

export class PinStorageError extends Error {
  constructor(message = 'El almacenamiento seguro del dispositivo no respondió.') {
    super(message);
    this.name = 'PinStorageError';
  }
}

/** Rechaza con PinStorageError si `promise` no termina en NATIVE_TIMEOUT_MS. */
export function withTimeout<T>(promise: Promise<T>, ms = NATIVE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new PinStorageError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export const readSecure = (key: string) =>
  withTimeout(SecureStore.getItemAsync(key, SECURE_OPTIONS));
export const writeSecure = (key: string, value: string) =>
  withTimeout(SecureStore.setItemAsync(key, value, SECURE_OPTIONS));
export const deleteSecure = (key: string) =>
  withTimeout(SecureStore.deleteItemAsync(key, SECURE_OPTIONS));

export async function readSecureJson<T>(key: string): Promise<T | null> {
  const raw = await readSecure(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
