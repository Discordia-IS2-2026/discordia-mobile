import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Platform } from './nativeTestHost';
import type { Route } from '../src/navigation';
import { pushDestination } from '../src/push/pushDestination';
import { PUSH_TOKEN_KEY } from '../src/push/pushTokenStore';
import { registerForPush } from '../src/push/registerForPush';
import { unregisterForPush } from '../src/push/unregisterForPush';
import { usePushNavigation } from '../src/push/usePushNavigation';

vi.mock('react-native', () => import('./nativeTestHost'));

type Listener = (payload: unknown) => void;

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  register: vi.fn(async (_token: string, _platform: string) => undefined),
  unregister: vi.fn(async (_token: string, _signal?: AbortSignal) => undefined),
  device: { isDevice: true },
  constants: { expoConfig: { extra: { eas: { projectId: 'project-id' } } } as unknown, easConfig: null },
  notifications: {
    permission: 'undetermined' as 'granted' | 'denied' | 'undetermined',
    requested: 'granted' as 'granted' | 'denied' | 'undetermined',
    token: 'ExponentPushToken[first]',
    lastResponse: null as unknown,
    tokenListeners: new Set<Listener>(),
    responseListeners: new Set<Listener>(),
  },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => mocks.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void mocks.storage.set(key, value),
    removeItem: async (key: string) => void mocks.storage.delete(key),
  },
}));
vi.mock('../src/push/pushDevicesApi', () => ({
  pushDevicesApi: { register: mocks.register, unregister: mocks.unregister },
}));
vi.mock('expo-device', () => ({
  get isDevice() {
    return mocks.device.isDevice;
  },
}));
vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return mocks.constants.expoConfig;
    },
    get easConfig() {
      return mocks.constants.easConfig;
    },
  },
}));
vi.mock('expo-notifications', () => {
  const n = mocks.notifications;
  const subscribe = (set: Set<Listener>) => (listener: Listener) => {
    set.add(listener);
    return { remove: () => set.delete(listener) };
  };
  return {
    AndroidImportance: { HIGH: 6 },
    setNotificationChannelAsync: vi.fn(async () => null),
    getPermissionsAsync: vi.fn(async () => ({ status: n.permission })),
    requestPermissionsAsync: vi.fn(async () => ({ status: n.requested })),
    getExpoPushTokenAsync: vi.fn(async () => ({ type: 'expo', data: n.token })),
    addPushTokenListener: vi.fn(subscribe(n.tokenListeners)),
    addNotificationResponseReceivedListener: vi.fn(subscribe(n.responseListeners)),
    getLastNotificationResponseAsync: vi.fn(async () => n.lastResponse),
    clearLastNotificationResponseAsync: vi.fn(async () => {
      n.lastResponse = null;
    }),
  };
});

const Notifications = await import('expo-notifications');

const SERVER = '11111111-1111-4111-8111-111111111111';
const CHANNEL = '22222222-2222-4222-8222-222222222222';
const CONVERSATION = '33333333-3333-4333-8333-333333333333';

