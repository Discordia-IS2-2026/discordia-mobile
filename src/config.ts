import type { DiscordiaConfig } from '@discordia/core';

/**
 * URLs de los servicios. En desarrollo físico (Expo Go en el celular) `localhost`
 * apunta al dispositivo, no a la máquina: definí EXPO_PUBLIC_API_URL etc. con la IP
 * de tu máquina en la red local. En el emulador Android `localhost` funciona.
 */
const settings = {
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000',
  messagingUrl: process.env.EXPO_PUBLIC_MESSAGING_URL ?? 'http://localhost:4030',
  notificationsUrl: process.env.EXPO_PUBLIC_NOTIFICATIONS_URL ?? 'http://localhost:4040',
};

export function buildConfig(): Omit<DiscordiaConfig, 'storage'> {
  return {
    apiUrl: settings.apiUrl,
    messagingUrl: settings.messagingUrl,
    // React Native no tiene XHR de browser: forzamos WebSocket para el socket.
    socketOptions: { transports: ['websocket'] },
    // Socket directo al servicio de messaging (sin pasar por el gateway).
    messagingSocketUrl: settings.messagingUrl,
    // Socket directo al servicio de notificaciones (path /notifications/socket.io).
    notificationsSocketUrl: settings.notificationsUrl,
    // Presencia de voz (Socket.IO, path /voice-socket): va por el GATEWAY, que autentica el
    // upgrade y lo rutea a discordia-voice. (En la web el proxy de Vite hace lo mismo.)
    voiceSocketUrl: settings.apiUrl,
    rabbitmqWsUrl: process.env.EXPO_PUBLIC_RABBITMQ_WS_URL ?? 'ws://localhost:15674/ws',
    rabbitmqOptions: { forceBinaryWSFrames: true, appendMissingNULLonIncoming: true },
  };
}
