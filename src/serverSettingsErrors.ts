// Mismos textos que discordia-web (src/components/serverSettingsErrors.ts): si cambian
// allá, cambiarlos acá.
import {
  ApiError,
  MediaUploadRejectedError,
  getUserErrorMessage,
  isServerSuspendedError,
} from '@discordia/core';

import type { ServerImageField } from './serverImages';

export type { ServerImageField };

/** Reglas de media (JPEG, PNG o WebP de hasta 5 MB), en palabras, por imagen. */
export const SERVER_IMAGE_RULE_MESSAGES: Record<ServerImageField, string> = {
  iconUrl: 'El ícono tiene que ser una imagen JPEG, PNG o WebP de hasta 5 MB.',
  bannerUrl: 'El banner tiene que ser una imagen JPEG, PNG o WebP de hasta 5 MB.',
};

export const SERVER_IMAGE_PROCESS_FAILED_MESSAGE = 'No pudimos procesar la imagen. Probá con otra.';
export const SERVER_IMAGE_PERMISSION_MESSAGE =
  'Necesitamos acceso a tus fotos para elegir una imagen.';

export const SERVER_SETTINGS_FORBIDDEN_MESSAGE = 'No tenés permisos para editar este servidor.';
export const SERVER_SETTINGS_RETRY_MESSAGE =
  'No pudimos guardar los cambios. Revisá tu conexión e intentá de nuevo.';
export const SERVER_SETTINGS_INVALID_MESSAGE =
  'No pudimos guardar los cambios. Revisá los datos e intentá de nuevo.';

/** `detail` de los 400 de PATCH /servers/{id} (discordia-servers) → texto para el usuario. */
const serverSettingsErrorMessages: Record<string, string> = {
  'name must contain between 1 and 100 characters':
    'El nombre tiene que tener entre 1 y 100 caracteres.',
  'body must contain name, iconUrl or bannerUrl and no unknown fields':
    'No hay cambios para guardar.',
  'iconUrl must be a non-empty string or null': 'El ícono no es válido. Elegí la imagen de nuevo.',
  'bannerUrl must be a non-empty string or null':
    'El banner no es válido. Elegí la imagen de nuevo.',
};

// El detail de "no es de media" incluye la base de media de cada entorno: va por prefijo.
const notFromMediaMessages: [prefix: string, message: string][] = [
  [
    'iconUrl must be a URL from the Discordia media service',
    'El ícono tiene que subirse desde Discordia. Elegí la imagen de nuevo.',
  ],
  [
    'bannerUrl must be a URL from the Discordia media service',
    'El banner tiene que subirse desde Discordia. Elegí la imagen de nuevo.',
  ],
];

function translateBadRequest(detail: unknown): string {
  if (typeof detail !== 'string') return SERVER_SETTINGS_INVALID_MESSAGE;
  return (
    serverSettingsErrorMessages[detail] ??
    notFromMediaMessages.find(([prefix]) => detail.startsWith(prefix))?.[1] ??
    SERVER_SETTINGS_INVALID_MESSAGE
  );
}

export interface ServerSettingsError {
  message: string;
  /** Red o 5xx: se ofrece "Reintentar" con el mismo borrador. */
  retryable: boolean;
}

/**
 * Error al guardar "Información del servidor". `uploading` es la imagen que se estaba
 * subiendo cuando falló: un 422 de media (o el rechazo previo en el cliente) se
 * explica con sus reglas, sin mostrar el purpose crudo.
 */
export function describeServerSettingsError(
  error: unknown,
  uploading: ServerImageField | null,
): ServerSettingsError {
  if (error instanceof MediaUploadRejectedError && uploading) {
    return { message: SERVER_IMAGE_RULE_MESSAGES[uploading], retryable: false };
  }
  if (error instanceof ApiError) {
    if (isServerSuspendedError(error)) {
      return {
        message: getUserErrorMessage(error, SERVER_SETTINGS_FORBIDDEN_MESSAGE),
        retryable: false,
      };
    }
    if (error.status === 403) {
      return { message: SERVER_SETTINGS_FORBIDDEN_MESSAGE, retryable: false };
    }
    if (error.status === 422 && uploading) {
      return { message: SERVER_IMAGE_RULE_MESSAGES[uploading], retryable: false };
    }
    if (error.status === 400) {
      return { message: translateBadRequest(error.body?.detail), retryable: false };
    }
    if (error.status >= 500) return { message: SERVER_SETTINGS_RETRY_MESSAGE, retryable: true };
    return {
      message: getUserErrorMessage(error, 'No pudimos guardar los cambios.'),
      retryable: false,
    };
  }
  // fetch sin respuesta (red) o el PUT al almacenamiento que falló.
  return { message: SERVER_SETTINGS_RETRY_MESSAGE, retryable: true };
}
