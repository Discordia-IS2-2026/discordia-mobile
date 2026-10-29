import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';

/**
 * Client ID OAuth "Web" (el mismo que VITE_GOOGLE_CLIENT_ID y GOOGLE_CLIENT_IDS del
 * backend): Google emite el ID token con ese `aud`. Además, en la consola de Google
 * tiene que existir un client ID "Android" con el paquete com.discordia.mobile y el
 * SHA-1 del keystore con el que se firma el APK; si no, falla con DEVELOPER_ERROR.
 */
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

export type GoogleSignInResult =
  | { type: 'success'; idToken: string }
  | { type: 'cancelled' }
  /** CA3: Google no responde (sin red, sin Play Services o mal configurado). */
  | { type: 'unavailable' };

let configured = false;

export function isGoogleSignInEnabled(): boolean {
  return Boolean(webClientId);
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!webClientId) return { type: 'unavailable' };

  if (!configured) {
    GoogleSignin.configure({ webClientId });
    configured = true;
  }

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Sin esto, después de cerrar sesión en Discordia Google vuelve a entrar con la
    // misma cuenta sin mostrar el selector.
    await GoogleSignin.signOut().catch(() => undefined);

    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return { type: 'cancelled' };
    if (!response.data.idToken) return { type: 'unavailable' };

    return { type: 'success', idToken: response.data.idToken };
  } catch (error) {
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS) {
        return { type: 'cancelled' };
      }
      // Sin datos sensibles: solo el código, para diagnosticar el APK con adb logcat.
      console.error('[google-sign-in]', { code: error.code });
    } else {
      console.error('[google-sign-in]', error instanceof Error ? error.message : 'Error desconocido');
    }
    return { type: 'unavailable' };
  }
}