const response = (identifier: string, data: unknown) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { request: { identifier, content: { data } } },
});

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.storage.clear();
  mocks.device.isDevice = true;
  mocks.constants.expoConfig = { extra: { eas: { projectId: 'project-id' } } };
  Object.assign(mocks.notifications, {
    permission: 'undetermined',
    requested: 'granted',
    token: 'ExponentPushToken[first]',
    lastResponse: null,
  });
  mocks.notifications.tokenListeners.clear();
  mocks.notifications.responseListeners.clear();
  Platform.OS = 'android';
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('pushDestination (deep link)', () => {
  it('a mention opens its channel by ids; a DM opens the conversation', () => {
    expect(pushDestination({ type: 'mention', serverId: SERVER, channelId: CHANNEL, messageId: 'x' })).toEqual({
      name: 'channel-link',
      serverId: SERVER,
      channelId: CHANNEL,
    });
    // Con el messageId (timeuuid): si el canal es un hilo, se abre en ese mensaje.
    expect(
      pushDestination({ type: 'mention', serverId: SERVER, channelId: CHANNEL, messageId: CONVERSATION }),
    ).toEqual({ name: 'channel-link', serverId: SERVER, channelId: CHANNEL, messageId: CONVERSATION });
    expect(pushDestination({ type: 'dm', conversationId: CONVERSATION })).toEqual({
      name: 'direct-message',
      conversationId: CONVERSATION,
    });
  });

  it('an incoming call opens its direct conversation (the call itself is recovered by voice)', () => {
    expect(
      pushDestination({ type: 'call', callId: CHANNEL, conversationId: CONVERSATION, expiresAt: '2026-11-06T12:00:30.000Z' }),
    ).toEqual({ name: 'direct-message', conversationId: CONVERSATION });
    expect(pushDestination({ type: 'call', callId: CHANNEL })).toBeNull();
  });

  it('an ownership request opens the transfers of its server; a result opens the server', () => {
    const transferId = CONVERSATION;
    expect(
      pushDestination({ type: 'ownership_transfer', kind: 'request', serverId: SERVER, transferId }),
    ).toEqual({ name: 'transfers', serverId: SERVER });
    for (const kind of ['accepted', 'rejected']) {
      expect(
        pushDestination({ type: 'ownership_transfer', kind, serverId: SERVER, transferId }),
      ).toEqual({ name: 'server-link', serverId: SERVER });
    }
    // Un kind desconocido o un serverId inválido se ignoran, como cualquier otro tipo.
    expect(
      pushDestination({ type: 'ownership_transfer', kind: 'cancelled', serverId: SERVER, transferId }),
    ).toBeNull();
    expect(
      pushDestination({ type: 'ownership_transfer', kind: 'request', serverId: 'nope', transferId }),
    ).toBeNull();
  });

  it('ignores invalid data', () => {
    for (const data of [
      null,
      'mention',
      {},
      { type: 'mention', serverId: SERVER },
      { type: 'mention', serverId: 'nope', channelId: CHANNEL },
      { type: 'dm', conversationId: 42 },
      { type: 'other', conversationId: CONVERSATION },
    ]) {
      expect(pushDestination(data)).toBeNull();
    }
  });
});

