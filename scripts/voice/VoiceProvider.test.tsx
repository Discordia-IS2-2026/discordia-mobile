import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@discordia/core';
import type * as CoreNamespace from '@discordia/core';

import { VoiceProvider } from '../../src/voice/VoiceProvider';
import { useVoice } from '../../src/voice/useVoice';

// ---- livekit-client simulado: una Room con eventos, microfono y pantalla controlables ----
const lk = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;
  const instances: FakeRoom[] = [];
  // Comportamientos que cada test activa para simular fallos del SFU, del microfono o de la captura.
  const behavior = {
    connectFails: false,
    micFails: false,
    screenFails: null as unknown,
    cameraFails: null as unknown,
    connectGate: null as Promise<void> | null,
    micGate: null as Promise<void> | null,
    /** Lo que trae el token al conectar (false = aislado temporalmente). */
    canPublish: true,
  };
  const videoTrack = (id: string) => ({ id });
  type FakeVideoTrack = ReturnType<typeof videoTrack>;
  /**
   * Participante remoto. `screen`/`camera`: undefined = no publica; null = publica pero todavia
   * no me suscribi; una pista = la estoy recibiendo.
   */
  const remote = (identity: string, over: { isMicrophoneEnabled?: boolean } = {}) => {
    const participant = {
      identity,
      name: `Nombre ${identity}`,
      isMicrophoneEnabled: over.isMicrophoneEnabled ?? true,
      metadata: undefined as string | undefined,
      screen: undefined as FakeVideoTrack | null | undefined,
      camera: undefined as FakeVideoTrack | null | undefined,
      // Como LiveKit: una camara apagada queda publicada pero muteada.
      cameraMuted: false,
      // Volumen que yo le pongo a esta persona (solo en MI cliente).
      volume: 1,
      setVolume: vi.fn((value: number) => {
        participant.volume = value;
      }),
      getTrackPublication(source: string) {
        if (source === 'screen_share' && participant.screen !== undefined) {
          return { videoTrack: participant.screen ?? undefined };
        }
        if (source === 'camera' && participant.camera !== undefined) {
          return { videoTrack: participant.camera ?? undefined, isMuted: participant.cameraMuted };
        }
        return undefined;
      },
    };
    return participant;
  };

  class FakeRoom {
    handlers = new Map<string, Handler[]>();
    micEnabled = false;
    connect = vi.fn(async () => {
      if (behavior.connectGate) await behavior.connectGate;
      if (behavior.connectFails) throw new Error('sfu down');
    });
    disconnect = vi.fn(async () => undefined);
    remoteParticipants = new Map<string, ReturnType<typeof remote>>();
    screen: FakeVideoTrack | null = null;
    camera: FakeVideoTrack | null = null;
    cameraMuted = false;
    localParticipant = {
      identity: 'me',
      name: 'Yo',
      metadata: undefined as string | undefined,
      // Permisos del token (o los que voice cambie en vivo con updateParticipant).
      permissions: { canPublish: behavior.canPublish } as { canPublish?: boolean } | undefined,
      get isMicrophoneEnabled() {
        return fake.micEnabled;
      },
      get isScreenShareEnabled() {
        return fake.screen !== null;
      },
      get isCameraEnabled() {
        return fake.camera !== null && !fake.cameraMuted;
      },
      setCameraEnabled: vi.fn(async (enabled: boolean) => {
        if (behavior.cameraFails) throw behavior.cameraFails;
        if (enabled) fake.camera = videoTrack('mi-camara');
        fake.cameraMuted = !enabled;
      }),
      setMicrophoneEnabled: vi.fn(async (enabled: boolean) => {
        if (enabled && behavior.micGate) await behavior.micGate;
        if (behavior.micFails) throw new Error('NotAllowedError');
        fake.micEnabled = enabled;
      }),
      setScreenShareEnabled: vi.fn(async (enabled: boolean) => {
        if (behavior.screenFails) throw behavior.screenFails;
        fake.screen = enabled ? videoTrack('mi-pantalla') : null;
      }),
      getTrackPublication: (source: string) => {
        if (source === 'screen_share' && fake.screen) return { videoTrack: fake.screen };
        if (source === 'camera' && fake.camera)
          return { videoTrack: fake.camera, isMuted: fake.cameraMuted };
        return undefined;
      },
    };
    constructor() {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      fake = this;
      instances.push(this);
    }
    on(event: string, handler: Handler) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      (this.handlers.get(event) ?? []).forEach((handler) => handler(...args));
    }
  }
  let fake: FakeRoom;
  return { FakeRoom, instances, behavior, remote, videoTrack };
});

vi.mock('livekit-client', () => ({
  Room: lk.FakeRoom,
  RoomEvent: {
    TrackMuted: 'trackMuted',
    TrackUnmuted: 'trackUnmuted',
    TrackPublished: 'trackPublished',
    TrackUnpublished: 'trackUnpublished',
    TrackSubscribed: 'trackSubscribed',
    TrackUnsubscribed: 'trackUnsubscribed',
    LocalTrackPublished: 'localTrackPublished',
    LocalTrackUnpublished: 'localTrackUnpublished',
    ActiveSpeakersChanged: 'activeSpeakersChanged',
    ParticipantConnected: 'participantConnected',
    ParticipantDisconnected: 'participantDisconnected',
    Disconnected: 'disconnected',
    ParticipantPermissionsChanged: 'participantPermissionsChanged',
  },
  DisconnectReason: { CLIENT_INITIATED: 1, PARTICIPANT_REMOVED: 4 },
}));

// ---- modulos nativos: sesion de audio del sistema y permisos de Android ----------------
const native = vi.hoisted(() => ({
  platform: { OS: 'android' as 'android' | 'ios' },
  micGranted: true,
  cameraGranted: true,
  audioSession: {
    startAudioSession: vi.fn(async () => undefined),
    stopAudioSession: vi.fn(async () => undefined),
  },
  request: vi.fn(),
}));

vi.mock('@livekit/react-native', () => ({ AudioSession: native.audioSession }));
// Volumenes guardados (AsyncStorage es nativo): un Map en memoria que cada test puede leer.
const storage = vi.hoisted(() => ({ items: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.items.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.items.set(key, value),
    removeItem: async (key: string) => void storage.items.delete(key),
  },
}));
vi.mock('react-native', () => ({
  Platform: native.platform,
  PermissionsAndroid: {
    PERMISSIONS: {
      RECORD_AUDIO: 'android.permission.RECORD_AUDIO',
      CAMERA: 'android.permission.CAMERA',
    },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
    request: native.request,
  },
}));

