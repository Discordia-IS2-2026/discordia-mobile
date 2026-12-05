import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { formatCustomEmojiToken, splitCustomEmojiText } from '@discordia/core';

/**
 * Emojis usados recientemente, en reacciones y en el texto de los mensajes
 * enviados. Se guardan en AsyncStorage y se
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

/** Registra emojis como recientes: quedan al principio, en el orden dado. */
const rememberEmojis = (emojis: readonly string[]): void => {
  const used = [...new Set(emojis.map((emoji) => emoji.trim()).filter(Boolean))];
  if (used.length === 0) return;

  const next = [...used, ...cached.filter((value) => !used.includes(value))].slice(0, MAX_RECENT);
  cached = next;
  dirty = true;
  notify();
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
    // La lista sigue en memoria aunque falle la persistencia.
  });
};

/** Registra un emoji como reciente (lo mueve al principio de la lista). */
export const rememberReaction = (emoji: string): void => rememberEmojis([emoji]);

// Una secuencia de emoji: banderas (dos indicadores regionales), teclas (1️⃣) o
// pictogramas con selector, tono de piel, etiquetas (🏴 de subdivisiones) y
// uniones ZWJ (👨‍👩‍👧). Sin Intl.Segmenter, que Hermes puede no tener.
const EMOJI_SEQUENCE =
  /\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?[\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?[\u{E0020}-\u{E007F}]*)*/gu;
// Se dibuja como emoji (no como «©» o «™» de texto): presentación emoji, selector
// U+FE0F, tecla o bandera.
const DRAWN_AS_EMOJI = /\p{Emoji_Presentation}|\uFE0F|\u20E3|\p{Regional_Indicator}/u;

/** Emojis (Unicode y personalizados) del texto, en orden de aparición. */
export const extractEmojis = (text: string): string[] => {
  const found: string[] = [];
  for (const segment of splitCustomEmojiText(text)) {
    if (segment.type === 'emoji') {
      found.push(formatCustomEmojiToken(segment));
      continue;
    }
    for (const [sequence] of segment.value.matchAll(EMOJI_SEQUENCE)) {
      if (DRAWN_AS_EMOJI.test(sequence)) found.push(sequence);
    }
  }
  return found;
};

/** Registra como recientes los emojis escritos en un mensaje enviado. */
export const rememberEmojisInText = (text: string): void => rememberEmojis(extractEmojis(text));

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
