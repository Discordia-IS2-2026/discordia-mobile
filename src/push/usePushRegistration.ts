import { useEffect } from 'react';

import { registerForPush } from './registerForPush';

/**
 * Registra el teléfono para push una vez por usuario (login o sesión restaurada) y
 * deja de escuchar cambios de token al cambiar de usuario o cerrar sesión. La baja
 * en el back la hace el logout (unregisterForPush), antes de perder el token.
 */
export function usePushRegistration(userId: string | null): void {
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let stop: () => void = () => undefined;
    void registerForPush().then((unsubscribe) => {
      if (cancelled) unsubscribe();
      else stop = unsubscribe;
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [userId]);
}
