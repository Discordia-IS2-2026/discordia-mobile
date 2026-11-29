import { createContext } from 'react';
import type { Participant, Track, TrackPublication } from 'livekit-client';

export type VoiceStatus = 'idle' | 'connecting' | 'connected';

/** Canal de voz al que se quiere entrar (alcanza con estos datos de la lista de canales). */
export interface VoiceChannelRef {
  id: string;
  name: string;
  serverId: string | null;
  /** Llamada privada: id de la llamada. Si esta, `id` es el de la llamada y `name` el del otro. */
  callId?: string;
}

/** El otro usuario de una llamada privada. */
export interface CallPeer {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Llamada privada en la que estoy (sonando o en curso). */
export interface ActiveCall {
  id: string;
  conversationId: string;
  peer: CallPeer;
  /** caller: yo llame | callee: me llamaron y atendi. */
  role: 'caller' | 'callee';
  /** ringing: esperando que atienda | active: ya atendio. */
  phase: 'ringing' | 'active';
}

/** Llamada que me esta sonando y todavia no atendi ni rechace. */
export interface IncomingCall {
  id: string;
  conversationId: string;
  caller: CallPeer;
  expiresAt: string;
}

/** Una pantalla compartida en el canal activo (la mia incluida). */
export interface ScreenShare {
  /** userId de quien comparte. */
  identity: string;
  name: string;
  isLocal: boolean;
  /** Lo que pide <VideoTrack trackRef> de @livekit/react-native para mostrarla. */
  trackRef: { participant: Participant; publication: TrackPublication; source: Track.Source };
}

/** Una camara encendida en el canal activo (la mia incluida, como vista previa). */
export interface CameraShare {
  /** userId de quien tiene la camara encendida. */
  identity: string;
  name: string;
  isLocal: boolean;
  /** Lo que pide <VideoTrack trackRef> de @livekit/react-native para mostrarla. */
  trackRef: { participant: Participant; publication: TrackPublication; source: Track.Source };
}

/** Quien esta en la llamada, con o sin camara (para la cuadricula de video). */
export interface CallParticipant {
  identity: string;
  name: string;
  avatarUrl: string | null;
  isLocal: boolean;
  /** Su camara, si la tiene encendida; null = camara apagada (se ve su avatar). */
  camera: CameraShare | null;
}

export interface VoiceContextValue {
  status: VoiceStatus;
  /** Canal al que estoy conectado (o intentando conectarme). */
  activeChannel: VoiceChannelRef | null;
  /** Mi microfono esta silenciado. */
  isMuted: boolean;
  /** userId -> microfono silenciado, EN VIVO desde el SFU, solo para el canal activo. */
  liveMuted: Record<string, boolean>;
  /** userId -> esta hablando AHORA (lo detecta el SFU), solo para el canal activo. */
  speaking: Record<string, boolean>;
  /** Mensaje de error de conexion/permiso (join rechazado, desconexion forzada, etc.). */
  error: string | null;
  /** El navegador no dejo usar el microfono: se entra como oyente. */
  micError: string | null;
  /**
   * El SFU me deja publicar (microfono, camara, pantalla). false = aislado
   * temporalmente: entre como oyente o me lo revocaron en vivo
   * (ParticipantPermissionsChanged). Al volver a true no se prende nada solo.
   */
  canPublish: boolean;
  /** Puede compartir pantalla: solo Android (iOS necesita una Broadcast Extension). */
  canShareScreen: boolean;
  /** Estoy compartiendo mi pantalla. */
  isSharingScreen: boolean;
  /** Pantallas que se estan compartiendo en el canal activo (con la pista ya recibida). */
  screenShares: ScreenShare[];
  /** userId -> esta compartiendo pantalla, EN VIVO desde el SFU, solo para el canal activo. */
  liveStreaming: Record<string, boolean>;
  /** No se pudo compartir la pantalla (la llamada sigue). */
  screenError: string | null;
  /** userId -> cerre su pantalla (sigue compartiendo, pero no la miro). */
  closedScreenShares: Record<string, boolean>;
  /** Ultimo pedido de mirar una pantalla. Un objeto nuevo en cada pedido, aunque sea la misma. */
  screenFocus: { identity: string } | null;
  join: (channel: VoiceChannelRef) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => Promise<void>;
  /** Empieza o deja de compartir mi pantalla (CA1/CA2). */
  toggleScreenShare: () => Promise<void>;
  /** Deja de mostrar la pantalla de alguien sin salir de la llamada. */
  closeScreenShare: (identity: string) => void;
  /** Vuelve a mostrar (y pone al frente) la pantalla de alguien. */
  watchScreenShare: (identity: string) => void;
  /** Estoy con la camara encendida. */
  isCameraOn: boolean;
  /** Camaras encendidas en el canal activo (con la pista ya recibida). */
  cameraShares: CameraShare[];
  /** No se pudo encender la camara (la llamada sigue). */
  cameraError: string | null;
  /** Todos los de la llamada (yo incluido), para la cuadricula de video. */
  callParticipants: CallParticipant[];
  /** Prende o apaga mi camara (CA1/CA2). No toca el microfono. */
  toggleCamera: () => Promise<void>;
  dismissError: () => void;

  // ---- Llamadas privadas (1 a 1) ----
  /** La llamada privada en la que estoy, o null. */
  activeCall: ActiveCall | null;
  /** Llamada entrante sin responder, o null. */
  incomingCall: IncomingCall | null;
  /** Aviso del final de una llamada ("rechazo la llamada", "no respondio"...). No es un error. */
  callNotice: string | null;
  /** Inicia una llamada al otro usuario de una conversacion directa. */
  /** `video: true` es una videollamada: se inicia la llamada y se enciende la cámara apenas conecta. */
  startCall: (
    conversationId: string,
    peer: CallPeer,
    options?: { video?: boolean },
  ) => Promise<void>;
  /** Atiende la llamada entrante: se conecta al audio. */
  acceptCall: () => Promise<void>;
  /** Rechaza la llamada entrante. */
  rejectCall: () => Promise<void>;
  dismissCallNotice: () => void;

  // ---- Silenciar a otro participante SOLO para mi ----
  /** userId -> lo silencie localmente (no lo oigo; los demas lo siguen oyendo igual). */
  locallyMuted: Record<string, boolean>;
  /** Silencia o reactiva localmente a otro participante. No toca lo que oyen ni reciben los demas. */
  toggleLocalMute: (identity: string) => void;

  // ---- Volumen de salida de cada participante SOLO para mi (usuarios y bot de musica) ----
  /** userId -> volumen de 0 a 1. Quien no esta, suena al 100%. Se recuerda entre sesiones. */
  localVolumes: Record<string, number>;
  /** Cambia cuanto oigo a otro participante (0 a 1). No toca lo que oyen los demas. */
  setLocalVolume: (identity: string, volume: number) => void;
}

export const VoiceContext = createContext<VoiceContextValue | null>(null);
