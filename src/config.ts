import type { DiscordiaConfig } from '@discordia/core';

/**
 * URLs de los servicios. En desarrollo físico (Expo Go en el celular) `localhost`
 * apunta al dispositivo, no a la máquina: definí EXPO_PUBLIC_API_URL etc. con la IP
 * de tu máquina en la red local. En el emulador Android `localhost` funciona.
 */
const settings = {
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  messagingUrl: process.env.EXPO_PUBLIC_MESSAGING_URL ?? 'http://localhost:4030',
  serversUrl: process.env.EXPO_PUBLIC_SERVERS_URL ?? 'http://localhost:4020',
};

export function buildConfig(): Omit<DiscordiaConfig, 'storage'> {
  return {
    apiUrl: settings.apiUrl,
    messagingUrl: settings.messagingUrl,
    // El gateway expone /auth, /users y /media. /servers e /invites viven en el
    // servicio de servers (en la web el proxy de Vite los reenviaba: replicamos
    // ese routing acá para que mobile se comporte igual).
    apiRoutes: [
      { prefix: '/servers', baseUrl: settings.serversUrl },
      { prefix: '/invites', baseUrl: settings.serversUrl },
    ],
    // React Native no tiene XHR de browser: forzamos WebSocket para el socket.
    socketOptions: { transports: ['websocket'] },
    // Socket directo al servicio de messaging (sin pasar por el gateway).
    messagingSocketUrl: settings.messagingUrl,
  };
}