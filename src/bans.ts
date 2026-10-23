import {
  ApiError,
  getUserErrorMessage,
  isServerSuspendedError,
} from "@discordia/core";

/** Mismo límite que valida discordia-servers (y que usa BanMemberModal en web). */
export const BAN_REASON_MAX_LENGTH = 512;

export const BANNED_FROM_SERVER_MESSAGE =
  "No podés unirte a este servidor porque estás vetado.";

/** Errores de POST /servers/:id/bans. */
export const banErrorsByStatus: Partial<Record<number, string>> = {
  400: "No podés vetarte a vos mismo.",
  403: "No tenés permiso para vetar miembros de este servidor.",
  404: "El servidor ya no existe.",
  409: "No se puede vetar al propietario del servidor.",
};

/** Errores de DELETE /servers/:id/bans/:userId (el 404 se maneja aparte). */
export const revokeBanErrorsByStatus: Partial<Record<number, string>> = {
  403: "No tenés permiso para levantar vetos en este servidor.",
};

/**
 * Como getUserErrorMessage de core, con mensajes propios por status. Un servidor
 * suspendido también responde 403: ese caso lo resuelve core antes que la tabla.
 */
export function getBanErrorMessage(
  error: unknown,
  fallback: string,
  byStatus: Partial<Record<number, string>> = {},
): string {
  if (!isServerSuspendedError(error) && error instanceof ApiError) {
    const message = byStatus[error.status];
    if (message) return message;
  }
  return getUserErrorMessage(error, fallback);
}

/**
 * Error al unirse con una invitación. discordia-servers responde 403 cuando el
 * usuario está vetado (salvo que el servidor esté suspendido).
 */
export function getJoinErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.status === 403 &&
    !isServerSuspendedError(error)
  ) {
    return BANNED_FROM_SERVER_MESSAGE;
  }
  return getUserErrorMessage(error, "No pudimos unirte al servidor.");
}

export function bannedNotice(serverName: string | undefined): string {
  return serverName
    ? `Fuiste vetado de ${serverName}.`
    : "Fuiste vetado de un servidor.";
}
