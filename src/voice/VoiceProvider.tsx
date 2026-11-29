import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import { AudioSession } from '@livekit/react-native';
// Solo TIPOS en el import estatico: livekit-client se carga recien al unirse (import()
// dinamico en join), y para entonces index.ts ya corrio registerGlobals().
import type * as LiveKit from 'livekit-client';
import type { Participant, Room } from 'livekit-client';

import {
  ApiError,
  callsApi,
  getUserErrorMessage,
  useAuth,
  useCallSignals,
  useMembershipEvents,
  voiceApi,
} from '@discordia/core';
import type {
  CallAcceptedEvent,
  CallEndedEvent,
  CallIncomingEvent,
  VoiceCall,
} from '@discordia/core';

import { callErrorFromCode, endNotice, missedCallNotice } from './callLogic';
import { ensureCameraPermission } from './cameraPermission';
import { ensureMicPermission } from './micPermission';
import { VoiceContext } from './VoiceContext';
import { effectiveVolume, volumeOf, withVolume } from './voiceVolume';
import type { VolumeMap } from './voiceVolume';
import { loadVolumes, saveVolumes } from './voiceVolumeStorage';
import type {
  ActiveCall,
  CallParticipant,
  CallPeer,
  CameraShare,
  IncomingCall,
  ScreenShare,
  VoiceChannelRef,
  VoiceContextValue,
  VoiceStatus,
} from './VoiceContext';

type LiveKitModule = typeof LiveKit;

// Valor de Track.Source.ScreenShare. Va como constante porque livekit-client se carga recien
// al unirse y la foto de pantallas se arma tambien desde toggleScreenShare.
const SCREEN_SHARE_SOURCE = 'screen_share' as LiveKit.Track.Source.ScreenShare;
// Valor de Track.Source.Camera, por el mismo motivo que SCREEN_SHARE_SOURCE.
const CAMERA_SOURCE = 'camera' as LiveKit.Track.Source.Camera;

/** El avatar viaja en la metadata del participante, firmada por el servidor de voz. */
const avatarFromMetadata = (metadata: string | undefined): string | null => {
  try {
    const value = JSON.parse(metadata || '{}') as { avatarUrl?: unknown };
    return typeof value.avatarUrl === 'string' ? value.avatarUrl : null;
  } catch {
    return null;
  }
};

/** Mensaje de un fallo al iniciar o atender una llamada. */
function callErrorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    const specific = callErrorFromCode(caught.body?.code, caught.status);
    if (specific) return specific;
  }
  return getUserErrorMessage(caught, fallback);
}

/**
 * Rechazar el permiso de captura de Android ("Cancelar" en el dialogo del sistema) no es un
 * error para el usuario. react-native-webrtc no rechaza con un Error: manda un objeto con
 * `message: 'NotAllowedError'` (y en otros casos `name`), asi que se miran los dos.
 */
const isCaptureCancel = (caught: unknown) => {
  const { name, message } = (caught ?? {}) as { name?: unknown; message?: unknown };
  return [name, message].some((value) => value === 'NotAllowedError' || value === 'AbortError');
};

/**
 * Conexion de voz del cliente mobile (SCRUM-21/22/23/66) y pantalla compartida. Misma logica y mismo contrato que
 * la web (discordia-web/src/voice/VoiceProvider.tsx):
 *   - discordia-voice (via voiceApi, por el gateway) decide SI puedo entrar y me da url + token.
 *   - LiveKit (livekit-client + @livekit/react-native) me conecta al SFU por WebRTC.
 *
 * Diferencias con la web, todas por la plataforma:
 *   - No hay <audio>: el audio remoto se reproduce por el modulo nativo de WebRTC.
 *   - Hay que abrir/cerrar la sesion de audio del sistema (AudioSession) y, en Android,
 *     pedir el permiso de microfono en tiempo de ejecucion.
 *
 * Vive en la raiz de la app (no en una pantalla) para que el audio NO se corte al navegar.
 */
