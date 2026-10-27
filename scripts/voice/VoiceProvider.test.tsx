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
        if (behavior.micFails) throw new Error('NotAllowedError');
        fake.micEnabled = enabled;
      }),
      setScreenShareEnabled: vi.fn(async (enabled: boolean) => {
        if (behavior.screenFails) throw behavior.screenFails;
        fake.screen = enabled ? videoTrack('mi-pantalla') : null;
      }),
      getTrackPublication: (source: string) => {
        if (source === 'screen_share' && fake.screen) return { videoTrack: fake.screen };
        if (source === 'camera' && fake.camera) return { videoTrack: fake.camera, isMuted: fake.cameraMuted };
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
  },
  DisconnectReason: { CLIENT_INITIATED: 1, PARTICIPANT_REMOVED: 4 },
}));

// ---- modulos nativos: sesion de audio del sistema y permisos de Android ----------------
const native = vi.hoisted(() => ({
  platform: { OS: 'android' as 'android' | 'ios' },
  micGranted: true,
  cameraGranted: true,
  audioSession: { startAudioSession: vi.fn(async () => undefined), stopAudioSession: vi.fn(async () => undefined) },
  request: vi.fn(),
}));

vi.mock('@livekit/react-native', () => ({ AudioSession: native.audioSession }));
vi.mock('react-native', () => ({
  Platform: native.platform,
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: 'android.permission.RECORD_AUDIO', CAMERA: 'android.permission.CAMERA' },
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
  lk.behavior.screenFails = null;
  lk.behavior.cameraFails = null;
  native.platform.OS = 'android';
  native.request.mockImplementation(async (permission: string) => {
    const granted = permission === 'android.permission.CAMERA' ? native.cameraGranted : native.micGranted;
    return granted ? 'granted' : 'denied';
  });
  native.micGranted = true;
  native.cameraGranted = true;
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

    expect(lk.instances[0].localParticipant.setScreenShareEnabled).toHaveBeenCalledWith(true, { audio: false });
    expect(result.current.isSharingScreen).toBe(true);
    expect(result.current.liveStreaming).toEqual({ me: true });
    expect(result.current.screenShares).toEqual([expect.objectContaining({ identity: 'me', isLocal: true })]);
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
    expect(result.current.cameraShares[0].trackRef.publication).toEqual(beto.getTrackPublication('camera'));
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
    expect(result.current.callParticipants).toEqual([expect.objectContaining({ identity: 'me', camera: null })]);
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
      expect.objectContaining({ identity: 'beto', avatarUrl: 'http://x/beto.png', camera: expect.any(Object) }),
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