const voiceApi = vi.hoisted(() => ({ join: vi.fn(), leave: vi.fn() }));
const callsApi = vi.hoisted(() => ({
  start: vi.fn(),
  accept: vi.fn(),
  reject: vi.fn(),
  end: vi.fn(),
  access: vi.fn(),
  current: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { id: 'me' } as { id: string } | null }));
// Señales de llamada simuladas: el test las dispara a mano (el socket real no se abre).
const signals = vi.hoisted(() => ({
  membership: {} as CoreNamespace.MembershipEventListeners,
  handlers: {} as {
    onIncoming?: (event: unknown) => void;
    onAccepted?: (event: unknown) => void;
    onEnded?: (event: unknown) => void;
    onConnected?: () => void;
  },
}));

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof CoreNamespace>();
  return {
    ...actual,
    voiceApi,
    callsApi,
    useAuth: () => ({ user: auth.user }),
    useMembershipEvents: (listeners: CoreNamespace.MembershipEventListeners) => {
      signals.membership = listeners;
    },
    useCallSignals: (handlers: typeof signals.handlers) => {
      signals.handlers = handlers;
    },
  };
});

const access = (room: string) => ({
  url: 'wss://sfu',
  token: `token-${room}`,
  room,
  identity: 'me',
  expiresInSeconds: 300,
  channel: { id: room, serverId: 's1' },
});
const callAccess = {
  url: 'wss://sfu',
  token: 'token-call',
  room: 'dm:call-1',
  identity: 'me',
  expiresInSeconds: 300,
};
const call = (status: 'ringing' | 'active' | 'ended') => ({
  id: 'call-1',
  conversationId: 'conv-1',
  callerId: 'me',
  calleeId: 'beto',
  status,
  createdAt: '2026-11-06T12:00:00Z',
  expiresAt: '2026-11-06T12:00:30Z',
  answeredAt: null,
  endedAt: null,
  endReason: null,
  endedBy: null,
  caller: { name: 'Yo', avatarUrl: null },
});
const BETO = { id: 'beto', name: 'Beto', avatarUrl: null };
const incomingEvent = (over: Record<string, unknown> = {}) => ({
  eventId: 'e1',
  occurredAt: '2026-11-06T12:00:00Z',
  callId: 'call-9',
  conversationId: 'conv-9',
  callerId: 'beto',
  calleeId: 'me',
  caller: { name: 'Beto', avatarUrl: null },
  expiresAt: new Date(Date.now() + 30_000).toISOString(),
  ...over,
});
const endedEvent = (over: Record<string, unknown> = {}) => ({
  eventId: 'e2',
  occurredAt: '2026-11-06T12:00:10Z',
  callId: 'call-1',
  conversationId: 'conv-1',
  callerId: 'me',
  calleeId: 'beto',
  reason: 'hangup',
  endedBy: 'beto',
  endedAt: '2026-11-06T12:00:10Z',
  ...over,
});
const A = { id: 'canal-a', name: 'General', serverId: 's1' };
const B = { id: 'canal-b', name: 'Musica', serverId: 's1' };

const wrapper = ({ children }: PropsWithChildren) => <VoiceProvider>{children}</VoiceProvider>;
const setup = () => renderHook(() => useVoice(), { wrapper });

beforeEach(() => {
  lk.instances.length = 0;
  lk.behavior.connectFails = false;
  lk.behavior.micFails = false;
  lk.behavior.screenFails = null;
  lk.behavior.cameraFails = null;
  lk.behavior.connectGate = null;
  lk.behavior.micGate = null;
  lk.behavior.canPublish = true;
  native.platform.OS = 'android';
  native.request.mockImplementation(async (permission: string) => {
    const granted =
      permission === 'android.permission.CAMERA' ? native.cameraGranted : native.micGranted;
    return granted ? 'granted' : 'denied';
  });
  native.micGranted = true;
  native.cameraGranted = true;
  auth.user = { id: 'me' };
  voiceApi.join.mockImplementation(async (id: string) => access(id));
  voiceApi.leave.mockResolvedValue(undefined);
  callsApi.start.mockImplementation(async () => ({ call: call('ringing'), access: callAccess }));
  callsApi.accept.mockImplementation(async () => ({ call: call('active'), access: callAccess }));
  callsApi.reject.mockResolvedValue({ call: call('ended') });
  callsApi.end.mockResolvedValue({ call: call('ended') });
  callsApi.current.mockResolvedValue({ call: null });
  signals.handlers = {};
  signals.membership = {};
});
afterEach(() => vi.clearAllMocks());

