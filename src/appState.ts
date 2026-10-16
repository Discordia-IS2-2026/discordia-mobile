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
