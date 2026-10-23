import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** La app está en primer plano (no en segundo plano ni en una transición). */
export const isAppActive = (): boolean => AppState.currentState === 'active';

/** Re-renderiza al pasar entre primer y segundo plano. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(isAppActive);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  return active;
}

/**
 * Espera antes de marcar leído (canal o DM), para no mandar un ack por cada
 * mensaje de una ráfaga. Mismo valor que ACK_DEBOUNCE_MS de la web.
 */
export const ACK_DEBOUNCE_MS = 500;