describe('VoiceProvider mobile — unirse (SCRUM-21)', () => {
  it('a membership revocation invalidates an in-flight channel join even before it has a room', async () => {
    let resolve!: (value: ReturnType<typeof access>) => void;
    voiceApi.join.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await act(async () =>
      signals.membership.onRevoked?.({
        serverId: A.serverId,
        reason: 'KICKED',
        revokedAt: new Date().toISOString(),
      }),
    );
    await act(async () => {
      resolve(access(A.id));
      await joining;
    });
    expect(lk.instances).toHaveLength(0);
    expect(native.audioSession.startAudioSession).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });
  it('a late microphone publication is disabled again after leave, without restoring connected state', async () => {
    let resolve!: () => void;
    lk.behavior.micGate = new Promise((done) => {
      resolve = done;
    });
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await waitFor(() =>
      expect(lk.instances[0]?.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true),
    );
    await act(() => result.current.leave());
    await act(async () => {
      resolve();
      await joining;
    });
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(false);
    expect(lk.instances[0].micEnabled).toBe(false);
    expect(result.current.status).toBe('idle');
  });
  it('leave while waiting for the access token never opens audio after a late response', async () => {
    let resolve!: (value: ReturnType<typeof access>) => void;
    voiceApi.join.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await act(() => result.current.leave());
    await act(async () => {
      resolve(access(A.id));
      await joining;
    });
    expect(lk.instances).toHaveLength(0);
    expect(native.audioSession.startAudioSession).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.activeChannel).toBeNull();
    expect(voiceApi.leave).toHaveBeenCalledWith(A.id);
  });

  it('leave during SFU connect disconnects the stale room without ever enabling the microphone', async () => {
    let resolve!: () => void;
    lk.behavior.connectGate = new Promise((done) => {
      resolve = done;
    });
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await waitFor(() => expect(lk.instances).toHaveLength(1));
    await act(() => result.current.leave());
    await act(async () => {
      resolve();
      await joining;
    });
    expect(lk.instances[0].disconnect).toHaveBeenCalled();
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.activeChannel).toBeNull();
  });

  it('leave while Android asks for microphone permission invalidates the pending grant', async () => {
    let resolve!: (permission: string) => void;
    native.request.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await waitFor(() => expect(native.request).toHaveBeenCalled());
    await act(() => result.current.leave());
    await act(async () => {
      resolve('granted');
      await joining;
    });
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('leave while starting the native audio session stops a late audio session before creating a room', async () => {
    let resolve!: () => void;
    native.audioSession.startAudioSession.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result } = setup();
    let joining!: Promise<void>;
    act(() => {
      joining = result.current.join(A);
    });
    await waitFor(() => expect(native.audioSession.startAudioSession).toHaveBeenCalled());
    await act(() => result.current.leave());
    await act(async () => {
      resolve();
      await joining;
    });
    expect(lk.instances).toHaveLength(0);
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });
  it('CA1: pide permiso, abre la sesión de audio, conecta al SFU con url+token y activa el micrófono', async () => {
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(voiceApi.join).toHaveBeenCalledWith('canal-a');
    expect(native.audioSession.startAudioSession).toHaveBeenCalled();
    expect(lk.instances[0].connect).toHaveBeenCalledWith('wss://sfu', 'token-canal-a');
    expect(native.request).toHaveBeenCalledWith(
      'android.permission.RECORD_AUDIO',
      expect.any(Object),
    );
    expect(result.current.status).toBe('connected');
    expect(result.current.activeChannel).toEqual(A);
    expect(result.current.isMuted).toBe(false);
  });

  it('en iOS no pide el permiso en tiempo de ejecución (lo pide el sistema al capturar)', async () => {
    native.platform.OS = 'ios';
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(native.request).not.toHaveBeenCalled();
    expect(result.current.isMuted).toBe(false);
  });

  it('CA2: sin permiso (403) NO abre conexión ni sesión de audio y muestra el motivo', async () => {
    voiceApi.join.mockRejectedValue(new ApiError('prohibido', 403, null));
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(lk.instances).toHaveLength(0);
    expect(native.audioSession.startAudioSession).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBe('No tenés permiso para conectarte a este canal de voz.');
  });

  it('si el SFU no responde: limpia todo, cierra la sesión de audio y avisa', async () => {
    lk.behavior.connectFails = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(result.current.status).toBe('idle');
    expect(result.current.activeChannel).toBeNull();
    expect(result.current.error).toMatch(/servidor de audio/i);
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('paso: sfu'), expect.any(Error));
    log.mockRestore();
  });

  it('si falla el pedido de permiso (503 del servicio) se registra con paso "permiso"', async () => {
    voiceApi.join.mockRejectedValue(new ApiError('no disponible', 503, null));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(lk.instances).toHaveLength(0);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('paso: permiso'),
      expect.any(ApiError),
    );
    log.mockRestore();
  });

  it('permiso de micrófono denegado en Android: entra como oyente con aviso, no se cae', async () => {
    native.micGranted = false;
    native.request.mockImplementation(async () => 'denied');
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(result.current.status).toBe('connected');
    expect(result.current.isMuted).toBe(true);
    expect(result.current.micError).toMatch(/micrófono/i);
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
  });

  it('micrófono que falla al abrirse: entra como oyente', async () => {
    lk.behavior.micFails = true;
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(result.current.status).toBe('connected');
    expect(result.current.isMuted).toBe(true);
    expect(result.current.micError).toMatch(/micrófono/i);
  });

  it('doble toque mientras conecta no abre dos conexiones', async () => {
    const { result } = setup();

    await act(async () => {
      await Promise.all([result.current.join(A), result.current.join(A)]);
    });

    expect(voiceApi.join).toHaveBeenCalledTimes(1);
  });

  it('CA3: al unirse a otro canal se desconecta primero del anterior', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const first = lk.instances[0];

    await act(() => result.current.join(B));

    expect(first.disconnect).toHaveBeenCalled();
    expect(lk.instances).toHaveLength(2);
    expect(result.current.activeChannel).toEqual(B);
    expect(result.current.status).toBe('connected');
  });
});

describe('VoiceProvider mobile — salir (SCRUM-22)', () => {
  it('CA1: corta el audio, cierra la sesión de audio y avisa al servidor', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.leave());

    expect(lk.instances[0].disconnect).toHaveBeenCalled();
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
    expect(voiceApi.leave).toHaveBeenCalledWith('canal-a');
    expect(result.current.status).toBe('idle');
    expect(result.current.activeChannel).toBeNull();
  });

  it('si el aviso al servidor falla, igual sale (el webhook de LiveKit limpia la presencia)', async () => {
    voiceApi.leave.mockRejectedValue(new Error('red caída'));
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.leave());

    expect(result.current.status).toBe('idle');
  });

  it('una desconexión NO iniciada por mí (ban, otro dispositivo) vuelve a idle y avisa', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(async () => lk.instances[0].emit('disconnected', 4 /* PARTICIPANT_REMOVED */));

    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.error).toMatch(/se cortó/i);
  });

  it('cerrar la app/pantalla (desmontar) corta el audio', async () => {
    const { result, unmount } = setup();
    await act(() => result.current.join(A));
    unmount();
    expect(lk.instances[0].disconnect).toHaveBeenCalled();
  });

  it('cerrar sesión con una llamada activa la corta', async () => {
    const { result, rerender } = setup();
    await act(() => result.current.join(A));

    auth.user = null;
    rerender();

    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(lk.instances[0].disconnect).toHaveBeenCalled();
  });
});

describe('VoiceProvider mobile — silenciar (SCRUM-23)', () => {
  it('CA1/CA2: silencia y reactiva el micrófono sin desconectarse', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.toggleMute());
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(false);
    expect(result.current.isMuted).toBe(true);
    expect(result.current.status).toBe('connected');
    expect(result.current.liveMuted.me).toBe(true);

    await act(() => result.current.toggleMute());
    expect(lk.instances[0].localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(true);
    expect(result.current.isMuted).toBe(false);
  });

  it('entró como oyente por permiso denegado: al activar vuelve a pedir el permiso', async () => {
    native.request.mockImplementationOnce(async () => 'denied');
    const { result } = setup();
    await act(() => result.current.join(A));
    expect(result.current.isMuted).toBe(true);

    native.request.mockImplementation(async () => 'granted');
    await act(() => result.current.toggleMute());

    expect(result.current.isMuted).toBe(false);
    expect(result.current.micError).toBeNull();
  });

  it('refleja en vivo el mute de otros participantes', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];

    room.remoteParticipants.set('beto', lk.remote('beto', { isMicrophoneEnabled: false }));
    await act(async () => room.emit('trackMuted'));

    expect(result.current.liveMuted.beto).toBe(true);
  });

  it('un participante que publica el micrófono DESPUÉS de conectarse deja de verse silenciado', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];

    const beto = lk.remote('beto', { isMicrophoneEnabled: false });
    room.remoteParticipants.set('beto', beto);
    await act(async () => room.emit('participantConnected'));
    expect(result.current.liveMuted.beto).toBe(true);

    beto.isMicrophoneEnabled = true;
    await act(async () => room.emit('trackPublished'));
    expect(result.current.liveMuted.beto).toBe(false);
  });

  it('toggleMute sin conexión no hace nada', async () => {
    const { result } = setup();
    await act(() => result.current.toggleMute());
    expect(result.current.isMuted).toBe(false);
  });
});

