import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { CryptoDigestAlgorithm, digest, getRandomBytesAsync } from 'expo-crypto';

import type { AuthSession } from '@discordia/core';

import {
  forgetProtectedSession,
  protectSession,
  readProtectedSession,
  unprotectSession,
} from '../storage';
import {
  PIN_ATTEMPTS_KEY,
  PIN_RECORD_KEY,
  deleteSecure,
  readSecureJson,
  withTimeout,
  writeSecure,
} from './secureStorage';

export { PinStorageError } from './secureStorage';
import type { PinAttempts, PinRecord } from './secureStorage';

/** SCRUM-48: al menos 6 dígitos, solo números. */
export const PIN_MIN_LENGTH = 6;
/** CA3: 5 intentos fallidos bloquean el PIN 5 minutos y la app pide email y contraseña. */
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MS = 5 * 60 * 1000;

/**
 * Hash de los PIN nuevos: SHA-256 nativo (expo-crypto) de salt ‖ PIN, en milisegundos.
 *
 * Medido en el celular (APK de release): PBKDF2 con 10 000 iteraciones en JS
 * (@noble/hashes sobre Hermes) tarda ~4,7 s; SHA-256 nativo, unos ms.
 *
 * Por qué no un hash lento: con un PIN de 6 dígitos (10^6 combinaciones) ningún hash
 * resiste un ataque offline (aun PBKDF2 con 100 000 iteraciones se recorre entero en
 * minutos en una PC), así que esos segundos de espera en cada entrada no compran
 * seguridad. La protección real es SecureStore (el registro está cifrado con el
 * Keystore/Keychain y no sale del dispositivo) y el límite de 5 intentos; el salt
 * evita tablas precalculadas.
 */
export const PIN_ALGORITHM = 'sha256' as const;

/**
 * Iteraciones de los PIN viejos (pbkdf2-sha256): solo para verificarlos y migrarlos.
 * Cada registro guarda las suyas; este valor es el de los que se crearon con 10 000.
 * Los PIN nuevos no usan PBKDF2: ~4,7 s medidos en el celular (ver PIN_ALGORITHM).
 */
export const PIN_ITERATIONS = 10_000;

/** Cada cuánto `pbkdf2Async` le devuelve el hilo a React Native (ms de cálculo seguido). */
const HASH_ASYNC_TICK_MS = 25;

const SALT_BYTES = 16;
const HASH_BYTES = 32;

export class InvalidPinError extends Error {
  constructor() {
    super(`El PIN tiene que tener al menos ${PIN_MIN_LENGTH} dígitos, solo números.`);
    this.name = 'InvalidPinError';
  }
}

export const isValidPin = (pin: string): boolean => new RegExp(`^\\d{${PIN_MIN_LENGTH},}$`).test(pin);

export interface PinClock {
  /** epoch ms; inyectable para testear el bloqueo. */
  now?: () => number;
}

export type PinLockState =
  /** No hay PIN en este dispositivo. */
  | { status: 'disabled' }
  /** Hay PIN pero no sesión guardada (vencida o revocada): hace falta el login completo. */
  | { status: 'no-session' }
  | { status: 'locked'; lockedUntil: number }
  | { status: 'available'; attemptsLeft: number };

export type PinVerifyResult =
  /** La sesión guardada, para renovarla con el refresh y entrar con login(). */
  | { status: 'ok'; session: AuthSession }
  | { status: 'incorrect'; attemptsLeft: number }
  | { status: 'locked'; lockedUntil: number }
  /** Formato inválido: no cuenta como intento. */
  | { status: 'invalid' }
  | { status: 'disabled' }
  | { status: 'no-session' };

// El PIN son dígitos ASCII: bytes directos, sin depender de TextEncoder en Hermes.
const pinBytes = (pin: string) => Uint8Array.from(pin, (digit) => digit.charCodeAt(0));

/** PBKDF2-HMAC-SHA256 de 32 bytes (PIN viejos). `pbkdf2Async` cede el hilo. */
export const hashPinPbkdf2 = (pin: string, salt: Uint8Array, iterations: number) =>
  pbkdf2Async(sha256, pinBytes(pin), salt, {
    c: iterations,
    dkLen: HASH_BYTES,
    asyncTick: HASH_ASYNC_TICK_MS,
  });

/** SHA-256 nativo de salt ‖ PIN (32 bytes). */
export async function hashPin(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  const pinPart = pinBytes(pin);
  const input = new Uint8Array(salt.length + pinPart.length);
  input.set(salt);
  input.set(pinPart, salt.length);
  return new Uint8Array(await withTimeout(digest(CryptoDigestAlgorithm.SHA256, input)));
}

/** El hash con el algoritmo que dice el registro (los viejos siguen funcionando). */
const hashForRecord = (pin: string, record: PinRecord) => {
  const salt = hexToBytes(record.salt);
  return record.algorithm === 'pbkdf2-sha256'
    ? hashPinPbkdf2(pin, salt, record.iterations)
    : hashPin(pin, salt);
};

