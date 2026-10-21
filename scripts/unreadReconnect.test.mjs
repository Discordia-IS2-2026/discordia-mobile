import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createForegroundReconnector } from '../src/unread/foregroundReconnect.ts';

/** Socket.IO falso: registra disconnect/connect y si está activo. */
function fakeSocket(token) {
  const calls = [];
  return {
    token,
    calls,
    active: true,
    disconnect() {
      calls.push('disconnect');
      this.active = false;
      return this;
    },
    connect() {
      calls.push('connect');
      this.active = true;
      return this;
    },
    on() {
      return this;
    },
    off() {
      return this;
    },
  };
}

function setup() {
  const created = [];
  const reconnector = createForegroundReconnector((token) => {
    const socket = fakeSocket(token);
    created.push(socket);
    return socket;
  });
  return { created, reconnector };
}

test('creates sockets with the core factory and the given token', () => {
  const { created, reconnector } = setup();

  const socket = reconnector.createSocket('token-1');

  assert.equal(socket, created[0]);
  assert.equal(created[0].token, 'token-1');
});

test('on foreground it closes and reopens the current socket (core refetches on connect)', () => {
  const { created, reconnector } = setup();
  reconnector.createSocket('token-1');

  assert.equal(reconnector.reconnect(), true);
  assert.deepEqual(created[0].calls, ['disconnect', 'connect']);
  assert.equal(created[0].active, true);
});

test('only the latest socket is reconnected after core recreates it', () => {
  const { created, reconnector } = setup();
  reconnector.createSocket('token-1');
  created[0].disconnect(); // core cierra el viejo al cambiar el token
  reconnector.createSocket('token-2');

  reconnector.reconnect();

  assert.deepEqual(created[0].calls, ['disconnect']);
  assert.deepEqual(created[1].calls, ['disconnect', 'connect']);
});

test('does not revive a socket that core closed (logout or unmount)', () => {
  const { created, reconnector } = setup();
  reconnector.createSocket('token-1');
  created[0].disconnect();

  assert.equal(reconnector.reconnect(), false);
  assert.deepEqual(created[0].calls, ['disconnect']);
});

test('does nothing before the first socket exists', () => {
  const { reconnector } = setup();
  assert.equal(reconnector.reconnect(), false);
});
