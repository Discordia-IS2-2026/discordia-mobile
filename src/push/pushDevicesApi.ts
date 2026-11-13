import { apiClient, getAuthHeaders } from '@discordia/core';

/** Plataformas que acepta el back; mobile hoy solo registra 'android'. */
export type PushPlatform = 'android' | 'ios';

/**
 * Dispositivos de Expo Push en discordia-notifications, a través del gateway
 * (/push/devices). Con el apiClient de core: hereda el Bearer y el refresh.
 */
export const pushDevicesApi = {
  /** Upsert por token: si el teléfono era de otro usuario, pasa a este. 204. */
  register: (token: string, platform: PushPlatform) =>
    apiClient.post<void>('/push/devices', { token, platform }, { headers: getAuthHeaders() }),

  /** Borra el dispositivo si es del usuario. Idempotente: 204 aunque no existiera. */
  unregister: (token: string, signal?: AbortSignal) =>
    apiClient.delete<void>('/push/devices', {
      body: { token },
      headers: getAuthHeaders(),
      signal,
    }),
};
