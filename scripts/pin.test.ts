import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_SESSION_KEY,
  configureDiscordia,
  getStoredSession,
  removeStoredSession,
  storeSession,
} from '@discordia/core';
import type { AuthSession, StorageAdapter } from '@discordia/core';
import {
  // @ts-expect-error: stub de vitest (JS), con helpers propios para los tests.
  __failNextSecureWrite,
  // @ts-expect-error: idem.
  __holdSecureStore,
  // @ts-expect-error: idem.
  __resetSecureStore,
  // @ts-expect-error: idem.
  __secureStoreEntries,
} from 'expo-secure-store';

import {
  InvalidPinError,
  PIN_ALGORITHM,
  PIN_ITERATIONS,
  PinStorageError,
  hashPin,
  hashPinPbkdf2,
  PIN_LOCK_MS,
  clearAll,
  disablePin,
  enablePin,
  getLockState,
  isPinEnabled,
  isValidPin,
  verifyPin,
} from '../src/pin/pinStore';
import {
  NATIVE_TIMEOUT_MS,
  PIN_ATTEMPTS_KEY,
  PIN_RECORD_KEY,
  PIN_SESSION_KEY,
} from '../src/pin/secureStorage';
import { createMobileStorage, readProtectedSession } from '../src/storage';

const asyncStorage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    multiGet: async (keys: string[]) => keys.map((key) => [key, asyncStorage.get(key) ?? null]),
    getItem: async (key: string) => asyncStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void asyncStorage.set(key, value),
    removeItem: async (key: string) => void asyncStorage.delete(key),
  },
}));

const session = (userId = 'u1', access = 'access-1'): AuthSession => ({
  user: {
    id: userId,
    name: 'Ana',
    email: 'ana@example.com',
    role: 'user',
    created_at: '2026-01-01T00:00:00.000Z',
  },
  access_token: access,
  refresh_token: `refresh-${userId}`,
  expires_in: 3600,
});

const PIN = '482915';
const secure = () => __secureStoreEntries() as Map<string, string>;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Arranque en frío de la app: storage nuevo desde lo persistido, como App.tsx. */
async function boot(): Promise<StorageAdapter> {
  const storage = await createMobileStorage();
  configureDiscordia({
    apiUrl: 'https://gateway.example',
    messagingUrl: 'https://messaging.example',
    storage,
  });
  return storage;
}

/** Usuario logueado (como después de login()) con el PIN activado. */
async function loggedInWithPin(pin = PIN) {
  await boot();
  storeSession(session());
  await settle();
  await enablePin(pin, session());
}

beforeEach(() => {
  __resetSecureStore();
  asyncStorage.clear();
});

describe('formato del PIN', () => {
  it('acepta 6 o más dígitos y rechaza menos de 6 o caracteres que no son números', () => {
    for (const pin of ['123456', '000000', '1234567890']) expect(isValidPin(pin)).toBe(true);
    for (const pin of ['', '12345', '12a456', '123 456', ' 123456', '١٢٣٤٥٦', '12345.6'])
      expect(isValidPin(pin)).toBe(false);
  });

  it('enablePin rechaza un PIN inválido sin guardar nada', async () => {
    await boot();
    for (const pin of ['12345', 'abcdef', '12345a']) {
      await expect(enablePin(pin, session())).rejects.toBeInstanceOf(InvalidPinError);
    }
    expect(secure().size).toBe(0);
    expect(await isPinEnabled()).toBe(false);
  });
});