describe('VoiceProvider mobile — quién habla (SCRUM-66, aro verde)', () => {
  it('marca a quien habla según el SFU y lo limpia cuando deja de hablar', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];

    await act(async () => room.emit('activeSpeakersChanged', [{ identity: 'beto' }]));
    expect(result.current.speaking).toEqual({ beto: true });

    await act(async () => room.emit('activeSpeakersChanged', []));
    expect(result.current.speaking).toEqual({});
  });

  it('al salir de la llamada no queda nadie "hablando"', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(async () => lk.instances[0].emit('activeSpeakersChanged', [{ identity: 'beto' }]));
    await act(() => result.current.leave());
    expect(result.current.speaking).toEqual({});
  });
});

describe('VoiceProvider mobile — compartir pantalla', () => {
  it('solo Android puede compartir (iOS necesita una Broadcast Extension)', () => {
    expect(setup().result.current.canShareScreen).toBe(true);
    native.platform.OS = 'ios';
    const { result } = setup();
    expect(result.current.canShareScreen).toBe(false);
  });

  it('en iOS toggleScreenShare no hace nada', async () => {
    native.platform.OS = 'ios';
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleScreenShare());
    expect(lk.instances[0].localParticipant.setScreenShareEnabled).not.toHaveBeenCalled();
  });

  it('CA1: publica mi pantalla sin audio y queda "en vivo"', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.toggleScreenShare());

    expect(lk.instances[0].localParticipant.setScreenShareEnabled).toHaveBeenCalledWith(true, {
      audio: false,
    });
    expect(result.current.isSharingScreen).toBe(true);
    expect(result.current.liveStreaming).toEqual({ me: true });
    expect(result.current.screenShares).toEqual([
      expect.objectContaining({ identity: 'me', isLocal: true }),
    ]);
  });

  it('CA2: al dejar de compartir (botón o notificación de Android) desaparece', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleScreenShare());
    const room = lk.instances[0];

    // La notificación de Android corta la captura y LiveKit despublica la pista por su cuenta.
    room.screen = null;
    await act(async () => room.emit('localTrackUnpublished'));

    expect(result.current.isSharingScreen).toBe(false);
    expect(result.current.screenShares).toEqual([]);
  });

  it('CA1: ve la pantalla de otro con su referencia de pista para <VideoTrack>', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    room.remoteParticipants.set('beto', beto);

    beto.screen = null; // publicó, pero todavía no llegó la pista
    await act(async () => room.emit('trackPublished'));
    expect(result.current.liveStreaming).toEqual({ beto: true });
    expect(result.current.screenShares).toEqual([]);

    beto.screen = lk.videoTrack('pantalla-beto');
    await act(async () => room.emit('trackSubscribed'));
    expect(result.current.screenShares).toEqual([
      expect.objectContaining({
        identity: 'beto',
        name: 'Nombre beto',
        isLocal: false,
        trackRef: expect.objectContaining({ participant: beto, source: 'screen_share' }),
      }),
    ]);

    beto.screen = undefined; // CA2
    await act(async () => room.emit('trackUnpublished'));
    expect(result.current.screenShares).toEqual([]);
  });

  it('cancelar el diálogo de captura de Android no muestra error ni corta la llamada', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    // Así rechaza react-native-webrtc: no es un Error, el motivo viene en `message`.
    lk.behavior.screenFails = { name: 'Error', message: 'NotAllowedError' };

    await act(() => result.current.toggleScreenShare());

    expect(result.current.screenError).toBeNull();
    expect(result.current.status).toBe('connected');
  });

  it('si la captura falla por otro motivo avisa, y la llamada sigue', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = setup();
    await act(() => result.current.join(A));
    lk.behavior.screenFails = new Error('MediaProjectionManager is null.');

    await act(() => result.current.toggleScreenShare());

    expect(result.current.screenError).toMatch(/No pudimos compartir tu pantalla/);
    expect(result.current.status).toBe('connected');
    spy.mockRestore();
  });

  it('cerrar una pantalla la oculta; verla de nuevo la reabre; si vuelve a compartir se muestra sola', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    beto.screen = lk.videoTrack('pantalla-beto');
    room.remoteParticipants.set('beto', beto);
    await act(async () => room.emit('trackSubscribed'));

    act(() => result.current.closeScreenShare('beto'));
    expect(result.current.closedScreenShares).toEqual({ beto: true });

    act(() => result.current.watchScreenShare('beto'));
    expect(result.current.closedScreenShares).toEqual({});
    expect(result.current.screenFocus).toEqual({ identity: 'beto' });

    act(() => result.current.closeScreenShare('beto'));
    beto.screen = undefined;
    await act(async () => room.emit('trackUnpublished'));
    expect(result.current.closedScreenShares).toEqual({});
  });

  it('al salir de la llamada no queda ninguna pantalla compartida', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleScreenShare());

    await act(() => result.current.leave());

    expect(result.current.isSharingScreen).toBe(false);
    expect(result.current.screenShares).toEqual([]);
    expect(result.current.liveStreaming).toEqual({});
  });
});

