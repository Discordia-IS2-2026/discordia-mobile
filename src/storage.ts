import AsyncStorage from '@react-native-async-storage/async-storage';

import { AUTH_SESSION_KEY } from '@discordia/core';
import type { StorageAdapter } from '@discordia/core';

let cache = new Map<string, string>();

/**
 * AsyncStorage es async; el core lee la sesión de forma síncrona. Por eso
 * pre-cargamos las keys en un cache antes de configurar el core y escribimos
 * en memoria + fire-and-forget al disco.
 */
export async function createMobileStorage(): Promise<StorageAdapter> {
  const entries = await AsyncStorage.multiGet([AUTH_SESSION_KEY]);
  cache = new Map(
    entries.filter((entry): entry is [string, string] => entry[1] !== null),
  );

  return {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => {
      cache.set(key, value);
      AsyncStorage.setItem(key, value).catch(() => {
        // La sesión sigue en memoria aunque falle la persistencia.
      });
    },
    removeItem: (key) => {
      cache.delete(key);
      AsyncStorage.removeItem(key).catch(() => {});
    },
  };
}