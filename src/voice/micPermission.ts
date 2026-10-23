import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Permiso de microfono. En Android hay que pedirlo en tiempo de ejecucion ANTES de abrir el
 * microfono; en iOS lo pide el sistema solo la primera vez que se captura audio (el texto
 * del cartel sale de NSMicrophoneUsageDescription, ver app.json).
 *
 * Devuelve false si el usuario lo niega: la llamada sigue, pero como OYENTE (igual que en la web).
 */
export async function ensureMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Micrófono',
      message: 'Discordia necesita el micrófono para que los demás te escuchen en los canales de voz.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Ahora no',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}
