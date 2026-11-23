// Stub para los tests de jsdom: expo-audio es un módulo nativo. Cada reproductor
// creado queda en `players` para que los tests lo inspeccionen y le emitan estados.
export const players = [];

export function createAudioPlayer(source, options) {
  const listeners = new Set();
  const player = {
    source,
    options,
    currentTime: 0,
    playing: false,
    removed: false,
    play() {
      this.playing = true;
    },
    pause() {
      this.playing = false;
    },
    async seekTo(seconds) {
      this.currentTime = seconds;
    },
    remove() {
      this.removed = true;
    },
    addListener(event, listener) {
      if (event === 'playbackStatusUpdate') listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    emit(status) {
      for (const listener of [...listeners]) listener({ didJustFinish: false, currentTime: 0, ...status });
    },
  };
  players.push(player);
  return player;
}
