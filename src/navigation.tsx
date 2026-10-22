import { createContext, useCallback, useContext, useMemo, useState } from 'react';

import type { Channel, ServerSummary } from '@discordia/core';
import type { PropsWithChildren } from 'react';

/** Pestañas del centro de notificaciones. */
export type NotificationsTab = 'unread' | 'history';

/** Pestañas del editor de un rol (preparado para Permisos y Miembros). */
export type RoleEditorTab = 'permissions' | 'members';

export type Route =
  | { name: 'login' }
  | { name: 'register' }
  | { name: 'forgot' }
  | { name: 'home' }
  | { name: 'server'; server: ServerSummary; key?: number }
  | { name: 'channel'; channel: Channel; server: ServerSummary }
  /** Canal con solo sus ids (historial, push): ChannelLinkScreen resuelve los objetos. */
  | { name: 'channel-link'; serverId: string; channelId: string; back?: Route }
  | { name: 'notifications'; tab?: NotificationsTab }
  | { name: 'message-search'; server: ServerSummary }
  | { name: 'profile' }
  | { name: 'direct-messages' }
  | { name: 'direct-message'; conversationId: string; recipientId?: never }
  | { name: 'direct-message'; recipientId: string; conversationId?: never }
  | { name: 'members'; server: ServerSummary }
  | { name: 'roles'; server: ServerSummary }
  | { name: 'role-editor'; server: ServerSummary; roleId: string; tab?: RoleEditorTab }
  | { name: 'transfers'; serverId?: string; server?: ServerSummary };

interface NavigationValue {
  route: Route;
  go: (route: Route) => void;
}

const NavigationContext = createContext<NavigationValue | null>(null);

export function useNav(): NavigationValue {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useNav must be used within a NavigationProvider');
  }
  return context;
}

export function NavigationProvider({ children }: PropsWithChildren) {
  const [route, setRoute] = useState<Route>({ name: 'login' });

  const go = useCallback((next: Route) => {
    setRoute(next);
  }, []);

  const value = useMemo(() => ({ route, go }), [route, go]);

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}
