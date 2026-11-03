// Stub para los tests de jsdom: expo-secure-store es un módulo nativo (Keystore /
// Keychain). Un Map en memoria con la misma API async y sync; los tests lo vacían
// con __resetSecureStore() y lo inspeccionan con __secureStoreEntries().

const store = new Map();

export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

export const isAvailableAsync = async () => true;
export const getItemAsync = async (key) => (store.has(key) ? store.get(key) : null);
export const setItemAsync = async (key, value) => {
  store.set(key, String(value));
};
export const deleteItemAsync = async (key) => {
  store.delete(key);
};
export const getItem = (key) => (store.has(key) ? store.get(key) : null);
export const setItem = (key, value) => {
  store.set(key, String(value));
};
export const canUseBiometricAuthentication = () => false;

export const __resetSecureStore = () => store.clear();
export const __secureStoreEntries = () => new Map(store);
