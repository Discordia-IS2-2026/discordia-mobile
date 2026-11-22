import { useEffect, useState } from 'react';

/** Cuánto tiene que durar la desconexión del socket para mostrar "Reconectando…". */
export const CONNECTION_NOTICE_DELAY_MS = 1500;

/**
 * true solo si `active` lleva al menos `delayMs` seguido en true; al pasar a false
 * se apaga en el acto. Evita mostrar "Reconectando…" durante el handshake de cada
 * entrada a un chat (mismo criterio que la Web, ver useDelayedFlag de discordia-web).
 */
export function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return;
    }
    const timer = setTimeout(() => setElapsed(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);

  return active && elapsed;
}