export function VoiceProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [activeChannel, setActiveChannel] = useState<VoiceChannelRef | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [liveMuted, setLiveMuted] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [canPublish, setCanPublish] = useState(true);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [screenShares, setScreenShares] = useState<ScreenShare[]>([]);
  const [liveStreaming, setLiveStreaming] = useState<Record<string, boolean>>({});
  const [screenError, setScreenError] = useState<string | null>(null);
  const [closedScreenShares, setClosedScreenShares] = useState<Record<string, boolean>>({});
  const [screenFocus, setScreenFocus] = useState<{ identity: string } | null>(null);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraShares, setCameraShares] = useState<CameraShare[]>([]);
  const [callParticipants, setCallParticipants] = useState<CallParticipant[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const [locallyMuted, setLocallyMuted] = useState<Record<string, boolean>>({});
  // Volumen de cada participante para mi (usuarios y bot de musica). Se recuerda por cuenta.
  const [localVolumes, setLocalVolumes] = useState<VolumeMap>({});
  // Android captura con MediaProjection + un servicio en primer plano (app.json). iOS
  // necesitaria una Broadcast Upload Extension: por ahora solo mira.
  const canShareScreen = Platform.OS === 'android';

  // La Room no vive en el estado de React: es un objeto mutable con sus propios eventos.
  const roomRef = useRef<Room | null>(null);
  // Sesion de audio del sistema abierta (hay que cerrarla al salir).
  const audioSessionRef = useRef(false);
  // Evita dos "unirse" simultaneos (doble toque mientras conecta).
  const joiningRef = useRef(false);
  const leavingRef = useRef(0);
  const channelJoinEpoch = useRef(0);
  const pendingChannel = useRef<VoiceChannelRef | null>(null);
  // Evita pedir dos veces el permiso de captura (doble toque mientras Android pregunta).
  const sharingRef = useRef(false);
  // Evita dos pedidos de camara seguidos (doble toque mientras Android pregunta).
  const cameraRef = useRef(false);
  // Espejos en ref de lo que leen los handlers de socket/LiveKit (que no se re-crean por render).
  const activeCallRef = useRef<ActiveCall | null>(null);
  const incomingCallRef = useRef<IncomingCall | null>(null);
  const locallyMutedRef = useRef<Record<string, boolean>>({});
  const localVolumesRef = useRef<VolumeMap>({});
  // Llamadas que el servidor ya dio por terminadas (para no conectar el audio de una llamada muerta).
  const endedCallsRef = useRef<Set<string>>(new Set());
  const setActiveCallBoth = useCallback((next: ActiveCall | null) => {
    activeCallRef.current = next;
    setActiveCall(next);
  }, []);
  const setIncomingBoth = useCallback((next: IncomingCall | null) => {
    incomingCallRef.current = next;
    setIncomingCall(next);
  }, []);

  /** Foto del estado de microfono de todos los presentes (yo incluido). */
  const syncMuted = useCallback((room: Room) => {
    const next: Record<string, boolean> = {
      [room.localParticipant.identity]: !room.localParticipant.isMicrophoneEnabled,
    };
    room.remoteParticipants.forEach((participant) => {
      next[participant.identity] = !participant.isMicrophoneEnabled;
    });
    setLiveMuted(next);
  }, []);

  /**
   * Foto de las pantallas compartidas (CA1). Se arma de cero en cada evento, como syncMuted:
   * asi tambien cubre quien entra cuando alguien ya esta compartiendo, y quien deja de
   * compartir desde la notificacion de Android en vez de nuestro boton (CA2).
   */
  const syncScreenShares = useCallback((room: Room) => {
    const shares: ScreenShare[] = [];
    const streaming: Record<string, boolean> = {};
    const add = (participant: Participant, isLocal: boolean) => {
      const publication = participant.getTrackPublication(SCREEN_SHARE_SOURCE);
      if (!publication) return;
      streaming[participant.identity] = true;
      // La pista remota existe recien cuando termina la suscripcion (TrackSubscribed).
      if (publication.videoTrack) {
        shares.push({
          identity: participant.identity,
          name: participant.name || 'Usuario',
          isLocal,
          trackRef: { participant, publication, source: SCREEN_SHARE_SOURCE },
        });
      }
    };
    add(room.localParticipant, true);
    room.remoteParticipants.forEach((participant) => add(participant, false));
    setScreenShares(shares);
    setLiveStreaming(streaming);
    setIsSharingScreen(room.localParticipant.isScreenShareEnabled);
    // Quien dejo de compartir sale de las cerradas: si vuelve a compartir, se ve de nuevo.
    setClosedScreenShares((closed) => {
      const kept = Object.keys(closed).filter((identity) => streaming[identity]);
      return kept.length === Object.keys(closed).length
        ? closed
        : Object.fromEntries(kept.map((identity) => [identity, true]));
    });
  }, []);

  /**
   * Foto de la llamada y de las camaras encendidas (CA1/CA2), armada de cero igual que las
   * pantallas. Una camara apagada NO se quita de la publicacion: LiveKit la deja muteada, asi
   * que hay que mirar isMuted o el video apagado seguiria mostrandose.
   */
  const syncCameras = useCallback((room: Room) => {
    const people: CallParticipant[] = [];
    const add = (participant: Participant, isLocal: boolean) => {
      const publication = participant.getTrackPublication(CAMERA_SOURCE);
      // La pista remota existe recien cuando termina la suscripcion (TrackSubscribed).
      const live =
        publication && !publication.isMuted && publication.videoTrack ? publication : undefined;
      const name = participant.name || 'Usuario';
      people.push({
        identity: participant.identity,
        name,
        avatarUrl: avatarFromMetadata(participant.metadata),
        isLocal,
        camera: live
          ? {
              identity: participant.identity,
              name,
              isLocal,
              trackRef: { participant, publication: live, source: CAMERA_SOURCE },
            }
          : null,
      });
    };
    add(room.localParticipant, true);
    room.remoteParticipants.forEach((participant) => add(participant, false));
    setCallParticipants(people);
    setCameraShares(people.flatMap((person) => (person.camera ? [person.camera] : [])));
    setIsCameraOn(room.localParticipant.isCameraEnabled);
  }, []);

  /** Corta la conexion local y limpia el estado. NO avisa al servidor (lo hace leave()). */
  const teardown = useCallback(async (invalidateJoin = true) => {
    if (invalidateJoin) channelJoinEpoch.current++;
    const room = roomRef.current;
    roomRef.current = null; // primero, para que el evento Disconnected no lo trate como "forzado"
    if (room) await room.disconnect().catch(() => undefined);
    if (audioSessionRef.current) {
      audioSessionRef.current = false;
      await AudioSession.stopAudioSession().catch(() => undefined);
    }
    setStatus('idle');
    setActiveChannel(null);
    setLiveMuted({});
    setSpeaking({});
    setIsMuted(false);
    setMicError(null);
    setCanPublish(true);
    // Al desconectar, LiveKit despublica mi pantalla y los demas dejan de verla (CA2).
    setIsSharingScreen(false);
    setScreenShares([]);
    setLiveStreaming({});
    setScreenError(null);
    setClosedScreenShares({});
    setScreenFocus(null);
    setIsCameraOn(false);
    setCameraShares([]);
    setCallParticipants([]);
    setCameraError(null);
    // Silenciar a alguien es una preferencia de ESTA sesion de voz: al salir se olvida.
    locallyMutedRef.current = {};
    setLocallyMuted({});
    activeCallRef.current = null;
    setActiveCall(null);
  }, []);

  const wireRoom = useCallback(
    (room: Room, lk: LiveKitModule) => {
      const { DisconnectReason, RoomEvent } = lk;

      // Estado de microfono EN VIVO (SCRUM-23 CA1). Un participante que recien entra NO tiene
      // la pista de microfono todavia y LiveKit la publica DESPUES de conectarse: publicar o
      // suscribir una pista no dispara TrackMuted/TrackUnmuted, asi que hay que escuchar
      // tambien esos eventos; si no, queda "silenciado" aunque el microfono este abierto.
      // Los mismos eventos mantienen al dia las pantallas compartidas y las camaras.
      const refresh = () => {
        if (roomRef.current !== room) return;
        syncMuted(room);
        syncScreenShares(room);
        syncCameras(room);
      };
      room.on(RoomEvent.TrackMuted, refresh);
      room.on(RoomEvent.TrackUnmuted, refresh);
      room.on(RoomEvent.TrackPublished, refresh);
      room.on(RoomEvent.TrackUnpublished, refresh);
      room.on(RoomEvent.TrackSubscribed, refresh);
      // LiveKit no reaplica un volumen 0 a una pista nueva: si ya lo silencie, su audio nuevo
      // (reconexion de la pista, otra cancion del bot) nace en 0. Lo mismo con el volumen que
      // le elegi: se reaplica siempre que no sea el 100% de fabrica.
      room.on(RoomEvent.TrackSubscribed, (_track, _publication, participant) => {
        if (!participant) return;
        const { identity } = participant;
        if (locallyMutedRef.current[identity] || localVolumesRef.current[identity] !== undefined) {
          participant.setVolume(
            effectiveVolume(localVolumesRef.current, locallyMutedRef.current, identity),
          );
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, refresh);
      room.on(RoomEvent.LocalTrackPublished, refresh);
      room.on(RoomEvent.LocalTrackUnpublished, refresh);
      room.on(RoomEvent.ParticipantConnected, refresh);
      room.on(RoomEvent.ParticipantDisconnected, refresh);

      // Quien esta hablando ahora (el aro verde). Lo calcula el SFU por nivel de audio y
      // llega en cada cambio con la lista completa de hablantes activos (yo incluido).
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Array<{ identity: string }>) => {
        if (roomRef.current !== room) return;
        const next: Record<string, boolean> = {};
        speakers.forEach((participant) => {
          next[participant.identity] = true;
        });
        setSpeaking(next);
      });

      // Aislamiento temporal: voice cambia en vivo mis permisos de publicar. Con canPublish
      // false LiveKit ya despublico microfono, camara y pantalla, y al despublicar detiene
      // la captura (stopLocalTrackOnUnpublish): Android deja de mostrar el microfono en uso
      // y se cierra el servicio de MediaProjection. La UI queda silenciada. Con true solo
      // se rehabilitan los botones; el microfono NO se prende solo.
      room.on(RoomEvent.ParticipantPermissionsChanged, (_previous?: unknown, participant?: unknown) => {
        if (roomRef.current !== room || participant !== room.localParticipant) return;
        const allowed = room.localParticipant.permissions?.canPublish !== false;
        setCanPublish(allowed);
        if (!allowed) {
          setIsMuted(true);
          setIsSharingScreen(false);
          setIsCameraOn(false);
        }
        refresh();
      });

      // Desconexion NO iniciada por mi: otro dispositivo me movio de canal (CA3), me
      // banearon/expulsaron, se borro el canal o se cayo la red.
      room.on(RoomEvent.Disconnected, (reason?: unknown) => {
        if (roomRef.current !== room) return; // ya lo cerre yo (leave/cambio de canal)
        // En una llamada, que se corte el audio casi siempre es porque el otro colgo (el servidor
        // cierra la sala): se avisa como fin de llamada y no como error de conexion.
        const wasCall = activeCallRef.current !== null;
        void teardown().then(() => {
          if (wasCall) setCallNotice('La llamada terminó.');
          else if (reason !== DisconnectReason.CLIENT_INITIATED) {
            setError('Se cortó tu conexión al canal de voz.');
          }
        });
      });
    },
    [syncMuted, syncScreenShares, syncCameras, teardown],
  );

  /**
   * Sesion de audio del sistema, conexion WebRTC al SFU y microfono, comun a canales y llamadas.
   * Si el usuario niega el microfono igual entra como OYENTE (silenciado).
   */
  const connectAudio = useCallback(
    async (
      url: string,
      token: string,
      isCurrent: () => boolean = () => true,
      { listenOnly = false }: { listenOnly?: boolean } = {},
    ) => {
      const check = () => {
        if (!isCurrent()) throw new Error('voice-join-cancelled');
      };
      check();
      await AudioSession.startAudioSession();
      audioSessionRef.current = true;
      check();
      const lk = await import('livekit-client'); // carga diferida (ver comentario arriba)
      check();
      const room = new lk.Room();
      roomRef.current = room;
      wireRoom(room, lk);
      await room.connect(url, token);
      check();
      // Aislado temporalmente (join con timedOutUntil o token sin canPublish): oyente, sin
      // pedir el permiso ni prender el microfono (LiveKit lo rechazaria).
      if (listenOnly || room.localParticipant.permissions?.canPublish === false) {
        setCanPublish(false);
        setIsMuted(true);
        syncMuted(room);
        syncCameras(room);
        return;
      }
      setCanPublish(true);
      try {
        if (!(await ensureMicPermission())) throw new Error('mic-denied');
        check();
        await room.localParticipant.setMicrophoneEnabled(true);
        if (!isCurrent()) {
          await room.localParticipant.setMicrophoneEnabled(false);
          check();
        }
        setIsMuted(false);
      } catch {
        check();
        setIsMuted(true);
        setMicError(
          'No pudimos usar tu micrófono. Entraste como oyente: revisá el permiso de la app en Ajustes.',
        );
      }
      syncMuted(room);
      syncCameras(room);
    },
    [syncMuted, syncCameras, wireRoom],
  );

  const join = useCallback(
    async (channel: VoiceChannelRef) => {
      if (joiningRef.current || leavingRef.current) return;
      if (roomRef.current && activeChannel?.id === channel.id) return; // ya estoy ahi
      joiningRef.current = true;
      const epoch = ++channelJoinEpoch.current;
      const isCurrent = () => channelJoinEpoch.current === epoch;
      pendingChannel.current = channel;
      setError(null);
      setStatus('connecting');
      setActiveChannel(channel);
      // En que paso estamos, para saber DONDE falla (el usuario solo ve un mensaje generico).
      let step: 'permiso' | 'sfu' = 'permiso';

      try {
        // CA3 (cambio de canal): primero salgo localmente del canal anterior. El servidor
        // tambien me desconecta del anterior al emitir el token nuevo (cubre 2 dispositivos).
        if (roomRef.current) await teardown(false);
        if (!isCurrent()) return;
        setStatus('connecting');
        setActiveChannel(channel);

        // 1) Permiso + token. Si no tengo acceso, esto falla con 403 y NO se abre ninguna conexion.
        const access = await voiceApi.join(channel.id);
        if (!isCurrent()) {
          await voiceApi.leave(channel.id).catch(() => undefined);
          return;
        }
        step = 'sfu'; // desde aca el fallo es de la conexion WebRTC con LiveKit

        // 2) Sesion de audio del sistema + conexion WebRTC al SFU con ese token + 3) microfono.
        await connectAudio(access.url, access.token, isCurrent, {
          listenOnly: Boolean(access.timedOutUntil),
        });
        if (!isCurrent()) return;

        setStatus('connected');
      } catch (caught) {
        const cancelled = !isCurrent();
        await teardown();
        if (cancelled) return;
        // Falla en cualquier paso: no dejamos una conexion a medias.
        // Registrar el error REAL: sin esto, un fallo de red o del SFU es imposible de diagnosticar.
        console.error(`[voz] fallo al unirse (paso: ${step})`, caught);
        setError(
          // 403 = no tenes acceso o falta el permiso de conectar: mensaje propio y claro.
          caught instanceof ApiError && caught.status === 403
            ? 'No tenés permiso para conectarte a este canal de voz.'
            : caught instanceof ApiError || step === 'permiso'
              ? getUserErrorMessage(caught, 'No pudimos conectarte al canal de voz.')
              : 'No pudimos conectar con el servidor de audio. Revisá tu conexión e intentá de nuevo.',
        );
      } finally {
        pendingChannel.current = null;
        joiningRef.current = false;
      }
    },
    [activeChannel?.id, connectAudio, teardown],
  );

  const leave = useCallback(async () => {
    leavingRef.current++;
    channelJoinEpoch.current++;
    const wasJoining = joiningRef.current;
    joiningRef.current = true;
    const channelId = pendingChannel.current?.id ?? activeChannel?.id;
    const callId = activeChannel?.callId;
    try {
      await teardown(); // SCRUM-22 CA1: deja de transmitir y recibir audio de inmediato
      if (callId) {
        // Llamada privada: colgar la termina para los dos (o la cancela si todavia suena).
        // Best effort: si falla, al cerrarse mi conexion el webhook de LiveKit la termina igual.
        await callsApi.end(callId).catch(() => undefined);
      } else if (channelId) {
        // Aviso al servidor para garantizar la desconexion aunque el SFU no se haya enterado.
        // Es idempotente y "best effort": si falla, el webhook de LiveKit igual limpia la presencia.
        await voiceApi.leave(channelId).catch(() => undefined);
      }
    } finally {
      leavingRef.current--;
      if (!wasJoining) joiningRef.current = false;
    }
  }, [activeChannel?.id, activeChannel?.callId, teardown]);

  useMembershipEvents({
    onRevoked: (event) => {
      if (pendingChannel.current?.serverId === event.serverId) void leave();
    },
  });

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room || room.localParticipant.permissions?.canPublish === false) return;
    const enable = !room.localParticipant.isMicrophoneEnabled; // si esta mudo, lo activo
    try {
      // Si estaba entrando como oyente porque negó el permiso, al activar se vuelve a pedir.
      if (enable && !(await ensureMicPermission())) throw new Error('mic-denied');
      // SCRUM-23: silenciar mantiene la conexion y la pista, pero deja de transmitir audio.
      await room.localParticipant.setMicrophoneEnabled(enable);
      setIsMuted(!room.localParticipant.isMicrophoneEnabled);
      setMicError(null);
      syncMuted(room);
    } catch {
      setMicError('No pudimos usar tu micrófono. Revisá el permiso de la app en Ajustes.');
    }
  }, [syncMuted]);

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (
      !room ||
      !canShareScreen ||
      sharingRef.current ||
      room.localParticipant.permissions?.canPublish === false
    )
      return;
    sharingRef.current = true;
    const enable = !room.localParticipant.isScreenShareEnabled;
    try {
      // CA1/CA2: publica (o despublica) la pantalla. Android muestra su dialogo de "empezar a
      // grabar o transmitir" y una notificacion mientras dura. Sin audio: react-native-webrtc
      // no captura el sonido del sistema.
      await room.localParticipant.setScreenShareEnabled(enable, { audio: false });
      setScreenError(null);
    } catch (caught) {
      if (!isCaptureCancel(caught)) {
        console.error('[voz] fallo al compartir pantalla', caught);
        setScreenError('No pudimos compartir tu pantalla. Intentá de nuevo.');
      }
    } finally {
      sharingRef.current = false;
      if (roomRef.current === room) syncScreenShares(room);
    }
  }, [canShareScreen, syncScreenShares]);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || cameraRef.current || room.localParticipant.permissions?.canPublish === false)
      return;
    cameraRef.current = true;
    const enable = !room.localParticipant.isCameraEnabled;
    try {
      // Si el usuario niega el permiso de camara, no se enciende; la llamada sigue.
      if (enable && !(await ensureCameraPermission())) throw new Error('camera-denied');
      // CA1/CA2: publica (o despublica) la pista de camara. Solo toca el video: el microfono sigue igual.
      await room.localParticipant.setCameraEnabled(enable);
      setCameraError(null);
    } catch {
      setCameraError('No pudimos usar tu cámara. Revisá el permiso de la app en Ajustes.');
    } finally {
      cameraRef.current = false;
      if (roomRef.current === room) syncCameras(room);
    }
  }, [syncCameras]);

  const closeScreenShare = useCallback((identity: string) => {
    setClosedScreenShares((closed) => ({ ...closed, [identity]: true }));
  }, []);

  const watchScreenShare = useCallback((identity: string) => {
    setClosedScreenShares((closed) => {
      if (!closed[identity]) return closed;
      const rest = { ...closed };
      delete rest[identity];
      return rest;
    });
    setScreenFocus({ identity });
  }, []);

  // ---- Llamadas privadas ----

  /** Pone la sesion de audio de una llamada: activeChannel (para la barra) + activeCall. */
  const enterCall = useCallback(
    (call: VoiceCall, peer: CallPeer, role: ActiveCall['role']) => {
      setActiveChannel({ id: call.id, name: peer.name, serverId: null, callId: call.id });
      setActiveCallBoth({
        id: call.id,
        conversationId: call.conversationId,
        peer,
        role,
        phase: call.status === 'active' ? 'active' : 'ringing',
      });
    },
    [setActiveCallBoth],
  );

  const startCall = useCallback(
    async (conversationId: string, peer: CallPeer, options?: { video?: boolean }) => {
      if (joiningRef.current || activeCallRef.current) return;
      joiningRef.current = true;
      setError(null);
      setCallNotice(null);
      setStatus('connecting');
      let callId: string | null = null;
      try {
        // Ya estoy en un canal de voz: salgo de ahi (igual que al cambiar de canal).
        if (roomRef.current) await teardown();
        setStatus('connecting');
        const started = await callsApi.start(conversationId);
        callId = started.call.id;
        enterCall(started.call, peer, 'caller');
        // Me conecto de entrada: asi quien llamo ya esta en la sala cuando atienden, y si cierra
        // la app mientras suena, el webhook de LiveKit lo detecta y cancela la llamada.
        await connectAudio(started.access.url, started.access.token);
        if (endedCallsRef.current.has(started.call.id)) {
          // El otro rechazo (o vencio) mientras conectaba: no dejo el audio colgado.
          await teardown();
          return;
        }
        setStatus('connected');
        // Videollamada: la camara se enciende apenas conecta. Si el permiso falla, avisa y la llamada sigue.
        if (options?.video) await toggleCamera();
      } catch (caught) {
        console.error('[voz] fallo al iniciar la llamada', caught);
        if (callId) await callsApi.end(callId).catch(() => undefined);
        await teardown();
        // Si el servidor ya la dio por terminada, el aviso del fin ya explica lo que paso.
        if (!callId || !endedCallsRef.current.has(callId)) {
          setError(callErrorMessage(caught, 'No pudimos iniciar la llamada.'));
        }
      } finally {
        joiningRef.current = false;
      }
    },
    [connectAudio, enterCall, teardown, toggleCamera],
  );

  const acceptCall = useCallback(async () => {
    const incoming = incomingCallRef.current;
    if (!incoming || joiningRef.current) return;
    joiningRef.current = true;
    setError(null);
    setCallNotice(null);
    try {
      // Mientras suena la llamada NO se toca el canal de voz: sigo conectado ahi hasta apretar
      // "Atender". Y ni siquiera al apretar: primero el servidor confirma que la llamada sigue
      // viva; si ya terminó (409) o falla, me quedo en mi canal en vez de quedar sin nada.
      const accepted = await callsApi.accept(incoming.id);
      // Recien con la llamada aceptada, atenderla me saca del canal de voz en el que estaba.
      if (roomRef.current) await teardown();
      setStatus('connecting');
      setIncomingBoth(null);
      enterCall(accepted.call, incoming.caller, 'callee');
      await connectAudio(accepted.access.url, accepted.access.token);
      if (endedCallsRef.current.has(incoming.id)) {
        await teardown();
        return;
      }
      setStatus('connected');
    } catch (caught) {
      console.error('[voz] fallo al atender la llamada', caught);
      setIncomingBoth(null);
      // Solo se limpia la sesión si ya era la de la llamada; si el accept falló, el canal
      // de voz en el que estaba sigue intacto.
      if (activeCallRef.current?.id === incoming.id) await teardown();
      setError(callErrorMessage(caught, 'No pudimos atender la llamada.'));
    } finally {
      joiningRef.current = false;
    }
  }, [connectAudio, enterCall, setIncomingBoth, teardown]);

  const rejectCall = useCallback(async () => {
    const incoming = incomingCallRef.current;
    if (!incoming) return;
    setIncomingBoth(null); // el aviso se cierra al instante; el servidor se entera despues
    await callsApi.reject(incoming.id).catch(() => undefined);
  }, [setIncomingBoth]);

  // Señales en tiempo real: el otro atendio, rechazo, corto, o me estan llamando.
  const onIncoming = useCallback(
    (event: CallIncomingEvent) => {
      if (event.calleeId !== user?.id) return;
      setCallNotice(null);
      setIncomingBoth({
        id: event.callId,
        conversationId: event.conversationId,
        caller: { id: event.callerId, ...event.caller },
        expiresAt: event.expiresAt,
      });
    },
    [setIncomingBoth, user?.id],
  );
  const onAccepted = useCallback(
    (event: CallAcceptedEvent) => {
      // Atendio en otro dispositivo mio (o aca): el aviso de llamada entrante se cierra.
      if (incomingCallRef.current?.id === event.callId) setIncomingBoth(null);
      const current = activeCallRef.current;
      if (current?.id === event.callId) setActiveCallBoth({ ...current, phase: 'active' });
    },
    [setActiveCallBoth, setIncomingBoth],
  );
  const onEnded = useCallback(
    (event: CallEndedEvent) => {
      endedCallsRef.current.add(event.callId);
      const incoming = incomingCallRef.current;
      if (incoming?.id === event.callId) {
        setIncomingBoth(null);
        const missed = missedCallNotice(event.reason, incoming.caller.name);
        if (missed) setCallNotice(missed);
      }
      const current = activeCallRef.current;
      if (current?.id === event.callId) {
        // El servidor ya cerro la sala: corto mi lado y aviso por que (CA3/CA4).
        const notice = endNotice(event, user?.id, current.peer.name);
        void teardown().then(() => setCallNotice(notice));
      }
    },
    [setIncomingBoth, teardown, user?.id],
  );
  // Al (re)conectar el socket, o al abrir la app, se repara lo que se pudo perder.
  const onSignalsConnected = useCallback(() => {
    if (joiningRef.current) return;
    void callsApi
      .current()
      .then(async ({ call }) => {
        if (joiningRef.current) return;
        const mine = activeCallRef.current;
        const incoming = incomingCallRef.current;
        if (!call) {
          if (incoming) setIncomingBoth(null);
          if (mine) {
            await teardown();
            setCallNotice('La llamada terminó.');
          }
          return;
        }
        const isCallee = call.calleeId === user?.id;
        if (call.status === 'ringing' && isCallee && !incoming && !mine) {
          setIncomingBoth({
            id: call.id,
            conversationId: call.conversationId,
            caller: { id: call.callerId, ...call.caller },
            expiresAt: call.expiresAt,
          });
        } else if (call.status === 'active' && !mine && !roomRef.current) {
          // App reabierta en plena llamada: vuelvo al audio con un token nuevo.
          joiningRef.current = true;
          try {
            const resumed = await callsApi.access(call.id);
            const peer: CallPeer = isCallee
              ? { id: call.callerId, ...call.caller }
              : { id: call.calleeId, name: 'Llamada privada', avatarUrl: null };
            setStatus('connecting');
            enterCall(resumed.call, peer, isCallee ? 'callee' : 'caller');
            await connectAudio(resumed.access.url, resumed.access.token);
            setStatus('connected');
          } catch {
            await teardown();
          } finally {
            joiningRef.current = false;
          }
        }
      })
      .catch(() => undefined); // sin red: la proxima reconexion lo reintenta
  }, [connectAudio, enterCall, setIncomingBoth, teardown, user?.id]);
  useCallSignals({ onIncoming, onAccepted, onEnded, onConnected: onSignalsConnected });

  // Si nadie contesta y se pierde el aviso del servidor, la llamada entrante se apaga sola.
  useEffect(() => {
    if (!incomingCall) return;
    const remaining = Date.parse(incomingCall.expiresAt) - Date.now();
    const timer = setTimeout(
      () => {
        if (incomingCallRef.current?.id === incomingCall.id) setIncomingBoth(null);
      },
      Math.max(remaining, 0) + 1000,
    );
    return () => clearTimeout(timer);
  }, [incomingCall, setIncomingBoth]);

  // ---- Silenciar a otro participante solo para mi ----
  const toggleLocalMute = useCallback((identity: string) => {
    const room = roomRef.current;
    if (!room || identity === room.localParticipant.identity) return;
    const muted = !locallyMutedRef.current[identity];
    const next = { ...locallyMutedRef.current };
    if (muted) next[identity] = true;
    else delete next[identity];
    locallyMutedRef.current = next;
    setLocallyMuted(next);
    // Solo bajo MI volumen de esa persona: lo que transmite y lo que oyen los demas no cambia.
    // Al reactivar vuelve al volumen que le habia elegido (no al 100%).
    room.remoteParticipants.get(identity)?.setVolume(muted ? 0 : volumeOf(localVolumesRef.current, identity));
  }, []);

  // ---- Volumen de salida de otro participante solo para mi ----
  // Al entrar con otra cuenta se cargan SUS volumenes (y se descarta una lectura vieja).
  useEffect(() => {
    let cancelled = false;
    localVolumesRef.current = {};
    setLocalVolumes({});
    void loadVolumes(user?.id).then((volumes) => {
      if (cancelled) return;
      // Si ya cambie algo mientras se leia, lo nuevo gana.
      const merged = { ...volumes, ...localVolumesRef.current };
      localVolumesRef.current = merged;
      setLocalVolumes(merged);
      const room = roomRef.current;
      if (!room) return;
      for (const [identity, participant] of room.remoteParticipants) {
        if (merged[identity] !== undefined) {
          participant.setVolume(effectiveVolume(merged, locallyMutedRef.current, identity));
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const setLocalVolume = useCallback(
    (identity: string, volume: number) => {
      const room = roomRef.current;
      // A uno mismo no se lo reproduce: no hay volumen que ajustar.
      if (identity === (room?.localParticipant.identity ?? user?.id)) return;
      const next = withVolume(localVolumesRef.current, identity, volume);
      localVolumesRef.current = next;
      setLocalVolumes(next);
      saveVolumes(user?.id, next);
      // Si esta silenciado sigue en 0: el volumen nuevo se aplica al reactivarlo.
      room?.remoteParticipants
        .get(identity)
        ?.setVolume(effectiveVolume(next, locallyMutedRef.current, identity));
    },
    [user?.id],
  );

  // Cerrar sesion (o desmontar la app) corta el audio: no puede quedar una llamada huerfana.
  useEffect(() => {
    if (!user) void teardown();
  }, [user, teardown]);
  useEffect(
    () => () => {
      void teardown();
    },
    [teardown],
  );

  const value = useMemo<VoiceContextValue>(
    () => ({
      status,
      activeChannel,
      isMuted,
      liveMuted,
      speaking,
      error,
      micError,
      canPublish,
      canShareScreen,
      isSharingScreen,
      screenShares,
      liveStreaming,
      screenError,
      closedScreenShares,
      screenFocus,
      join,
      leave,
      toggleMute,
      toggleScreenShare,
      closeScreenShare,
      watchScreenShare,
      isCameraOn,
      cameraShares,
      callParticipants,
      cameraError,
      toggleCamera,
      dismissError: () => setError(null),
      activeCall,
      incomingCall,
      callNotice,
      startCall,
      acceptCall,
      rejectCall,
      dismissCallNotice: () => setCallNotice(null),
      locallyMuted,
      toggleLocalMute,
      localVolumes,
      setLocalVolume,
    }),
    [
      status,
      activeChannel,
      isMuted,
      liveMuted,
      speaking,
      error,
      micError,
      canPublish,
      canShareScreen,
      isSharingScreen,
      screenShares,
      liveStreaming,
      screenError,
      closedScreenShares,
      screenFocus,
      join,
      leave,
      toggleMute,
      toggleScreenShare,
      closeScreenShare,
      watchScreenShare,
      isCameraOn,
      cameraShares,
      callParticipants,
      cameraError,
      toggleCamera,
      activeCall,
      incomingCall,
      callNotice,
      startCall,
      acceptCall,
      rejectCall,
      locallyMuted,
      toggleLocalMute,
      localVolumes,
      setLocalVolume,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}