describe('VoiceProvider mobile — camara', () => {
  it('CA1: pide el permiso de camara, la enciende y me la muestra como vista previa', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];

    await act(() => result.current.toggleCamera());

    expect(native.request).toHaveBeenCalledWith('android.permission.CAMERA', expect.any(Object));
    expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(true);
    expect(result.current.isCameraOn).toBe(true);
    expect(result.current.cameraShares).toEqual([
      expect.objectContaining({
        identity: 'me',
        name: 'Yo',
        isLocal: true,
        trackRef: expect.objectContaining({ source: 'camera' }),
      }),
    ]);
  });

  it('CA1: ve la camara de otro con su referencia de pista para <VideoTrack>', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    beto.camera = lk.videoTrack('camara-beto');
    room.remoteParticipants.set('beto', beto);

    await act(async () => room.emit('trackSubscribed'));

    expect(result.current.cameraShares).toEqual([
      expect.objectContaining({ identity: 'beto', name: 'Nombre beto', isLocal: false }),
    ]);
    expect(result.current.cameraShares[0].trackRef.publication).toEqual(
      beto.getTrackPublication('camera'),
    );
  });

  it('CA2: al apagarla desaparece y el micrófono no cambia', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    await act(() => result.current.toggleCamera());
    expect(result.current.isMuted).toBe(false);

    await act(() => result.current.toggleCamera());

    expect(room.localParticipant.setCameraEnabled).toHaveBeenLastCalledWith(false);
    expect(result.current.isCameraOn).toBe(false);
    expect(result.current.cameraShares).toEqual([]);
    expect(room.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalledWith(false);
    expect(result.current.isMuted).toBe(false);
    expect(result.current.status).toBe('connected');
  });

  it('permiso de camara denegado: avisa, no la enciende y la llamada sigue', async () => {
    native.cameraGranted = false;
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.toggleCamera());

    expect(lk.instances[0].localParticipant.setCameraEnabled).not.toHaveBeenCalled();
    expect(result.current.isCameraOn).toBe(false);
    expect(result.current.cameraError).toMatch(/No pudimos usar tu cámara/);
    expect(result.current.status).toBe('connected');
  });

  it('si la captura de camara falla, avisa y la llamada sigue', async () => {
    lk.behavior.cameraFails = new Error('Camera in use');
    const { result } = setup();
    await act(() => result.current.join(A));

    await act(() => result.current.toggleCamera());

    expect(result.current.cameraError).toMatch(/No pudimos usar tu cámara/);
    expect(result.current.status).toBe('connected');
  });

  it('CA2: si el otro apaga la camara (queda muteada) desaparece de mi vista', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    beto.camera = lk.videoTrack('camara-beto');
    room.remoteParticipants.set('beto', beto);
    await act(async () => room.emit('trackSubscribed'));
    expect(result.current.cameraShares).toHaveLength(1);

    beto.cameraMuted = true;
    await act(async () => room.emit('trackMuted'));

    expect(result.current.cameraShares).toEqual([]);
    expect(result.current.callParticipants).toEqual([
      expect.objectContaining({ identity: 'me', camera: null }),
      expect.objectContaining({ identity: 'beto', camera: null }),
    ]);
  });

  it('CA2: al apagar mi camara se quita de la lista aunque la publicacion quede muteada', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleCamera());
    expect(result.current.cameraShares).toHaveLength(1);

    await act(() => result.current.toggleCamera());

    expect(result.current.cameraShares).toEqual([]);
    expect(result.current.callParticipants).toEqual([
      expect.objectContaining({ identity: 'me', camera: null }),
    ]);
  });

  it('la cuadricula incluye a toda la llamada: con camara encendida o con su avatar', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    beto.metadata = JSON.stringify({ avatarUrl: 'http://x/beto.png' });
    beto.camera = lk.videoTrack('camara-beto');
    room.remoteParticipants.set('beto', beto);
    room.remoteParticipants.set('ana', lk.remote('ana'));
    await act(async () => room.emit('participantConnected'));

    expect(result.current.callParticipants).toEqual([
      expect.objectContaining({ identity: 'me', isLocal: true, camera: null }),
      expect.objectContaining({
        identity: 'beto',
        avatarUrl: 'http://x/beto.png',
        camera: expect.any(Object),
      }),
      expect.objectContaining({ identity: 'ana', avatarUrl: null, camera: null }),
    ]);
  });

  it('al salir de la llamada no queda ninguna camara', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleCamera());

    await act(() => result.current.leave());

    expect(result.current.isCameraOn).toBe(false);
    expect(result.current.cameraShares).toEqual([]);
  });

  it('toggleCamera sin conexión no hace nada', async () => {
    const { result } = setup();
    await act(() => result.current.toggleCamera());
    expect(result.current.isCameraOn).toBe(false);
    expect(native.request).not.toHaveBeenCalled();
  });
});

describe('useVoice', () => {
  it('lanza un error claro si se usa fuera del proveedor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useVoice())).toThrow(/VoiceProvider/);
    spy.mockRestore();
  });
});

describe('VoiceProvider mobile — llamada privada: iniciar (CA1)', () => {
  it('pide la llamada, abre la sesión de audio, se conecta y queda "Llamando…" hasta que atiendan', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));

    expect(callsApi.start).toHaveBeenCalledWith('conv-1');
    expect(native.audioSession.startAudioSession).toHaveBeenCalled();
    expect(lk.instances[0].connect).toHaveBeenCalledWith('wss://sfu', 'token-call');
    expect(result.current.status).toBe('connected');
    expect(result.current.activeCall).toMatchObject({
      id: 'call-1',
      role: 'caller',
      phase: 'ringing',
      peer: BETO,
    });
    expect(result.current.activeChannel).toMatchObject({
      callId: 'call-1',
      name: 'Beto',
      serverId: null,
    });
  });

  it('una videollamada enciende la cámara apenas conecta; una llamada común, no', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO, { video: true }));

    expect(result.current.status).toBe('connected');
    expect(lk.instances[0].localParticipant.setCameraEnabled).toHaveBeenCalledWith(true);
    expect(result.current.isCameraOn).toBe(true);
  });

  it('una llamada de voz común no enciende la cámara', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));

    expect(lk.instances[0].localParticipant.setCameraEnabled).not.toHaveBeenCalled();
  });

  it('videollamada sin permiso de cámara: avisa y la llamada sigue', async () => {
    native.cameraGranted = false;
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO, { video: true }));

    expect(result.current.status).toBe('connected');
    expect(result.current.activeCall).toMatchObject({ id: 'call-1', phase: 'ringing' });
    expect(result.current.isCameraOn).toBe(false);
    expect(result.current.cameraError).toMatch(/No pudimos usar tu cámara/);
  });

  it('cuando el otro atiende pasa a "en curso" (CA2)', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () => signals.handlers.onAccepted?.({ callId: 'call-1' }));
    expect(result.current.activeCall?.phase).toBe('active');
  });

  it('si no se puede iniciar (ocupado) no queda nada conectado y se explica', async () => {
    callsApi.start.mockRejectedValue(new ApiError('conflict', 409, { code: 'callee_busy' }));
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    expect(result.current.status).toBe('idle');
    expect(result.current.activeCall).toBeNull();
    expect(result.current.error).toMatch(/otra llamada/i);
    expect(lk.instances).toHaveLength(0);
  });

  it('si falla el SFU después de crear la llamada, la cancela en el servidor y cierra la sesión de audio', async () => {
    lk.behavior.connectFails = true;
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    expect(callsApi.end).toHaveBeenCalledWith('call-1');
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
    expect(result.current.activeCall).toBeNull();
  });

  it('no inicia dos llamadas a la vez', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(() => result.current.startCall('conv-2', BETO));
    expect(callsApi.start).toHaveBeenCalledTimes(1);
  });
});