describe('enablePin (CA1)', () => {
  it('guarda hash, salt e iteraciones (nunca el PIN) y mueve la sesión a SecureStore', async () => {
    await boot();
    storeSession(session());
    await settle();
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(true);

    await enablePin(PIN, session());

    const record = JSON.parse(secure().get(PIN_RECORD_KEY)!);
    expect(record).toMatchObject({
      version: 1,
      userId: 'u1',
      algorithm: 'sha256',
      iterations: 1,
    });
    expect(PIN_ALGORITHM).toBe('sha256');
    expect(record.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
    for (const value of [...secure().values(), ...asyncStorage.values()]) {
      expect(value).not.toContain(PIN);
    }
    expect(JSON.parse(secure().get(PIN_SESSION_KEY)!)).toEqual(session());
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(false);
    expect(await isPinEnabled()).toBe(true);
  });

  it('cada activación usa un salt nuevo', async () => {
    await loggedInWithPin();
    const first = JSON.parse(secure().get(PIN_RECORD_KEY)!);
    await enablePin(PIN, session());
    const second = JSON.parse(secure().get(PIN_RECORD_KEY)!);
    expect(second.salt).not.toBe(first.salt);
    expect(second.hash).not.toBe(first.hash);
  });
});

describe('verifyPin (CA2/CA3)', () => {
  it('con el PIN correcto devuelve la sesión guardada', async () => {
    await loggedInWithPin();
    expect(await verifyPin(PIN)).toEqual({ status: 'ok', session: session() });
    expect(await getLockState()).toEqual({ status: 'available', attemptsLeft: 5 });
  });

  it('cada fallo descuenta un intento y al 5.º bloquea 5 minutos', async () => {
    await loggedInWithPin();
    const start = Date.UTC(2026, 10, 3, 12);
    const now = () => start;

    for (const attemptsLeft of [4, 3, 2, 1]) {
      expect(await verifyPin('000000', { now })).toEqual({ status: 'incorrect', attemptsLeft });
    }
    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 1 });
    expect(await verifyPin('000000', { now })).toEqual({
      status: 'locked',
      lockedUntil: start + PIN_LOCK_MS,
    });
    expect(PIN_LOCK_MS).toBe(5 * 60 * 1000);
  });

  it('durante el bloqueo rechaza aunque el PIN sea correcto, y pasado vuelve con 5 intentos', async () => {
    await loggedInWithPin();
    let time = Date.UTC(2026, 10, 3, 12);
    const now = () => time;
    for (let i = 0; i < 5; i++) await verifyPin('000000', { now });
    const lockedUntil = time + PIN_LOCK_MS;

    time += PIN_LOCK_MS - 1;
    expect(await verifyPin(PIN, { now })).toEqual({ status: 'locked', lockedUntil });
    expect(await getLockState({ now })).toEqual({ status: 'locked', lockedUntil });

    time = lockedUntil;
    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 5 });
    expect(await verifyPin('111111', { now })).toEqual({ status: 'incorrect', attemptsLeft: 4 });
    expect(await verifyPin(PIN, { now })).toMatchObject({ status: 'ok' });
    // Un acierto reinicia los intentos.
    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 5 });
  });

  it('los intentos y el bloqueo sobreviven a cerrar y abrir la app', async () => {
    await loggedInWithPin();
    const now = () => Date.UTC(2026, 10, 3, 12);
    await verifyPin('000000', { now });
    await verifyPin('000000', { now });

    await boot();

    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 3 });
    expect(JSON.parse(secure().get(PIN_ATTEMPTS_KEY)!)).toEqual({ failures: 2, lockedUntil: null });
    expect(asyncStorage.size).toBe(0);
  });

  it('un formato inválido no cuenta como intento', async () => {
    await loggedInWithPin();
    expect(await verifyPin('12')).toEqual({ status: 'invalid' });
    expect(await getLockState()).toEqual({ status: 'available', attemptsLeft: 5 });
  });

  it('sin PIN configurado responde disabled', async () => {
    await boot();
    expect(await verifyPin(PIN)).toEqual({ status: 'disabled' });
    expect(await getLockState()).toEqual({ status: 'disabled' });
  });
});

