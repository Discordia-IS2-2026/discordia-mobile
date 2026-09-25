import { createContext, useCallback, useContext, useMemo, useState } from 'react';

import type { Channel, ServerSummary } from '@discordia/core';
import type { PropsWithChildren } from 'react';

export type Route =
  | { name: 'login' }
  | { name: 'home' }
  | { name: 'server'; server: ServerSummary }
  | { name: 'channel'; channel: Channel; server: ServerSummary };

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