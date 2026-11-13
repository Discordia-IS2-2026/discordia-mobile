import { useCallback, useContext, useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';
import { NotificationEventsContext, useAuth, useMembershipEvents } from '@discordia/core';
import { bannedNotice } from './bans';
import { routeServerIds, useNav } from './navigation';
import type { Route } from './navigation';
import { useVoice } from './voice/useVoice';
import { useServers } from './servers';

function routeServerName(route: Route, serverId: string): string | undefined {
  if ('server' in route && route.server?.id === serverId) return route.server.name;
  return 'back' in route && route.back ? routeServerName(route.back, serverId) : undefined;
}

/** Socket invalidations + authoritative foreground/reconnect recovery, including back routes. */
export function MembershipRevocationWatcher() {
  const { user } = useAuth();
  const nav = useNav();
  const voice = useVoice();
  const servers = useServers();
  const { subscribe } = useContext(NotificationEventsContext);
  const latest = useRef({ nav, voice, servers, actor: user?.id });
  latest.current = { nav, voice, servers, actor: user?.id };
  const names = useRef(new Map<string, string>());
  servers.servers.forEach((server) => names.current.set(server.id, server.name));
  const sequence = useRef(0);

  const revoke = useCallback((serverId: string, reason?: string) => {
    const { nav: currentNav, voice: currentVoice, servers: currentServers } = latest.current;
    const name = routeServerName(currentNav.route, serverId) ?? names.current.get(serverId);
    const relevant =
      routeServerIds(currentNav.route).includes(serverId) ||
      currentVoice.activeChannel?.serverId === serverId;
    currentServers.removeServer(serverId);
    currentNav.exitRevokedServer(serverId);
    if (currentVoice.activeChannel?.serverId === serverId) void currentVoice.leave();
    if (reason === 'BANNED') Alert.alert('Te vetaron', bannedNotice(name));
    else if (reason === 'KICKED')
      Alert.alert(
        'Te expulsaron',
        `Perdiste acceso${name ? ` a ${name}` : ' al servidor'}. Podés volver con una nueva invitación.`,
      );
    else if (!reason && relevant)
      Alert.alert(
        'Acceso al servidor actualizado',
        `Ya no tenés acceso${name ? ` a ${name}` : ' a este servidor'}.`,
      );
  }, []);

  const revalidate = useCallback(async () => {
    const ticket = ++sequence.current;
    const before = latest.current;
    const actor = before.actor;
    if (!actor) return;
    const ids = new Set([
      ...before.servers.servers.map((server) => server.id),
      ...routeServerIds(before.nav.route),
    ]);
    if (before.voice.activeChannel?.serverId) ids.add(before.voice.activeChannel.serverId);
    const list = await before.servers.reload();
    if (!list || ticket !== sequence.current || latest.current.actor !== actor) return;
    const visible = new Set(list.map((server) => server.id));
    list.forEach((server) => {
      names.current.set(server.id, server.name);
      latest.current.nav.restoreServerAccess(server.id);
    });
    ids.forEach((id) => {
      if (!visible.has(id)) revoke(id);
    });
  }, [revoke]);

  useEffect(() => {
    void revalidate();
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void revalidate();
    });
    const unsubscribe = subscribe({ onConnect: () => void revalidate() });
    return () => {
      sequence.current++;
      foreground.remove();
      unsubscribe();
    };
  }, [user?.id, revalidate, subscribe]);

  useMembershipEvents({
    onRevoked: (event) => {
      sequence.current++;
      revoke(event.serverId, event.reason);
    },
    onMemberAdded: (event) => {
      if (event.userId === latest.current.actor) {
        latest.current.nav.restoreServerAccess(event.serverId);
        void revalidate();
      }
    },
  });
  return null;
}
