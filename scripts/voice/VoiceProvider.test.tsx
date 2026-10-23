import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@discordia/core';
import type * as CoreNamespace from '@discordia/core';

import { VoiceProvider } from '../../src/voice/VoiceProvider';
import { useVoice } from '../../src/voice/useVoice';

// ---- livekit-client simulado: una Room con eventos y un microfono controlable ----------
const lk = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;
  const instances: FakeRoom[] = [];
  // Comportamientos que cada test activa para simular fallos del SFU o del microfono.
  const behavior = { connectFails: false, micFails: false };

  class FakeRoom {
    handlers = new Map<string, Handler[]>();
    micEnabled = false;
    connect = vi.fn(async () => {
      if (behavior.connectFails) throw new Error('sfu down');
    });
    disconnect = vi.fn(async () => undefined);
    remoteParticipants = new Map<string, { identity: string; isMicrophoneEnabled: boolean }>();
    localParticipant = {
      identity: 'me',
      get isMicrophoneEnabled() {
        return fake.micEnabled;
      },
      setMicrophoneEnabled: vi.fn(async (enabled: boolean) => {
        if (behavior.micFails) throw new Error('NotAllowedError');
        fake.micEnabled = enabled;
      }),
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
  return { FakeRoom, instances, behavior };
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
  },
  DisconnectReason: { CLIENT_INITIATED: 1, PARTICIPANT_REMOVED: 4 },
}));

// ---- modulos nativos: sesion de audio del sistema y permisos de Android ----------------
const native = vi.hoisted(() => ({
  platform: { OS: 'android' as 'android' | 'ios' },
  micGranted: true,
  audioSession: { startAudioSession: vi.fn(async () => undefined), stopAudioSession: vi.fn(async () => undefined) },
  request: vi.fn(),
}));

vi.mock('@livekit/react-native', () => ({ AudioSession: native.audioSession }));
vi.mock('react-native', () => ({
  Platform: native.platform,
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: 'android.permission.RECORD_AUDIO' },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
    request: native.request,
  },
}));

const voiceApi = vi.hoisted(() => ({ join: vi.fn(), leave: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { id: 'me' } as { id: string } | null }));

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof CoreNamespace>();
  return { ...actual, voiceApi, useAuth: () => ({ user: auth.user }) };
});

const access = (room: string) => ({
  url: 'wss://sfu',
  token: `token-${room}`,
  room,
  identity: 'me',
  expiresInSeconds: 300,
  channel: { id: room, serverId: 's1' },
});
const A = { id: 'canal-a', name: 'General', serverId: 's1' };
const B = { id: 'canal-b', name: 'Musica', serverId: 's1' };

const wrapper = ({ children }: PropsWithChildren) => <VoiceProvider>{children}</VoiceProvider>;
const setup = () => renderHook(() => useVoice(), { wrapper });

beforeEach(() => {
  lk.instances.length = 0;
  lk.behavior.connectFails = false;
  lk.behavior.micFails = false;
  native.platform.OS = 'android';
  native.request.mockImplementation(async () => (native.micGranted ? 'granted' : 'denied'));
  native.micGranted = true;
  auth.user = { id: 'me' };
  voiceApi.join.mockImplementation(async (id: string) => access(id));
  voiceApi.leave.mockResolvedValue(undefined);
});
afterEach(() => vi.clearAllMocks());

describe('VoiceProvider mobile — unirse (SCRUM-21)', () => {
  it('CA1: pide permiso, abre la sesión de audio, conecta al SFU con url+token y activa el micrófono', async () => {
    const { result } = setup();

    await act(() => result.current.join(A));

    expect(voiceApi.join).toHaveBeenCalledWith('canal-a');
    expect(native.audioSession.startAudioSession).toHaveBeenCalled();
    expect(lk.instances[0].connect).toHaveBeenCalledWith('wss://sfu', 'token-canal-a');
    expect(native.request).toHaveBeenCalledWith('android.permission.RECORD_AUDIO', expect.any(Object));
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
    expect(log).toHaveBeenCalledWith(expect.stringContaining('paso: permiso'), expect.any(ApiError));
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

    room.remoteParticipants.set('beto', { identity: 'beto', isMicrophoneEnabled: false });
    await act(async () => room.emit('trackMuted'));

    expect(result.current.liveMuted.beto).toBe(true);
  });

  it('un participante que publica el micrófono DESPUÉS de conectarse deja de verse silenciado', async () => {
    const { result } = setup();
    await act(() => result.current.join(A));
    const room = lk.instances[0];

    const beto = { identity: 'beto', isMicrophoneEnabled: false };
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

describe('useVoice', () => {
  it('lanza un error claro si se usa fuera del proveedor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useVoice())).toThrow(/VoiceProvider/);
    spy.mockRestore();
  });
});
