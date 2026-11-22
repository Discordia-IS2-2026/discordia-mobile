import { createAudioPlayer } from 'expo-audio';
import type { AudioPlayer, AudioStatus } from 'expo-audio';

import { CALL_RING_SECONDS } from '@discordia/core';
import type { SoundKind, SoundOption } from '@discordia/core';

import { CALL_RINGTONE_ASSETS, MESSAGE_SOUND_ASSETS } from './soundAssets';

const assetFor = (kind: SoundKind, sound: SoundOption): number | undefined =>
  (kind === 'call' ? CALL_RINGTONE_ASSETS : MESSAGE_SOUND_ASSETS)[sound.id];

/** Reproductor del archivo, o null si no está empaquetado o el módulo nativo falla. */
const createPlayer = (kind: SoundKind, sound: SoundOption): AudioPlayer | null => {
  const asset = assetFor(kind, sound);
  if (asset === undefined) return null;
  try {
    return createAudioPlayer(asset, { updateInterval: 250 });
  } catch {
    return null;
  }
};

const release = (player: AudioPlayer) => {
  try {
    player.pause();
    player.remove();
  } catch {
    // Ya liberado.
  }
};

/**
 * Reproduce desde `startSeconds` y llama a `onWindowEnd` al llegar a
 * `startSeconds + windowSeconds` o al final del archivo.
 */
const playWindow = (
  player: AudioPlayer,
  startSeconds: number,
  windowSeconds: number | null,
  onWindowEnd: () => void,
) => {
  const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
    const pastWindow = windowSeconds !== null && status.currentTime >= startSeconds + windowSeconds;
    if (status.didJustFinish || pastWindow) onWindowEnd();
  });
  const start = async () => {
    if (startSeconds > 0) await player.seekTo(startSeconds);
    player.play();
  };
  void start().catch(onWindowEnd);
  return () => subscription.remove();
};

/**
 * Tono de llamada: la canción desde `startSeconds`, y al llegar a CALL_RING_SECONDS
 * (o al final) vuelve a ese segundo. Devuelve la función que lo corta.
 */
export function playRingtone(sound: SoundOption, startSeconds: number): () => void {
  const player = createPlayer('call', sound);
  if (!player) return () => undefined;
  let stopped = false;
  const unsubscribe = playWindow(player, startSeconds, CALL_RING_SECONDS, () => {
    if (stopped) return;
    void player
      .seekTo(startSeconds)
      .then(() => player.play())
      .catch(() => undefined);
  });
  return () => {
    stopped = true;
    unsubscribe();
    release(player);
  };
}

let lastMessageSoundAt = 0;
/** Entre dos sonidos de mensaje: una ráfaga de mensajes suena una sola vez. */
export const MESSAGE_SOUND_COOLDOWN_MS = 1500;

/** Sonido de mensaje, una vez; el reproductor se libera al terminar. */
export function playMessageSound(sound: SoundOption, now: number = Date.now()): void {
  if (now - lastMessageSoundAt < MESSAGE_SOUND_COOLDOWN_MS) return;
  const player = createPlayer('message', sound);
  if (!player) return;
  lastMessageSoundAt = now;
  let unsubscribe = () => {};
  const done = () => {
    unsubscribe();
    release(player);
  };
  unsubscribe = playWindow(player, 0, null, done);
}

/** Solo para tests: el próximo sonido de mensaje no espera el intervalo. */
export const resetMessageSoundCooldown = () => {
  lastMessageSoundAt = 0;
};

let currentPreview: (() => void) | null = null;

/**
 * Vista previa en los ajustes: una sola a la vez. El tono de llamada suena
 * CALL_RING_SECONDS desde `startSeconds`. `onEnd` avisa cuando termina o se corta.
 */
export function previewSound(
  kind: SoundKind,
  sound: SoundOption,
  { startSeconds = 0, onEnd }: { startSeconds?: number; onEnd?: () => void } = {},
): () => void {
  currentPreview?.();
  const player = createPlayer(kind, sound);
  if (!player) {
    onEnd?.();
    return () => undefined;
  }
  let active = true;
  let unsubscribe = () => {};
  const stop = () => {
    if (!active) return;
    active = false;
    unsubscribe();
    release(player);
    if (currentPreview === stop) currentPreview = null;
    onEnd?.();
  };
  unsubscribe = playWindow(player, startSeconds, kind === 'call' ? CALL_RING_SECONDS : null, stop);
  currentPreview = stop;
  return stop;
}
