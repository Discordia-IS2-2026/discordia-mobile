import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseVolumes } from './voiceVolume';
import type { VolumeMap } from './voiceVolume';

// Volumenes por participante guardados en el dispositivo, por cuenta (dos cuentas en el mismo
// telefono no comparten preferencias). Misma clave que la web.
const storageKey = (ownerId: string) => `discordia:voice-volumes:${ownerId}`;

export async function loadVolumes(ownerId: string | null | undefined): Promise<VolumeMap> {
  if (!ownerId) return {};
  try {
    return parseVolumes(await AsyncStorage.getItem(storageKey(ownerId)));
  } catch {
    return {};
  }
}

export function saveVolumes(ownerId: string | null | undefined, volumes: Readonly<VolumeMap>): void {
  if (!ownerId) return;
  const key = storageKey(ownerId);
  const write =
    Object.keys(volumes).length === 0
      ? AsyncStorage.removeItem(key)
      : AsyncStorage.setItem(key, JSON.stringify(volumes));
  // Si no se pudo guardar, el volumen vale para esta sesion y listo.
  write.catch(() => undefined);
}