describe('registerForPush', () => {
  it('creates the HIGH channel, asks for permission once undetermined, registers and stores the token', async () => {
    const stop = await registerForPush();

    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('default', expect.objectContaining({ importance: 6 }));
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'project-id' });
    expect(mocks.register).toHaveBeenCalledWith('ExponentPushToken[first]', 'android');
    expect(mocks.storage.get(PUSH_TOKEN_KEY)).toBe('ExponentPushToken[first]');
    expect(mocks.notifications.tokenListeners.size).toBe(1);

    stop();
    expect(mocks.notifications.tokenListeners.size).toBe(0);
  });

  it('does not ask again when already granted, and never insists when denied', async () => {
    mocks.notifications.permission = 'granted';
    await registerForPush();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.register).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    mocks.notifications.permission = 'denied';
    await registerForPush();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it('stops if the user rejects the permission prompt', async () => {
    mocks.notifications.requested = 'denied';
    await registerForPush();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it('does nothing on iOS, on an emulator, or without the EAS projectId', async () => {
    Platform.OS = 'ios';
    await registerForPush();
    Platform.OS = 'android';
    mocks.device.isDevice = false;
    await registerForPush();
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();

    mocks.device.isDevice = true;
    mocks.constants.expoConfig = { extra: {} };
    await registerForPush();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it('when the token rotates it registers the new one and drops the old one', async () => {
    mocks.notifications.permission = 'granted';
    await registerForPush();

    mocks.notifications.token = 'ExponentPushToken[second]';
    for (const listener of mocks.notifications.tokenListeners) listener({ type: 'android', data: 'fcm' });
    await flush();

    expect(mocks.register).toHaveBeenLastCalledWith('ExponentPushToken[second]', 'android');
    expect(mocks.unregister).toHaveBeenCalledWith('ExponentPushToken[first]');
    expect(mocks.storage.get(PUSH_TOKEN_KEY)).toBe('ExponentPushToken[second]');
  });

  it('never throws: a failing backend only reaches the log', async () => {
    mocks.notifications.permission = 'granted';
    mocks.register.mockRejectedValueOnce(new Error('offline'));
    await expect(registerForPush()).resolves.toBeTypeOf('function');
    expect(mocks.storage.has(PUSH_TOKEN_KEY)).toBe(false);
  });
});

describe('unregisterForPush', () => {
  it('deletes the stored token in the backend and always clears it', async () => {
    mocks.storage.set(PUSH_TOKEN_KEY, 'ExponentPushToken[first]');
    await unregisterForPush();
    expect(mocks.unregister).toHaveBeenCalledWith('ExponentPushToken[first]', expect.any(AbortSignal));
    expect(mocks.storage.has(PUSH_TOKEN_KEY)).toBe(false);

    mocks.storage.set(PUSH_TOKEN_KEY, 'ExponentPushToken[first]');
    mocks.unregister.mockRejectedValueOnce(new Error('offline'));
    await expect(unregisterForPush()).resolves.toBeUndefined();
    expect(mocks.storage.has(PUSH_TOKEN_KEY)).toBe(false);
  });

  it('gives up after 3 s (aborting the request) so the logout never hangs', async () => {
    vi.useFakeTimers();
    mocks.storage.set(PUSH_TOKEN_KEY, 'ExponentPushToken[first]');
    let signal: AbortSignal | undefined;
    mocks.unregister.mockImplementationOnce((_token, s) => {
      signal = s;
      return new Promise(() => undefined);
    });

    const done = unregisterForPush();
    await vi.advanceTimersByTimeAsync(2999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(signal?.aborted).toBe(true);
    expect(mocks.storage.has(PUSH_TOKEN_KEY)).toBe(false);
  });

  it('without a stored token does not call the backend', async () => {
    await unregisterForPush();
    expect(mocks.unregister).not.toHaveBeenCalled();
  });
});

describe('usePushNavigation', () => {
  function Probe({ userId, go }: { userId: string | null; go: (route: Route) => void }) {
    usePushNavigation(userId, go);
    return null;
  }

  it('cold start: opens the last tapped push once there is a session, and only once', async () => {
    mocks.notifications.lastResponse = response('n-1', { type: 'dm', conversationId: CONVERSATION });
    const go = vi.fn();

    const view = render(<Probe go={go} userId={null} />);
    await act(flush);
    // Sin sesión todavía: queda pendiente.
    expect(go).not.toHaveBeenCalled();
    expect(Notifications.clearLastNotificationResponseAsync).toHaveBeenCalled();

    view.rerender(<Probe go={go} userId="me" />);
    await act(flush);
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith({ name: 'direct-message', conversationId: CONVERSATION });

    // La misma respuesta otra vez (listener + cold start): no navega de nuevo.
    act(() => {
      for (const listener of mocks.notifications.responseListeners) {
        listener(response('n-1', { type: 'dm', conversationId: CONVERSATION }));
      }
    });
    await act(flush);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('warm: a tap while the app is open or in background navigates right away; invalid data is ignored', async () => {
    const go = vi.fn();
    render(<Probe go={go} userId="me" />);
    await act(flush);

    act(() => {
      for (const listener of mocks.notifications.responseListeners) {
        listener(response('n-2', { type: 'nope' }));
        listener(response('n-3', { type: 'mention', serverId: SERVER, channelId: CHANNEL }));
      }
    });
    await act(flush);

    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith({ name: 'channel-link', serverId: SERVER, channelId: CHANNEL });
  });

  it('stops listening on unmount', async () => {
    const view = render(<Probe go={vi.fn()} userId="me" />);
    await act(flush);
    expect(mocks.notifications.responseListeners.size).toBe(1);
    view.unmount();
    expect(mocks.notifications.responseListeners.size).toBe(0);
  });
});
