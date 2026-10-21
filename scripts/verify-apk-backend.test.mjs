import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyBackendBundle } from './verify-apk-backend.mjs';

const production = {
  EXPO_PUBLIC_API_URL: 'https://discordia-api.duckdns.org',
  EXPO_PUBLIC_MESSAGING_URL: 'https://discordia-api.duckdns.org',
  EXPO_PUBLIC_NOTIFICATIONS_URL: 'https://discordia-notif.duckdns.org',
  EXPO_PUBLIC_RABBITMQ_WS_URL: 'wss://discordia-api.duckdns.org/ws',
};

test('acepta el bundle de producción aunque Hermes comparta strings repetidos', () => {
  const bundle = Buffer.from([...new Set(Object.values(production))].join('\0'));
  assert.doesNotThrow(() => verifyBackendBundle(bundle, production));
});

test('rechaza un bundle local reutilizado al compilar para producción', () => {
  const bundle = Buffer.from('http://172.31.87.86:3000\0http://172.31.87.86:4030');
  assert.throws(() => verifyBackendBundle(bundle, production), /EXPO_PUBLIC_API_URL/);
});

test('rechaza un APK con API correcta pero sockets de otro entorno', () => {
  const bundle = Buffer.from(
    [
      production.EXPO_PUBLIC_API_URL,
      production.EXPO_PUBLIC_NOTIFICATIONS_URL,
      'ws://localhost:15674/ws',
    ].join('\0'),
  );
  assert.throws(() => verifyBackendBundle(bundle, production), /EXPO_PUBLIC_RABBITMQ_WS_URL/);
});

test('rechaza verificaciones incompletas sin una URL esperada', () => {
  assert.throws(
    () => verifyBackendBundle(Buffer.alloc(0), {}),
    /Falta configurar EXPO_PUBLIC_API_URL/,
  );
});