describe('login completo con el PIN activo (CA3)', () => {
  it('durante el bloqueo, entrar con email y contraseña reinicia los intentos y el PIN sigue', async () => {
    await loggedInWithPin();
    const time = Date.UTC(2026, 10, 3, 12);
    const now = () => time;
    for (let i = 0; i < 5; i++) await verifyPin('000000', { now });
    expect((await getLockState({ now })).status).toBe('locked');

    // Arranque bloqueado: core sin usuario. El login completo pasa por storeSession.
    await boot();
    expect(getStoredSession()).toBeNull();
    storeSession(session('u1', 'access-from-password'));
    await settle();

    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 5 });
    expect(await readProtectedSession()).toEqual(session('u1', 'access-from-password'));
    expect(await verifyPin(PIN, { now })).toEqual({
      status: 'ok',
      session: session('u1', 'access-from-password'),
    });
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(false);
  });

  it('cada login o refresh actualiza la sesión guardada en SecureStore', async () => {
    await loggedInWithPin();
    storeSession({ ...session(), access_token: 'renewed' });
    await settle();
    expect((await readProtectedSession())?.access_token).toBe('renewed');
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(false);
  });

  it('un login de otro usuario en el teléfono desactiva el PIN del anterior', async () => {
    await loggedInWithPin();
    storeSession(session('u2'));
    await settle();

    expect(await isPinEnabled()).toBe(false);
    expect(secure().size).toBe(0);
    expect(JSON.parse(asyncStorage.get(AUTH_SESSION_KEY)!)).toEqual(session('u2'));
  });
});

describe('arranque', () => {
  it('con el PIN activo la sesión no se carga sola: core arranca sin usuario', async () => {
    await loggedInWithPin();
    // Una copia vieja en AsyncStorage tampoco saltea el PIN.
    asyncStorage.set(AUTH_SESSION_KEY, JSON.stringify(session()));

    const storage = await boot();

    expect(storage.getItem(AUTH_SESSION_KEY)).toBeNull();
    expect(getStoredSession()).toBeNull();
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(false);
    expect(await readProtectedSession()).toEqual(session());
  });

  it('sin PIN todo sigue igual: la sesión se precarga y se guarda en AsyncStorage', async () => {
    asyncStorage.set(AUTH_SESSION_KEY, JSON.stringify(session()));

    const storage = await boot();

    expect(getStoredSession()).toEqual(session());
    storage.setItem('otra.key', 'valor');
    storeSession(session('u1', 'renewed'));
    removeStoredSession();
    storeSession(session('u1', 'again'));
    await settle();
    expect(JSON.parse(asyncStorage.get(AUTH_SESSION_KEY)!).access_token).toBe('again');
    expect(asyncStorage.get('otra.key')).toBe('valor');
    expect(secure().size).toBe(0);
  });

  it('un 401 borra la sesión guardada pero deja el PIN: hace falta el login completo', async () => {
    await loggedInWithPin();
    // El handler del 401 de core llama a removeStoredSession.
    removeStoredSession();
    await settle();

    expect(await isPinEnabled()).toBe(true);
    expect(await getLockState()).toEqual({ status: 'no-session' });
    expect(await verifyPin(PIN)).toEqual({ status: 'no-session' });
  });
});

describe('desactivar y logout', () => {
  it('disablePin borra el PIN y la sesión vuelve a AsyncStorage', async () => {
    await loggedInWithPin();

    await disablePin();

    expect(secure().size).toBe(0);
    expect(JSON.parse(asyncStorage.get(AUTH_SESSION_KEY)!)).toEqual(session());
    await boot();
    expect(getStoredSession()).toEqual(session());
  });

  it('logout (clearAll + logout de core) borra el PIN, los intentos y la sesión', async () => {
    await loggedInWithPin();
    await verifyPin('000000');

    await clearAll();
    // Core todavía tiene la sesión en memoria para revocarla en el servidor...
    expect(getStoredSession()).toEqual(session());
    // ...y su logout la borra.
    removeStoredSession();
    await settle();

    expect(secure().size).toBe(0);
    expect(asyncStorage.size).toBe(0);
    await boot();
    expect(getStoredSession()).toBeNull();
    expect(await getLockState()).toEqual({ status: 'disabled' });
  });

  it('en otro dispositivo (SecureStore vacío) no hay PIN y se pide el login completo (CA4)', async () => {
    await loggedInWithPin();
    __resetSecureStore();
    asyncStorage.clear();

    await boot();

    expect(await isPinEnabled()).toBe(false);
    expect(getStoredSession()).toBeNull();
  });
});

