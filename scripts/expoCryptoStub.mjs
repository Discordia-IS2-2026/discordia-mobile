// Stub para los tests de jsdom: expo-crypto es un módulo nativo. Bytes aleatorios
// reales con la Web Crypto de Node; nada más de lo que usa src/pin/pinStore.ts.

export const getRandomBytes = (count) => globalThis.crypto.getRandomValues(new Uint8Array(count));
export const getRandomBytesAsync = async (count) => getRandomBytes(count);
export const getRandomValues = (typedArray) => globalThis.crypto.getRandomValues(typedArray);
