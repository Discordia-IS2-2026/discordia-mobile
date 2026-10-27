import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import { AudioSession } from '@livekit/react-native';
// Solo TIPOS en el import estatico: livekit-client se carga recien al unirse (import()
// dinamico en join), y para entonces index.ts ya corrio registerGlobals().
import type * as LiveKit from 'livekit-client';
import type { Participant, Room } from 'livekit-client';

import { ApiError, getUserErrorMessage, useAuth, voiceApi } from '@discordia/core';

import { ensureCameraPermission } from './cameraPermission';
import { ensureMicPermission } from './micPermission';
import { VoiceContext } from './VoiceContext';
import type { CallParticipant, CameraShare, ScreenShare, VoiceChannelRef, VoiceContextValue, VoiceStatus } from './VoiceContext';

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
  // Android captura con MediaProjection + un servicio en primer plano (app.json). iOS
  // necesitaria una Broadcast Upload Extension: por ahora solo mira.
  const canShareScreen = Platform.OS === 'android';

  // La Room no vive en el estado de React: es un objeto mutable con sus propios eventos.
  const roomRef = useRef<Room | null>(null);
  // Sesion de audio del sistema abierta (hay que cerrarla al salir).
  const audioSessionRef = useRef(false);
  // Evita dos "unirse" simultaneos (doble toque mientras conecta).
  const joiningRef = useRef(false);
  // Evita pedir dos veces el permiso de captura (doble toque mientras Android pregunta).
  const sharingRef = useRef(false);
  // Evita dos pedidos de camara seguidos (doble toque mientras Android pregunta).
  const cameraRef = useRef(false);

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
      const live = publication && !publication.isMuted && publication.videoTrack ? publication : undefined;
      const name = participant.name || 'Usuario';
      people.push({
        identity: participant.identity,
        name,
        avatarUrl: avatarFromMetadata(participant.metadata),
        isLocal,
        camera: live
          ? { identity: participant.identity, name, isLocal, trackRef: { participant, publication: live, source: CAMERA_SOURCE } }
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
  const teardown = useCallback(async () => {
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
        syncMuted(room);
        syncScreenShares(room);
        syncCameras(room);
      };
      room.on(RoomEvent.TrackMuted, refresh);
      room.on(RoomEvent.TrackUnmuted, refresh);
      room.on(RoomEvent.TrackPublished, refresh);
      room.on(RoomEvent.TrackUnpublished, refresh);
      room.on(RoomEvent.TrackSubscribed, refresh);
      room.on(RoomEvent.TrackUnsubscribed, refresh);
      room.on(RoomEvent.LocalTrackPublished, refresh);
      room.on(RoomEvent.LocalTrackUnpublished, refresh);
      room.on(RoomEvent.ParticipantConnected, refresh);
      room.on(RoomEvent.ParticipantDisconnected, refresh);

      // Quien esta hablando ahora (el aro verde). Lo calcula el SFU por nivel de audio y
      // llega en cada cambio con la lista completa de hablantes activos (yo incluido).
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Array<{ identity: string }>) => {
        const next: Record<string, boolean> = {};
        speakers.forEach((participant) => {
          next[participant.identity] = true;
        });
        setSpeaking(next);
      });

      // Desconexion NO iniciada por mi: otro dispositivo me movio de canal (CA3), me
      // banearon/expulsaron, se borro el canal o se cayo la red.
      room.on(RoomEvent.Disconnected, (reason?: unknown) => {
        if (roomRef.current !== room) return; // ya lo cerre yo (leave/cambio de canal)
        void teardown().then(() => {
          if (reason !== DisconnectReason.CLIENT_INITIATED) {
            setError('Se cortó tu conexión al canal de voz.');
          }
        });
      });
    },
    [syncMuted, syncScreenShares, syncCameras, teardown],
  );

  const join = useCallback(
    async (channel: VoiceChannelRef) => {
      if (joiningRef.current) return;
      if (roomRef.current && activeChannel?.id === channel.id) return; // ya estoy ahi
      joiningRef.current = true;
      setError(null);
      setStatus('connecting');
      setActiveChannel(channel);
      // En que paso estamos, para saber DONDE falla (el usuario solo ve un mensaje generico).
      let step: 'permiso' | 'sfu' = 'permiso';

      try {
        // CA3 (cambio de canal): primero salgo localmente del canal anterior. El servidor
        // tambien me desconecta del anterior al emitir el token nuevo (cubre 2 dispositivos).
        if (roomRef.current) await teardown();
        setStatus('connecting');
        setActiveChannel(channel);

        // 1) Permiso + token. Si no tengo acceso, esto falla con 403 y NO se abre ninguna conexion.
        const access = await voiceApi.join(channel.id);
        step = 'sfu'; // desde aca el fallo es de la conexion WebRTC con LiveKit

        // 2) Sesion de audio del sistema + conexion WebRTC al SFU con ese token.
        await AudioSession.startAudioSession();
        audioSessionRef.current = true;
        const lk = await import('livekit-client'); // carga diferida (ver comentario arriba)
        const room = new lk.Room();
        roomRef.current = room;
        wireRoom(room, lk);
        await room.connect(access.url, access.token);

        // 3) Microfono. Si el usuario lo niega, igual entra como OYENTE (silenciado).
        try {
          if (!(await ensureMicPermission())) throw new Error('mic-denied');
          await room.localParticipant.setMicrophoneEnabled(true);
          setIsMuted(false);
        } catch {
          setIsMuted(true);
          setMicError('No pudimos usar tu micrófono. Entraste como oyente: revisá el permiso de la app en Ajustes.');
        }

        syncMuted(room);
        setStatus('connected');
      } catch (caught) {
        // Falla en cualquier paso: no dejamos una conexion a medias.
        // Registrar el error REAL: sin esto, un fallo de red o del SFU es imposible de diagnosticar.
        console.error(`[voz] fallo al unirse (paso: ${step})`, caught);
        await teardown();
        setError(
          // 403 = no tenes acceso o falta el permiso de conectar: mensaje propio y claro.
          caught instanceof ApiError && caught.status === 403
            ? 'No tenés permiso para conectarte a este canal de voz.'
            : caught instanceof ApiError || step === 'permiso'
              ? getUserErrorMessage(caught, 'No pudimos conectarte al canal de voz.')
              : 'No pudimos conectar con el servidor de audio. Revisá tu conexión e intentá de nuevo.',
        );
      } finally {
        joiningRef.current = false;
      }
    },
    [activeChannel?.id, syncMuted, teardown, wireRoom],
  );

  const leave = useCallback(async () => {
    const channelId = activeChannel?.id;
    await teardown(); // SCRUM-22 CA1: deja de transmitir y recibir audio de inmediato
    if (channelId) {
      // Aviso al servidor para garantizar la desconexion aunque el SFU no se haya enterado.
      // Es idempotente y "best effort": si falla, el webhook de LiveKit igual limpia la presencia.
      await voiceApi.leave(channelId).catch(() => undefined);
    }
  }, [activeChannel?.id, teardown]);

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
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
    if (!room || !canShareScreen || sharingRef.current) return;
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
    if (!room || cameraRef.current) return;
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

  // Cerrar sesion (o desmontar la app) corta el audio: no puede quedar una llamada huerfana.
  useEffect(() => {
    if (!user && roomRef.current) void teardown();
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
    }),
    [
      status,
      activeChannel,
      isMuted,
      liveMuted,
      speaking,
      error,
      micError,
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
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}
