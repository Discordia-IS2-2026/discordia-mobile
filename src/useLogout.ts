import { useCallback } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@discordia/core';

import { unregisterForPush } from './push/unregisterForPush';

/** Cerrar sesión con confirmación: primero la baja del push y después el logout. */
export function useLogout(): () => void {
  const { logout } = useAuth();

  return useCallback(() => {
    Alert.alert('Cerrar sesión', 'Se cierra en todas tus instancias', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        // Primero la baja del push (necesita el token de acceso), después el logout.
        // unregisterForPush nunca rechaza ni tarda más de 3 s.
        onPress: async () => {
          await unregisterForPush();
          logout();
        },
      },
    ]);
  }, [logout]);
}