/** Registro nuevo con sha256 y salt nuevo (al activar, cambiar o migrar). */
async function createRecord(pin: string, userId: string): Promise<PinRecord> {
  const salt = await withTimeout(getRandomBytesAsync(SALT_BYTES));
  const hash = await hashPin(pin, salt);
  return {
    version: 1,
    userId,
    algorithm: PIN_ALGORITHM,
    iterations: 1,
    salt: bytesToHex(salt),
    hash: bytesToHex(hash),
    createdAt: new Date().toISOString(),
  };
}

/** Comparación en tiempo constante: recorre todo aunque difiera el primer byte. */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

const readRecord = () => readSecureJson<PinRecord>(PIN_RECORD_KEY);
const readAttempts = async (): Promise<PinAttempts> =>
  (await readSecureJson<PinAttempts>(PIN_ATTEMPTS_KEY)) ?? { failures: 0, lockedUntil: null };
const writeAttempts = (attempts: PinAttempts) =>
  writeSecure(PIN_ATTEMPTS_KEY, JSON.stringify(attempts));

/** Un bloqueo vencido vuelve a dar 5 intentos nuevos. */
const currentAttempts = (attempts: PinAttempts, now: number): PinAttempts =>
  attempts.lockedUntil !== null && attempts.lockedUntil <= now
    ? { failures: 0, lockedUntil: null }
    : attempts;

export async function isPinEnabled(): Promise<boolean> {
  return (await readRecord()) !== null;
}

/**
 * CA1: activa el PIN con la sesión abierta. Guarda solo el hash (con salt y sus
 * iteraciones) y mueve la sesión a SecureStore. El PIN en claro no se guarda.
 */
export async function enablePin(pin: string, session: AuthSession): Promise<void> {
  if (!isValidPin(pin)) throw new InvalidPinError();
  const record = await createRecord(pin, session.user.id);
  await writeSecure(PIN_RECORD_KEY, JSON.stringify(record));
  await deleteSecure(PIN_ATTEMPTS_KEY);
  await protectSession(session);
}

export async function getLockState({ now = Date.now }: PinClock = {}): Promise<PinLockState> {
  if (!(await readRecord())) return { status: 'disabled' };
  const attempts = currentAttempts(await readAttempts(), now());
  if (attempts.lockedUntil !== null) return { status: 'locked', lockedUntil: attempts.lockedUntil };
  if (!(await readProtectedSession())) return { status: 'no-session' };
  return { status: 'available', attemptsLeft: PIN_MAX_ATTEMPTS - attempts.failures };
}

/**
 * CA2/CA3: verifica el PIN en el dispositivo. Cada fallo se guarda antes de
 * responder (cerrar la app no reinicia el contador); el 5.º bloquea 5 minutos y,
 * mientras dure, se rechaza aunque el PIN sea correcto. Un acierto reinicia los
 * intentos y devuelve la sesión guardada.
 */
export async function verifyPin(pin: string, { now = Date.now }: PinClock = {}): Promise<PinVerifyResult> {
  const record = await readRecord();
  if (!record) return { status: 'disabled' };
  const time = now();
  const attempts = currentAttempts(await readAttempts(), time);
  if (attempts.lockedUntil !== null) return { status: 'locked', lockedUntil: attempts.lockedUntil };
  if (!isValidPin(pin)) return { status: 'invalid' };

  const hash = await hashForRecord(pin, record);
  if (!equalBytes(hash, hexToBytes(record.hash))) {
    const failures = attempts.failures + 1;
    if (failures >= PIN_MAX_ATTEMPTS) {
      const lockedUntil = time + PIN_LOCK_MS;
      await writeAttempts({ failures, lockedUntil });
      return { status: 'locked', lockedUntil };
    }
    await writeAttempts({ failures, lockedUntil: null });
    return { status: 'incorrect', attemptsLeft: PIN_MAX_ATTEMPTS - failures };
  }

  await deleteSecure(PIN_ATTEMPTS_KEY);
  if (record.algorithm !== PIN_ALGORITHM) {
    // Migración: el PIN es correcto, se guarda de nuevo con sha256. Si falla, el
    // registro viejo sigue sirviendo y se reintenta la próxima vez.
    try {
      await writeSecure(PIN_RECORD_KEY, JSON.stringify(await createRecord(pin, record.userId)));
    } catch {
      // Se reintenta en el próximo acierto.
    }
  }
  const session = await readProtectedSession();
  return session ? { status: 'ok', session } : { status: 'no-session' };
}

/** Desactiva el PIN: borra hash e intentos y la sesión vuelve a AsyncStorage, como antes. */
export async function disablePin(): Promise<void> {
  await deleteSecure(PIN_RECORD_KEY);
  await deleteSecure(PIN_ATTEMPTS_KEY);
  await unprotectSession();
}

/** Logout (D1): borra el PIN, los intentos y la sesión guardada en SecureStore. */
export const clearAll = (): Promise<void> => forgetProtectedSession();
