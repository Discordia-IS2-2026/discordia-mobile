// Stub para los tests de jsdom: expo-secure-store es un módulo nativo (Keystore /
// Keychain). Un Map en memoria con la misma API async y sync; los tests lo vacían
// con __resetSecureStore() y lo inspeccionan con __secureStoreEntries().

const store = new Map();
// Para los tests de fallos: la próxima escritura falla, o todo queda retenido.
let failNextWrite = false;
let hold = null;
const waitHold = async () => {
  if (hold) await hold.promise;
};

export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

export const isAvailableAsync = async () => true;
export const getItemAsync = async (key) => {
  await waitHold();
  return store.has(key) ? store.get(key) : null;
};
export const setItemAsync = async (key, value) => {
  await waitHold();
  if (failNextWrite) {
    failNextWrite = false;
    throw new Error('Keystore no disponible');
  }
  store.set(key, String(value));
};
export const deleteItemAsync = async (key) => {
  await waitHold();
  store.delete(key);
};
export const getItem = (key) => (store.has(key) ? store.get(key) : null);
export const setItem = (key, value) => {
  store.set(key, String(value));
};
export const canUseBiometricAuthentication = () => false;

export const __resetSecureStore = () => {
  store.clear();
  failNextWrite = false;
  hold?.release();
  hold = null;
};
export const __failNextSecureWrite = () => {
  failNextWrite = true;
};
/** Retiene todas las operaciones hasta llamar al release devuelto (simula un Keystore colgado). */
export const __holdSecureStore = () => {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  hold = { promise, release };
  return () => {
    hold = null;
    release();
  };
};
export const __secureStoreEntries = () => new Map(store);