describe('VoiceProvider mobile — llamada privada: recibir', () => {
  it('CA1: call:incoming muestra la llamada entrante con quien llama', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    expect(result.current.incomingCall).toMatchObject({
      id: 'call-9',
      caller: { id: 'beto', name: 'Beto' },
    });
  });

  it('ignora una llamada entrante dirigida a otro usuario', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent({ calleeId: 'otro' })));
    expect(result.current.incomingCall).toBeNull();
  });

  it('CA2: aceptar conecta al audio y deja la llamada en curso', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(() => result.current.acceptCall());

    expect(callsApi.accept).toHaveBeenCalledWith('call-9');
    expect(lk.instances[0].connect).toHaveBeenCalledWith('wss://sfu', 'token-call');
    expect(result.current.incomingCall).toBeNull();
    expect(result.current.activeCall).toMatchObject({
      role: 'callee',
      phase: 'active',
      peer: { name: 'Beto' },
    });
    expect(result.current.status).toBe('connected');
  });

  it('aceptar estando en un canal de voz lo saca del canal primero', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(() => result.current.acceptCall());
    expect(lk.instances[0].disconnect).toHaveBeenCalled();
    expect(lk.instances).toHaveLength(2);
    expect(result.current.activeCall?.id).toBe('call-1');
  });

  it('CA3: rechazar cierra el aviso y se lo informa al servidor, sin conectar audio', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(() => result.current.rejectCall());

    expect(callsApi.reject).toHaveBeenCalledWith('call-9');
    expect(result.current.incomingCall).toBeNull();
    expect(lk.instances).toHaveLength(0);
  });

  it('si la llamada ya terminó cuando atiendo, avisa y no deja nada conectado', async () => {
    callsApi.accept.mockRejectedValue(new ApiError('conflict', 409, { code: 'call_ended' }));
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(() => result.current.acceptCall());
    expect(result.current.error).toMatch(/ya terminó/i);
    expect(result.current.activeCall).toBeNull();
    expect(result.current.incomingCall).toBeNull();
  });

  it('si quien llama corta antes de que atienda, el aviso desaparece y queda "llamada perdida"', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(async () =>
      signals.handlers.onEnded?.(
        endedEvent({ callId: 'call-9', reason: 'cancelled', endedBy: 'beto' }),
      ),
    );
    expect(result.current.incomingCall).toBeNull();
    expect(result.current.callNotice).toMatch(/perdida de Beto/);
  });

  it('si la atiendo en otro dispositivo, el aviso de este se cierra', async () => {
    const { result } = setup();
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    await act(async () => signals.handlers.onAccepted?.({ callId: 'call-9' }));
    expect(result.current.incomingCall).toBeNull();
  });

  it('al abrir la app (o reconectar) recupera una llamada que sigue sonando', async () => {
    callsApi.current.mockResolvedValue({
      call: {
        ...call('ringing'),
        callerId: 'beto',
        calleeId: 'me',
        caller: { name: 'Beto', avatarUrl: null },
      },
    });
    const { result } = setup();
    await act(async () => signals.handlers.onConnected?.());
    await waitFor(() => expect(result.current.incomingCall?.id).toBe('call-1'));
  });

  it('al reabrir la app en plena llamada vuelve al audio con un token nuevo', async () => {
    callsApi.current.mockResolvedValue({
      call: { ...call('active'), callerId: 'beto', calleeId: 'me' },
    });
    callsApi.access.mockResolvedValue({ call: call('active'), access: callAccess });
    const { result } = setup();
    await act(async () => signals.handlers.onConnected?.());
    await waitFor(() => expect(result.current.status).toBe('connected'));
    expect(result.current.activeCall?.phase).toBe('active');
  });
});

// Pregunta del corrector: si llamo a alguien que está en un canal de voz de un servidor,
// ¿lo sacan del canal ANTES o DESPUÉS de apretar "Atender"? Respuesta fijada acá: DESPUÉS.
describe('VoiceProvider mobile — llamada privada: quien está en un canal de voz y lo llaman', () => {
  const ringingInChannel = async () => {
    const hook = setup();
    await act(() => hook.result.current.join(A));
    await act(async () => signals.handlers.onIncoming?.(incomingEvent()));
    return hook;
  };

  it('ANTES de Atender: mientras suena sigue conectado a su canal de voz', async () => {
    const { result } = await ringingInChannel();

    expect(result.current.incomingCall).toMatchObject({ id: 'call-9', caller: { name: 'Beto' } });
    expect(result.current.status).toBe('connected');
    expect(result.current.activeChannel).toMatchObject({ id: A.id });
    expect(result.current.activeCall).toBeNull();
    // Ni se cortó la conexión al SFU, ni se avisó al servidor, ni se aceptó nada todavía.
    expect(lk.instances).toHaveLength(1);
    expect(lk.instances[0].disconnect).not.toHaveBeenCalled();
    expect(voiceApi.leave).not.toHaveBeenCalled();
    expect(callsApi.accept).not.toHaveBeenCalled();
  });

  it('si rechaza la llamada, sigue en su canal de voz', async () => {
    const { result } = await ringingInChannel();
    await act(() => result.current.rejectCall());

    expect(callsApi.reject).toHaveBeenCalledWith('call-9');
    expect(result.current.incomingCall).toBeNull();
    expect(result.current.status).toBe('connected');
    expect(result.current.activeChannel).toMatchObject({ id: A.id });
    expect(lk.instances[0].disconnect).not.toHaveBeenCalled();
  });

  it('si quien llama corta mientras suena, sigue en su canal de voz (llamada perdida)', async () => {
    const { result } = await ringingInChannel();
    await act(async () =>
      signals.handlers.onEnded?.(
        endedEvent({ callId: 'call-9', reason: 'cancelled', endedBy: 'beto' }),
      ),
    );

    expect(result.current.callNotice).toMatch(/perdida de Beto/);
    expect(result.current.status).toBe('connected');
    expect(result.current.activeChannel).toMatchObject({ id: A.id });
    expect(lk.instances[0].disconnect).not.toHaveBeenCalled();
  });

  it('DESPUÉS de Atender: el servidor acepta primero y recién ahí sale del canal y entra a la llamada', async () => {
    const { result } = await ringingInChannel();
    await act(() => result.current.acceptCall());

    const [channelRoom, callRoom] = lk.instances;
    expect(callsApi.accept).toHaveBeenCalledWith('call-9');
    expect(channelRoom.disconnect).toHaveBeenCalledTimes(1);
    // Orden: aceptar en el servidor -> salir del canal -> conectar a la llamada.
    const accepted = callsApi.accept.mock.invocationCallOrder[0];
    const left = channelRoom.disconnect.mock.invocationCallOrder[0];
    const joinedCall = callRoom.connect.mock.invocationCallOrder[0];
    expect(accepted).toBeLessThan(left);
    expect(left).toBeLessThan(joinedCall);
    // Y queda solo en la llamada, ya no en el canal.
    expect(result.current.activeChannel).toMatchObject({ serverId: null, name: 'Beto' });
    expect(result.current.activeCall).toMatchObject({ role: 'callee', phase: 'active' });
    expect(result.current.incomingCall).toBeNull();
  });

  it('si al apretar Atender la llamada ya terminó, NO lo saca de su canal', async () => {
    callsApi.accept.mockRejectedValue(new ApiError('conflict', 409, { code: 'call_ended' }));
    const { result } = await ringingInChannel();
    await act(() => result.current.acceptCall());

    expect(result.current.error).toMatch(/ya terminó/i);
    expect(result.current.incomingCall).toBeNull();
    expect(result.current.activeCall).toBeNull();
    expect(result.current.status).toBe('connected');
    expect(result.current.activeChannel).toMatchObject({ id: A.id });
    expect(lk.instances).toHaveLength(1);
    expect(lk.instances[0].disconnect).not.toHaveBeenCalled();
  });
});

