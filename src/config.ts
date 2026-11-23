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
  // Socket de no leídos: por defecto pasa por el gateway (misma base que la API).
  notificationsUrl: process.env.EXPO_PUBLIC_NOTIFICATIONS_URL ?? apiUrl,
};

/**
 * Origen de la web, para armar links que se abren en el navegador (el link de
 * invitación de amistad: {webUrl}/friend-invite/{code}). En el deploy, la URL
 * pública de discordia-web.
 */
export const webUrl = process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:5173';

export function buildConfig(): Omit<DiscordiaConfig, 'storage'> {
  return {
    apiUrl: settings.apiUrl,
    messagingUrl: settings.messagingUrl,
    // React Native no tiene XHR de browser: forzamos WebSocket para el socket.
    socketOptions: { transports: ['websocket'] },
    // Socket directo al servicio de messaging (sin pasar por el gateway).
    messagingSocketUrl: settings.messagingUrl,
    // Socket de notificaciones (path /notifications/socket.io): gateway o servicio.
    notificationsSocketUrl: settings.notificationsUrl,
    // Presencia de voz (Socket.IO, path /voice-socket): va por el GATEWAY, que autentica el
    // upgrade y lo rutea a discordia-voice. (En la web el proxy de Vite hace lo mismo.)
    voiceSocketUrl: settings.apiUrl,
    // Presencia de usuario (CA1): también por el GATEWAY, que rutea /presence-socket.
    presenceSocketUrl: settings.apiUrl,
    rabbitmqWsUrl: process.env.EXPO_PUBLIC_RABBITMQ_WS_URL ?? 'ws://localhost:15674/ws',
    rabbitmqOptions: { forceBinaryWSFrames: true, appendMissingNULLonIncoming: true },
  };
}
