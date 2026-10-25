import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { getUserErrorMessage, serversApi, useAuth } from '@discordia/core';
import type { ServerSummary } from '@discordia/core';

interface ServersValue {
  servers: ServerSummary[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

const ServersContext = createContext<ServersValue>({
  servers: [],
  loading: false,
  error: null,
  reload: async () => undefined,
});

/** Lista de servidores compartida por el rail y las pantallas. */
export function ServersProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) {
      setServers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await serversApi.list();
      setServers(list);
      setError(null);
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos cargar tus servidores.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo(
    () => ({ servers, loading, error, reload }),
    [servers, loading, error, reload],
  );

  return <ServersContext.Provider value={value}>{children}</ServersContext.Provider>;
}

export function useServers(): ServersValue {
  return useContext(ServersContext);
}