describe('VoiceProvider mobile — llamada privada: terminar (CA3/CA4)', () => {
  it('CA3: si el destinatario rechaza, quien llamó se entera y se corta el audio', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () =>
      signals.handlers.onEnded?.(endedEvent({ reason: 'rejected', endedBy: 'beto' })),
    );

    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.callNotice).toMatch(/Beto rechazó/);
    expect(lk.instances[0].disconnect).toHaveBeenCalled();
    expect(native.audioSession.stopAudioSession).toHaveBeenCalled();
  });

  it('CA3: si no responde, quien llamó recibe "no respondió"', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () =>
      signals.handlers.onEnded?.(endedEvent({ reason: 'missed', endedBy: null })),
    );
    await waitFor(() => expect(result.current.callNotice).toMatch(/no respondió/));
    expect(result.current.activeCall).toBeNull();
  });

  it('CA4: si el otro cuelga, mi llamada termina y se corta el audio', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () => signals.handlers.onAccepted?.({ callId: 'call-1' }));
    await act(async () => signals.handlers.onEnded?.(endedEvent()));

    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.callNotice).toMatch(/Beto terminó la llamada/);
    expect(result.current.activeChannel).toBeNull();
  });

  it('CA4: si yo cuelgo, corto el audio de inmediato y le aviso al servidor (sin aviso para mí)', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () => signals.handlers.onAccepted?.({ callId: 'call-1' }));
    await act(() => result.current.leave());

    expect(callsApi.end).toHaveBeenCalledWith('call-1');
    expect(voiceApi.leave).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    await act(async () => signals.handlers.onEnded?.(endedEvent({ endedBy: 'me' })));
    expect(result.current.callNotice).toBeNull();
  });

  it('si la sala se cierra antes de que llegue la señal, se informa como fin de llamada (no como error)', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    await act(async () => lk.instances[0].emit('disconnected', 4));
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.callNotice).toMatch(/terminó/);
    expect(result.current.error).toBeNull();
  });

  it('si el servidor dice que ya no hay llamada al reconectar, corta lo que quedó colgado', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    callsApi.current.mockResolvedValue({ call: null });
    await act(async () => signals.handlers.onConnected?.());
    await waitFor(() => expect(result.current.status).toBe('idle'));
  });
});

describe('VoiceProvider mobile — silenciar a otro participante localmente', () => {
  it('CA1: silenciar a alguien baja SU volumen a 0 y no toca mi micrófono ni a los demás', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    const carla = lk.remote('carla');
    room.remoteParticipants.set('beto', beto);
    room.remoteParticipants.set('carla', carla);

    act(() => result.current.toggleLocalMute('beto'));

    expect(beto.setVolume).toHaveBeenLastCalledWith(0);
    expect(carla.setVolume).not.toHaveBeenCalled();
    expect(result.current.locallyMuted).toEqual({ beto: true });
    // Nada de lo que transmito cambia: ni micrófono ni conexión.
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledTimes(1);
    expect(result.current.isMuted).toBe(false);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('CA2: revertir restaura su volumen', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const beto = lk.remote('beto');
    lk.instances[0].remoteParticipants.set('beto', beto);

    act(() => result.current.toggleLocalMute('beto'));
    act(() => result.current.toggleLocalMute('beto'));

    expect(beto.setVolume).toHaveBeenLastCalledWith(1);
    expect(beto.volume).toBe(1);
    expect(result.current.locallyMuted).toEqual({});
  });

  it('si el silenciado publica audio nuevo, su volumen vuelve a 0 (LiveKit no reaplica el 0)', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const beto = lk.remote('beto');
    room.remoteParticipants.set('beto', beto);
    act(() => result.current.toggleLocalMute('beto'));
    beto.setVolume.mockClear();

    await act(async () => room.emit('trackSubscribed', { kind: 'audio' }, {}, beto));
    expect(beto.setVolume).toHaveBeenCalledWith(0);
  });

  it('no se puede silenciar a uno mismo ni sin estar conectado', async () => {
    const { result } = setup();
    act(() => result.current.toggleLocalMute('beto'));
    expect(result.current.locallyMuted).toEqual({});
    await act(() => result.current.join(A));
    act(() => result.current.toggleLocalMute('me'));
    expect(result.current.locallyMuted).toEqual({});
  });

  it('al salir de la llamada se olvida: la próxima vez nadie está silenciado', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    act(() => result.current.toggleLocalMute('beto'));
    await act(() => result.current.leave());
    expect(result.current.locallyMuted).toEqual({});
  });

  it('también funciona dentro de una llamada privada', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    const beto = lk.remote('beto');
    lk.instances[0].remoteParticipants.set('beto', beto);
    act(() => result.current.toggleLocalMute('beto'));
    expect(beto.setVolume).toHaveBeenLastCalledWith(0);
  });
});

