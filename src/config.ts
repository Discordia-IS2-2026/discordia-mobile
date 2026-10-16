import type { DiscordiaConfig } from '@discordia/core';

/**
 * URLs de los servicios, horneadas al bundlear (variables EXPO_PUBLIC_*, ver
 * .env.example). La app corre como development build: en el dispositivo
 * `localhost` es el propio dispositivo, no tu máquina. En el emulador Android usá
 * `10.0.2.2` (o `adb reverse` del puerto y `localhost`); en un celular físico, la
 * IP de tu máquina en la red local.
 */
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

const settings = {
  apiUrl,
  messagingUrl: process.env.EXPO_PUBLIC_MESSAGING_URL ?? 'http://localhost:4030',
  // El socket de notificaciones (no leídos) pasa por el gateway, que lo rutea por
  // /notifications/socket.io: por defecto, la misma base que la API.
  notificationsSocketUrl: process.env.EXPO_PUBLIC_NOTIFICATIONS_SOCKET_URL ?? apiUrl,
};

export function buildConfig(): Omit<DiscordiaConfig, 'storage'> {
  return {
    apiUrl: settings.apiUrl,
    messagingUrl: settings.messagingUrl,
    // React Native no tiene XHR de browser: forzamos WebSocket para el socket.
    socketOptions: { transports: ['websocket'] },
    // Socket directo al servicio de messaging (sin pasar por el gateway).
    messagingSocketUrl: settings.messagingUrl,
    notificationsSocketUrl: settings.notificationsSocketUrl,
    rabbitmqWsUrl: process.env.EXPO_PUBLIC_RABBITMQ_WS_URL ?? 'ws://localhost:15674/ws',
    rabbitmqOptions: { forceBinaryWSFrames: true, appendMissingNULLonIncoming: true },
  };
}
