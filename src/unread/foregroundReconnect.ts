import type { NotificationsSocket, NotificationsSocketFactory } from '@discordia/core';

export interface ForegroundReconnector {
  /** Para `UnreadProvider`: crea el socket con la fábrica de core y recuerda el último. */
  createSocket: NotificationsSocketFactory;
  /**
   * Fuerza una reconexión del socket vigente. Al reconectar, UnreadProvider
   * vuelve a pedir GET /read-states (lo hace en cada `connect`), así que no hace
   * falta pedirlo acá. Devuelve false si no había nada para reconectar.
   */
  reconnect: () => boolean;
}

/**
 * En segundo plano el sistema puede cortar el WebSocket sin que Socket.IO se
 * entere hasta que vence el heartbeat (hasta ~45 s después de volver). Al volver
 * a primer plano se cierra y se abre el socket vigente: la conexión queda viva y
 * el `connect` dispara la recarga de no leídos en core.
 */
export function createForegroundReconnector(base: NotificationsSocketFactory): ForegroundReconnector {
  let current: NotificationsSocket | null = null;

  return {
    createSocket: (token) => {
      current = base(token);
      return current;
    },
    reconnect: () => {
      const socket = current;
      // Inactivo: core lo cerró (logout, desmontaje, token nuevo) o el servidor
      // rechazó el handshake y core ya programó recrearlo. No hay que revivirlo.
      if (!socket || !socket.active) return false;
      socket.disconnect();
      socket.connect();
      return true;
    },
  };
}