describe('VoiceProvider mobile — volumen de salida de cada participante', () => {
  const KEY = 'discordia:voice-volumes:me';
  beforeEach(() => storage.items.clear());

  it('bajar a alguien (o al bot) cambia SOLO su volumen en mi dispositivo', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const bot = lk.remote('music-bot');
    const carla = lk.remote('carla');
    room.remoteParticipants.set('music-bot', bot);
    room.remoteParticipants.set('carla', carla);

    act(() => result.current.setLocalVolume('music-bot', 0.3));

    expect(bot.setVolume).toHaveBeenLastCalledWith(0.3);
    expect(carla.setVolume).not.toHaveBeenCalled();
    expect(result.current.localVolumes).toEqual({ 'music-bot': 0.3 });
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledTimes(1);
  });

  it('el audio nuevo de esa persona (otra canción, reconexión) recibe su volumen', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const bot = lk.remote('music-bot');
    room.remoteParticipants.set('music-bot', bot);
    act(() => result.current.setLocalVolume('music-bot', 0.5));
    bot.setVolume.mockClear();

    await act(async () => room.emit('trackSubscribed', { kind: 'audio' }, {}, bot));
    expect(bot.setVolume).toHaveBeenCalledWith(0.5);
  });

  it('a quien está al 100% no se le toca el volumen al suscribirse', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];
    const carla = lk.remote('carla');
    await act(async () => room.emit('trackSubscribed', { kind: 'audio' }, {}, carla));
    expect(carla.setVolume).not.toHaveBeenCalled();
  });

  it('silenciado gana: cambiar el volumen no lo des-silencia y al reactivar vuelve su volumen', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const beto = lk.remote('beto');
    lk.instances[0].remoteParticipants.set('beto', beto);

    act(() => result.current.toggleLocalMute('beto'));
    act(() => result.current.setLocalVolume('beto', 0.4));
    expect(beto.setVolume).toHaveBeenLastCalledWith(0);
    act(() => result.current.toggleLocalMute('beto'));
    expect(beto.setVolume).toHaveBeenLastCalledWith(0.4);
  });

  it('se limita a 0–100%, el 100% no se guarda y a uno mismo no se le cambia', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    act(() => result.current.setLocalVolume('beto', 5));
    expect(result.current.localVolumes).toEqual({});
    act(() => result.current.setLocalVolume('beto', -1));
    expect(result.current.localVolumes).toEqual({ beto: 0 });
    act(() => result.current.setLocalVolume('me', 0.2));
    expect(result.current.localVolumes).toEqual({ beto: 0 });
  });

  it('se guarda por cuenta y se recupera en la próxima sesión, aplicándolo a quien ya está', async () => {
    const first = setup();
    await act(() => first.result.current.join(A));
    act(() => first.result.current.setLocalVolume('music-bot', 0.25));
    await waitFor(() => expect(JSON.parse(storage.items.get(KEY) ?? '{}')).toEqual({ 'music-bot': 0.25 }));
    await act(() => first.result.current.leave());
    expect(first.result.current.localVolumes).toEqual({ 'music-bot': 0.25 });
    first.unmount();

    const again = setup();
    await waitFor(() => expect(again.result.current.localVolumes).toEqual({ 'music-bot': 0.25 }));
  });

  it('si el dato guardado está roto, todos arrancan al 100%', async () => {
    storage.items.set(KEY, '{roto');
    const { result } = setup();
    await act(async () => undefined);
    expect(result.current.localVolumes).toEqual({});
  });

  it('también funciona dentro de una llamada privada', async () => {
    const { result } = setup();
    await act(() => result.current.startCall('conv-1', BETO));
    const beto = lk.remote('beto');
    lk.instances[0].remoteParticipants.set('beto', beto);
    act(() => result.current.setLocalVolume('beto', 0.6));
    expect(beto.setVolume).toHaveBeenLastCalledWith(0.6);
  });
});

describe('VoiceProvider mobile — aislamiento temporal', () => {
  const UNTIL = '2026-11-14T12:10:00.000Z';
  /** Voice cambia mis permisos en vivo y LiveKit avisa con ParticipantPermissionsChanged. */
  const setPublish = (canPublish: boolean) => {
    const room = lk.instances[0];
    const previous = room.localParticipant.permissions;
    room.localParticipant.permissions = { canPublish };
    act(() => room.emit('participantPermissionsChanged', previous, room.localParticipant));
  };

  it('si join trae timedOutUntil entra como oyente: no pide el permiso ni prende el micrófono', async () => {
    voiceApi.join.mockImplementation(async (id: string) => ({ ...access(id), timedOutUntil: UNTIL }));
    lk.behavior.canPublish = false;
    const { result } = setup();
    await act(() => result.current.join(A));

    const local = lk.instances[0].localParticipant;
    expect(result.current.status).toBe('connected');
    expect(result.current.canPublish).toBe(false);
    expect(result.current.isMuted).toBe(true);
    expect(result.current.micError).toBeNull();
    expect(native.request).not.toHaveBeenCalled();
    expect(local.setMicrophoneEnabled).not.toHaveBeenCalled();
    // La sesión de audio se abre igual: tiene que escuchar.
    expect(native.audioSession.startAudioSession).toHaveBeenCalled();

    await act(() => result.current.toggleMute());
    await act(() => result.current.toggleCamera());
    await act(() => result.current.toggleScreenShare());
    expect(local.setMicrophoneEnabled).not.toHaveBeenCalled();
    expect(local.setCameraEnabled).not.toHaveBeenCalled();
    expect(local.setScreenShareEnabled).not.toHaveBeenCalled();
  });

  it('CA1 en vivo: al revocarle canPublish queda silenciado y sin cámara ni pantalla', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    await act(() => result.current.toggleCamera());
    await act(() => result.current.toggleScreenShare());
    expect(result.current.isMuted).toBe(false);
    expect(result.current.isCameraOn).toBe(true);
    expect(result.current.isSharingScreen).toBe(true);

    // LiveKit ya despublicó (y detuvo) las pistas al revocar el permiso.
    lk.instances[0].micEnabled = false;
    lk.instances[0].camera = null;
    lk.instances[0].screen = null;
    setPublish(false);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.isMuted).toBe(true);
    expect(result.current.liveMuted.me).toBe(true);
    expect(result.current.isCameraOn).toBe(false);
    expect(result.current.isSharingScreen).toBe(false);
    expect(result.current.status).toBe('connected');
  });

  it('CA2/CA3 en vivo: al devolverle canPublish se rehabilita SIN prender el micrófono solo', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const local = lk.instances[0].localParticipant;
    lk.instances[0].micEnabled = false;
    setPublish(false);
    const calls = local.setMicrophoneEnabled.mock.calls.length;

    setPublish(true);
    expect(result.current.canPublish).toBe(true);
    expect(result.current.isMuted).toBe(true);
    expect(local.setMicrophoneEnabled.mock.calls.length).toBe(calls);

    await act(() => result.current.toggleMute());
    expect(local.setMicrophoneEnabled).toHaveBeenLastCalledWith(true);
    expect(result.current.isMuted).toBe(false);
  });

  it('los cambios de permisos de otro participante no me afectan; al salir se resetea', async () => {
    lk.behavior.canPublish = false;
    const { result } = setup();
    await act(() => result.current.join(A));
    act(() => lk.instances[0].emit('participantPermissionsChanged', undefined, lk.remote('beto')));
    expect(result.current.canPublish).toBe(false);
    await act(() => result.current.leave());
    expect(result.current.canPublish).toBe(true);
  });
});
