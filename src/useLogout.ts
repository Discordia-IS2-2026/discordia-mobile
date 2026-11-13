import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@discordia/core';

import { clearAll as clearPin } from './pin/pinStore';
import { unregisterForPush } from './push/unregisterForPush';

/**
 * Cerrar sesión con confirmación: primero la baja del push, después se borran el PIN
 * y la sesión guardada en SecureStore (SCRUM-48, D1) y por último el logout.
 */
export function useLogout(): () => void {
  const { logout } = useAuth();

  return useCallback(() => {
    Alert.alert('Cerrar sesión', 'Se cierra en todas tus instancias', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        // Primero la baja del push (necesita el token de acceso), después el logout.
        // unregisterForPush nunca rechaza ni tarda más de 3 s. El PIN se borra antes
        // del logout de core, que todavía revoca la sesión en el servidor.
        onPress: async () => {
          await unregisterForPush();
          await clearPin().catch(() => undefined);
          logout();
        },
      },
    ]);
  }, [logout]);
}
