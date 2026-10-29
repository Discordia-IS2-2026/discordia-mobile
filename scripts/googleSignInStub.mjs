// Stub para los tests de jsdom: @react-native-google-signin/google-signin es un módulo
// nativo y no se puede cargar en vitest. Solo lo que usa src/auth/googleSignIn.ts,
// sin comportamiento real: los tests que necesiten Google mockean el resultado.

// En el paquete real salen de constantes nativas; acá alcanza con los nombres.
export const statusCodes = Object.freeze({
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
  NULL_PRESENTER: 'NULL_PRESENTER',
});

export const GoogleSignin = {
  configure: () => undefined,
  hasPlayServices: async () => true,
  signIn: async () => ({ type: 'cancelled', data: null }),
  signOut: async () => null,
};

// Iguales a las del paquete (son funciones puras).
export const isErrorWithCode = (error) =>
  (error instanceof Error || (typeof error === 'object' && error != null)) && 'code' in error;

export function isSuccessResponse(response) {
  return response.type === 'success';
}
