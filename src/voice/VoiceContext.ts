import { createContext } from 'react';

export type VoiceStatus = 'idle' | 'connecting' | 'connected';

/** Canal de voz al que se quiere entrar (alcanza con estos datos de la lista de canales). */
export interface VoiceChannelRef {
  id: string;
  name: string;
  serverId: string | null;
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
  join: (channel: VoiceChannelRef) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => Promise<void>;
  dismissError: () => void;
}

export const VoiceContext = createContext<VoiceContextValue | null>(null);
