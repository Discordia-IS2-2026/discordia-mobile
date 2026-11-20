// Logica pura del volumen por participante (sin React ni react-native): testeable con node:test.
//
// - Es un numero de 0 a 1 que se le pasa a participant.setVolume() de LiveKit: cambia cuanto
//   oigo a esa persona en ESTE dispositivo. No toca lo que transmite ni lo que oyen los demas.
// - Sirve igual para el bot de musica: en LiveKit es un participante mas.
// - A diferencia de "silenciar localmente", se recuerda entre sesiones (voiceVolumeStorage).
// - Silenciado y volumen son independientes: silenciado gana (0) y al reactivar vuelve el volumen.
// - El maximo es 100%, igual que en la web (alli HTMLMediaElement.volume no pasa de 1).

export const DEFAULT_VOLUME = 1;
/** Cuanto mueven los botones -/+ y los gestos de accesibilidad. */
export const VOLUME_STEP = 0.1;

export type VolumeMap = Record<string, number>;

/** Lleva cualquier valor a [0, 1] con dos decimales; lo invalido vuelve al volumen por defecto. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/** Volumen elegido para alguien (100% si no se eligio nada). */
export function volumeOf(volumes: Readonly<VolumeMap>, identity: string): number {
  return volumes[identity] ?? DEFAULT_VOLUME;
}

/** Lo que hay que pasarle a setVolume: silenciado localmente es 0, si no su volumen. */
export function effectiveVolume(
  volumes: Readonly<VolumeMap>,
  locallyMuted: Readonly<Record<string, boolean>>,
  identity: string,
): number {
  return locallyMuted[identity] ? 0 : volumeOf(volumes, identity);
}

/** Mapa nuevo con el volumen cambiado. El 100% no se guarda (es el valor por defecto). */
export function withVolume(
  volumes: Readonly<VolumeMap>,
  identity: string,
  value: number,
): VolumeMap {
  const next = { ...volumes };
  const volume = clampVolume(value);
  if (volume === DEFAULT_VOLUME) delete next[identity];
  else next[identity] = volume;
  return next;
}

/** Porcentaje entero para mostrar ("40%"). */
export function volumePercent(volume: number): number {
  return Math.round(volume * 100);
}

/** Lee el JSON guardado; si esta roto o trae basura, vacio. */
export function parseVolumes(raw: string | null | undefined): VolumeMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const volumes: VolumeMap = {};
    for (const [identity, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) volumes[identity] = clampVolume(value);
    }
    return volumes;
  } catch {
    return {};
  }
}
