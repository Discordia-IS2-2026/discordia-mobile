import {
  ApiError,
  getUserErrorMessage,
  isServerSuspendedError,
} from "@discordia/core";

/** Errores de GET /servers/:id/word-filter. */
export const loadWordFilterErrorsByStatus: Partial<Record<number, string>> = {
  403: "No tenés permiso para ver las palabras prohibidas de este servidor.",
  404: "El servidor ya no existe.",
};

/** Errores de PUT /servers/:id/word-filter. */
export const saveWordFilterErrorsByStatus: Partial<Record<number, string>> = {
  400: "Alguna palabra no es válida: tiene que ser una sola palabra de letras o números.",
  403: "No tenés permiso para cambiar las palabras prohibidas de este servidor.",
  404: "El servidor ya no existe.",
};

/**
 * Como getUserErrorMessage de core, con mensajes propios por status. Un servidor
 * suspendido también responde 403: ese caso lo resuelve core antes que la tabla.
 */
export function getWordFilterErrorMessage(
  error: unknown,
  fallback: string,
  byStatus: Partial<Record<number, string>>,
): string {
  if (!isServerSuspendedError(error) && error instanceof ApiError) {
    const message = byStatus[error.status];
    if (message) return message;
  }
  return getUserErrorMessage(error, fallback);
}
