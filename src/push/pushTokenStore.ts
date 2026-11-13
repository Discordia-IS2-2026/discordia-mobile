import AsyncStorage from '@react-native-async-storage/async-storage';

/** Token de Expo Push registrado en el back por este dispositivo (para darlo de baja al salir). */
export const PUSH_TOKEN_KEY = 'discordia.push.token';

// AsyncStorage puede fallar (almacenamiento lleno, módulo nativo ausente): nunca rompe.
export const readPushToken = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
};

export const writePushToken = async (token: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
  } catch {
    // Sin el token guardado solo se pierde la baja al cerrar sesión.
  }
};

export const clearPushToken = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
  } catch {
    // Nada que hacer: el back lo limpia cuando Expo lo dé por no registrado.
  }
};
