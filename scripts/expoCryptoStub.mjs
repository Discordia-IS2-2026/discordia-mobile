// Stub para los tests de jsdom: expo-crypto es un módulo nativo. Bytes aleatorios
// reales y SHA-256 con la Web Crypto de Node; nada más de lo que usa src/pin/pinStore.ts.

export const getRandomBytes = (count) =>
  globalThis.crypto.getRandomValues(new Uint8Array(count));
export const getRandomBytesAsync = async (count) => getRandomBytes(count);
export const getRandomValues = (typedArray) =>
  globalThis.crypto.getRandomValues(typedArray);
export const randomUUID = () => globalThis.crypto.randomUUID();

export const CryptoDigestAlgorithm = Object.freeze({
  SHA1: "SHA-1",
  SHA256: "SHA-256",
  SHA384: "SHA-384",
  SHA512: "SHA-512",
});
export const digest = (algorithm, data) =>
  globalThis.crypto.subtle.digest(algorithm, data);
