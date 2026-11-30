import { ApiError, getThreadCached, getUserErrorMessage, serversApi } from '@discordia/core';
import type { Channel, ServerSummary } from '@discordia/core';

/**
 * Resultado de abrir un canal con solo sus ids (historial de notificaciones y,
 * más adelante, el tap en un push). Los errores ya traen el texto para el
 * usuario y qué se puede hacer:
 * - `server`: no está entre tus servidores (te fuiste, te echaron o se borró);
 * - `suspended`: el staff lo suspendió, no se puede entrar;
 * - `channel`: el servidor sí, pero el canal ya no (o no lo podés ver);
 * - `network`: no se pudo consultar; se puede reintentar.
 */
export type ChannelLinkResult =
  /** `parent`: el canal es un hilo (no está en la lista) y este es su canal padre. */
  | { ok: true; server: ServerSummary; channel: Channel; parent?: Channel }
  | {
      ok: false;
      reason: 'server' | 'suspended' | 'channel' | 'network';
      message: string;
      /** El servidor, si se encontró: permite ir a su lista de canales. */
      server?: ServerSummary;
    };

/** 403/404 de los canales: el canal (o el acceso) ya no existe, no es un fallo de red. */
const isGone = (error: unknown) =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

export async function resolveChannelLink(
  serverId: string,
  channelId: string,
  signal?: AbortSignal,
): Promise<ChannelLinkResult> {
  let server: ServerSummary | undefined;
  try {
    server = (await serversApi.list(signal)).find((candidate) => candidate.id === serverId);
  } catch (error) {
    return {
      ok: false,
      reason: 'network',
      message: getUserErrorMessage(error, 'No pudimos cargar tus servidores.'),
    };
  }
  if (!server) {
    return {
      ok: false,
      reason: 'server',
      message: 'Ya no estás en este servidor o fue eliminado.',
    };
  }
  if (server.status === 'suspended') {
    return {
      ok: false,
      reason: 'suspended',
      message: `${server.name} está suspendido por el staff de Discordia.`,
      server,
    };
  }

  let channels: Channel[];
  try {
    channels = await serversApi.listChannels(serverId, signal);
  } catch (error) {
    if (isGone(error)) {
      return { ok: false, reason: 'channel', message: 'Este canal ya no existe o no tenés acceso.', server };
    }
    return {
      ok: false,
      reason: 'network',
      message: getUserErrorMessage(error, 'No pudimos cargar los canales.'),
      server,
    };
  }
  const channel = channels.find((candidate) => candidate.id === channelId);
  if (channel) return { ok: true, server, channel };

  // Los hilos no están en la lista: getThread (fresco, para abrirlo con sus datos al
  // día) y su canal padre, que sí tiene que estar.
  const thread = await getThreadCached(serverId, channelId, { refresh: true });
  const parent = thread && channels.find((candidate) => candidate.id === thread.parentChannelId);
  if (thread && parent) return { ok: true, server, channel: thread, parent };
  return { ok: false, reason: 'channel', message: 'Este canal ya no existe o no tenés acceso.', server };
}
