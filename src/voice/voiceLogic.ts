import type { VoiceParticipant } from '@discordia/core';

// Logica pura de la UI de voz (sin React ni react-native) para poder testearla con node:test.

export interface ParticipantView {
  userId: string;
  name: string;
  avatarUrl: string | null;
  initial: string;
  /** Microfono silenciado, SOLO segun datos en vivo del SFU. */
  muted: boolean;
  /** Esta hablando ahora (aro verde). Nunca si esta silenciado. */
  speaking: boolean;
  /** Esta compartiendo pantalla ("EN VIVO"). */
  streaming: boolean;
  /** Lo silencie localmente: yo no lo oigo (los demas si). */
  locallyMuted: boolean;
}

/**
 * Estado visible de cada participante.
 *
 * El icono de "silenciado" sale SOLO de datos en vivo (liveMuted). El snapshot de presencia
 * trae `muted` tal como estaba al suscribirse y despues nadie lo actualiza: alguien que recien
 * entra todavia no tiene pista de microfono, asi que quedaria clavado en "silenciado". Para
 * quien no esta en la llamada no hay datos en vivo y no se muestra nada: un dato viejo es peor
 * que ninguno (mismo criterio que la web).
 *
 * "EN VIVO" (comparte pantalla) SI puede salir de la presencia: los deltas
 * voice:stream_started/stopped lo mantienen al dia. En el canal activo manda el dato del SFU.
 */
export function toParticipantViews(
  participants: readonly VoiceParticipant[],
  liveMuted?: Readonly<Record<string, boolean>>,
  speaking?: Readonly<Record<string, boolean>>,
  liveStreaming?: Readonly<Record<string, boolean>>,
  locallyMuted?: Readonly<Record<string, boolean>>,
): ParticipantView[] {
  return participants.map((participant) => {
    const muted = liveMuted?.[participant.userId] === true;
    return {
      userId: participant.userId,
      name: participant.name,
      avatarUrl: participant.avatarUrl,
      initial: participant.name.trim().charAt(0).toUpperCase() || '?',
      muted,
      speaking: !muted && speaking?.[participant.userId] === true,
      streaming: liveStreaming
        ? liveStreaming[participant.userId] === true
        : participant.streaming === true,
      locallyMuted: locallyMuted?.[participant.userId] === true,
    };
  });
}

/** Cantidad de conectados a un canal ("🔊 General · 3"). Sin gente, el nombre queda igual. */
export function withParticipantCount(name: string, count: number): string {
  return count > 0 ? `${name} · ${count}` : name;
}

interface DecoratableRow {
  id: string;
  name: string;
  kind: 'category' | 'channel';
  channel?: { id: string; type: string };
}

/**
 * Agrega la cantidad de conectados al nombre de los canales de voz de la lista. Devuelve filas
 * nuevas (no muta); las filas que no son de voz o no tienen gente quedan intactas.
 */
export function decorateVoiceRows<T extends DecoratableRow>(
  rows: readonly T[],
  presence: Readonly<Record<string, readonly unknown[]>>,
): T[] {
  return rows.map((row) => {
    if (row.kind !== 'channel' || row.channel?.type !== 'VOICE') return row;
    const count = presence[row.channel.id]?.length ?? 0;
    return count > 0 ? { ...row, name: withParticipantCount(row.name, count) } : row;
  });
}