describe('rendimiento y fallos del almacenamiento', () => {
  it('el hash nuevo es SHA-256 de salt ‖ PIN: determinístico y distinto con otro salt', async () => {
    const salt = new Uint8Array(16).fill(7);
    const first = await hashPin(PIN, salt);
    expect(first).toHaveLength(32);
    expect(await hashPin(PIN, salt)).toEqual(first);
    expect(await hashPin(PIN, new Uint8Array(16))).not.toEqual(first);
    expect(await hashPin('482916', salt)).not.toEqual(first);
  });

  it('un PIN viejo con PBKDF2 sigue funcionando y al acertar se migra a sha256', async () => {
    await loggedInWithPin();
    // Registro como los que creó la versión anterior (PBKDF2, 10 000 iteraciones).
    const salt = new Uint8Array(16).fill(3);
    const legacy = {
      ...JSON.parse(secure().get(PIN_RECORD_KEY)!),
      algorithm: 'pbkdf2-sha256',
      iterations: PIN_ITERATIONS,
      salt: Buffer.from(salt).toString('hex'),
      hash: Buffer.from(await hashPinPbkdf2(PIN, salt, PIN_ITERATIONS)).toString('hex'),
    };
    const { setItemAsync } = await import('expo-secure-store');
    await setItemAsync(PIN_RECORD_KEY, JSON.stringify(legacy));

    expect(await verifyPin('000000')).toEqual({ status: 'incorrect', attemptsLeft: 4 });
    expect(JSON.parse(secure().get(PIN_RECORD_KEY)!).algorithm).toBe('pbkdf2-sha256');

    expect((await verifyPin(PIN)).status).toBe('ok');
    const migrated = JSON.parse(secure().get(PIN_RECORD_KEY)!);
    expect(migrated).toMatchObject({ algorithm: 'sha256', iterations: 1, userId: 'u1' });
    expect(migrated.salt).not.toBe(legacy.salt);
    // El mismo PIN sigue entrando, ahora con el hash nativo.
    expect((await verifyPin(PIN)).status).toBe('ok');
    expect((await verifyPin('000000')).status).toBe('incorrect');
  });

  it('si SecureStore no puede escribir, enablePin falla (no queda "activado" a medias)', async () => {
    await boot();
    storeSession(session());
    await settle();
    __failNextSecureWrite();

    await expect(enablePin(PIN, session())).rejects.toThrow('Keystore no disponible');

    expect(await isPinEnabled()).toBe(false);
    // La sesión sigue donde estaba: sin PIN, en AsyncStorage.
    expect(asyncStorage.has(AUTH_SESSION_KEY)).toBe(true);
  });

  it('protectSession propaga el error de SecureStore', async () => {
    await boot();
    storeSession(session());
    await settle();
    const { protectSession } = await import('../src/storage');
    __failNextSecureWrite();
    await expect(protectSession(session())).rejects.toThrow('Keystore no disponible');
    // La cola sigue andando para las escrituras siguientes.
    await protectSession(session());
    expect(JSON.parse(secure().get(PIN_SESSION_KEY)!)).toEqual(session());
  });

  it('un Keystore colgado termina en PinStorageError, no en una espera infinita', async () => {
    await loggedInWithPin();
    vi.useFakeTimers();
    const release = __holdSecureStore();
    try {
      const pending = getLockState();
      const outcome = expect(pending).rejects.toBeInstanceOf(PinStorageError);
      await vi.advanceTimersByTimeAsync(NATIVE_TIMEOUT_MS + 1);
      await outcome;

      const verifying = verifyPin(PIN);
      const verifyOutcome = expect(verifying).rejects.toBeInstanceOf(PinStorageError);
      await vi.advanceTimersByTimeAsync(NATIVE_TIMEOUT_MS + 1);
      await verifyOutcome;
    } finally {
      release();
      vi.useRealTimers();
    }
    // Liberado, todo vuelve a andar.
    expect((await verifyPin(PIN)).status).toBe('ok');
  });
});
