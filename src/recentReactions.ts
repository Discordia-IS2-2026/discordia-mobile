import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

/**
 * Emojis usados recientemente para reaccionar. Se guardan en AsyncStorage y se
 * comparten entre todas las filas de mensaje mediante un store en memoria con
 * suscriptores, para que la barra de sugerencias se actualice al instante.
 *
 * Es el equivalente mobile de `discordia-web/src/components/messaging/recentEmojis.ts`.
 */

const STORAGE_KEY = 'discordia:recent-reactions';
const MAX_RECENT = 27;

/** Sugerencias por defecto cuando el usuario todavía no reaccionó nunca. */
export const DEFAULT_SUGGESTIONS = ['👍', '❤️', '😂', '🎉', '😮', '😢'];

const EMPTY: string[] = [];

let cached: string[] = EMPTY;
let hydrated = false;
let dirty = false;
let hydration: Promise<void> | null = null;
const listeners = new Set<() => void>();

const parse = (raw: string | null): string[] => {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : EMPTY;
  } catch {
    return EMPTY;
  }
};

const notify = () => {
  for (const listener of listeners) listener();
};

/** Lee una sola vez de AsyncStorage y avisa a quienes estén suscriptos. */
const hydrate = (): Promise<void> => {
  if (hydrated) return Promise.resolve();
  if (hydration) return hydration;

  hydration = AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      // Si el usuario ya reaccionó mientras leíamos el disco, no pisamos su lista.
      if (!dirty) cached = parse(raw);
      hydrated = true;
      notify();
    })
    .catch(() => {
      // Si falla la lectura seguimos con la lista en memoria (vacía).
      hydrated = true;
    })
    .finally(() => {
      hydration = null;
    });

  return hydration;
};

/** Registra un emoji como reciente (lo mueve al principio de la lista). */
export const rememberReaction = (emoji: string): void => {
  const trimmed = emoji.trim();
  if (!trimmed) return;

  const next = [trimmed, ...cached.filter((value) => value !== trimmed)].slice(0, MAX_RECENT);
  cached = next;
  dirty = true;
  notify();
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
    // La lista sigue en memoria aunque falle la persistencia.
  });
};

export function useRecentReactions(): string[] {
  const [recent, setRecent] = useState<string[]>(cached);

  useEffect(() => {
    const listener = () => setRecent(cached);
    listeners.add(listener);
    void hydrate();
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return recent;
}

/** Devuelve las 3 sugerencias más probables para la barra rápida. */
export const quickSuggestions = (recent: string[]): string[] => {
  const source = recent.length > 0 ? recent : DEFAULT_SUGGESTIONS;
  return source.slice(0, 3);
};
