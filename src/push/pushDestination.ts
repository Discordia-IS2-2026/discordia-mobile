import type { Route } from '../navigation';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/**
 * A dónde lleva tocar un push, según su `data` (discordia-notifications, payload de
 * Expo): una mención o un mensaje de un canal con nivel "Todos" abren su canal por
 * ids (ChannelLinkScreen resuelve servidor y canal), y un DM o una llamada privada
 * entrante abren la conversación (al abrirse la app, voice vuelve a avisar la llamada si
 * todavía suena). Cualquier otra cosa se ignora (null).
 */
export function pushDestination(data: unknown): Route | null {
  if (typeof data !== 'object' || data === null) return null;
  const { type, serverId, channelId, conversationId } = data as Record<string, unknown>;
  if ((type === 'mention' || type === 'message') && isId(serverId) && isId(channelId)) {
    return { name: 'channel-link', serverId, channelId };
  }
  if ((type === 'dm' || type === 'call') && isId(conversationId)) {
    return { name: 'direct-message', conversationId };
  }
  return null;
}
