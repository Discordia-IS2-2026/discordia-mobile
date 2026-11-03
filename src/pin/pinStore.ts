import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { getRandomBytesAsync } from 'expo-crypto';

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
 * Iteraciones de PBKDF2-SHA256 para PIN nuevos. Se guardan junto al hash: cambiar
 * este número no invalida los PIN ya creados (cada uno se verifica con las suyas).
 *
 * 10 000 y no 100 000: @noble/hashes en Hermes (sin JIT) es de 10x a 50x más lento
 * que en Node, donde 10 000 tardan ~15 ms; en un Android de gama baja quedan entre
 * ~0,15 s y ~0,8 s. Con un PIN de 6 dígitos (10^6 combinaciones) más iteraciones no
 * cambian mucho un ataque offline: lo que protege es SecureStore (el hash no sale
 * del Keystore/Keychain) y el límite de 5 intentos.
 *
 * Objetivo: menos de 1 s (idealmente ~300 ms) en un Android de gama baja. Para medirlo en el celular, con un
 * build de desarrollo y la app abierta, correr una vez (por ejemplo desde un botón
 * temporal o el debugger de Hermes):
 *
 *   const t = Date.now();
 *   await hashPin('123456', new Uint8Array(16), PIN_ITERATIONS);
 *   console.log('PBKDF2', PIN_ITERATIONS, Date.now() - t, 'ms');
 *
 * y ajustar proporcionalmente (el tiempo es lineal en las iteraciones).
 */
export const PIN_ITERATIONS = 10_000;

/**
 * Cada cuánto `pbkdf2Async` le devuelve el hilo a React Native (ms de cálculo
 * seguido). En RN cada cesión es un setTimeout(0), que tarda más que en Node: 25 ms
 * deja responder a la UI sin que las cesiones dupliquen el tiempo total.
 */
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

/** PBKDF2-HMAC-SHA256 de 32 bytes. `pbkdf2Async` cede el hilo: no congela la UI. */
export const hashPin = (pin: string, salt: Uint8Array, iterations: number) =>
  pbkdf2Async(sha256, pinBytes(pin), salt, {
    c: iterations,
    dkLen: HASH_BYTES,
    asyncTick: HASH_ASYNC_TICK_MS,
  });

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
export async function enablePin(
  pin: string,
  session: AuthSession,
  { iterations = PIN_ITERATIONS }: { iterations?: number } = {},
): Promise<void> {
  if (!isValidPin(pin)) throw new InvalidPinError();
  const salt = await withTimeout(getRandomBytesAsync(SALT_BYTES));
  const hash = await hashPin(pin, salt, iterations);
  const record: PinRecord = {
    version: 1,
    userId: session.user.id,
    algorithm: 'pbkdf2-sha256',
    iterations,
    salt: bytesToHex(salt),
    hash: bytesToHex(hash),
    createdAt: new Date().toISOString(),
  };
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

  const hash = await hashPin(pin, hexToBytes(record.salt), record.iterations);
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
