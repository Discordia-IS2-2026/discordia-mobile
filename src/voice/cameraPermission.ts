import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Permiso de camara. En Android hay que pedirlo en tiempo de ejecucion ANTES de encenderla; en
 * iOS lo pide el sistema solo la primera vez (el texto del cartel sale de app.json, plugin
 * @config-plugins/react-native-webrtc).
 *
 * Devuelve false si el usuario lo niega: la llamada sigue, pero sin mi video.
 */
export async function ensureCameraPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Cámara',
      message: 'Discordia necesita la cámara para que los demás te vean en los canales de voz.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Ahora no',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}
