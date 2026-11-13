import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import {
  applyServerUpdate,
  getUserErrorMessage,
  serverUpdateFrom,
  serversApi,
  useAuth,
  useServerUpdates,
} from '@discordia/core';
import type { Server, ServerSummary } from '@discordia/core';

interface ServersValue {
  servers: ServerSummary[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** Saca un servidor de la lista sin esperar a recargar (por ejemplo, al perder la membresía). */
  removeServer: (serverId: string) => void;
  /** Aplica la respuesta del PATCH (nombre, ícono, banner) sin esperar el evento en vivo. */
  updateServer: (server: Server) => void;
}

const ServersContext = createContext<ServersValue>({
  servers: [],
  loading: false,
  error: null,
  reload: async () => undefined,
  removeServer: () => undefined,
  updateServer: () => undefined,
});

/** Lista de servidores compartida por el rail y las pantallas. */
export function ServersProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // server.updated del socket de notificaciones: el rail, Inicio y la cabecera del
  // servidor muestran el nombre, el ícono y el banner nuevos en el acto.
  useServerUpdates(setServers);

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

  const removeServer = useCallback((serverId: string) => {
    setServers((current) => current.filter((server) => server.id !== serverId));
  }, []);

  const updateServer = useCallback((server: Server) => {
    setServers((current) => applyServerUpdate(current, serverUpdateFrom(server)));
  }, []);

  const value = useMemo(
    () => ({ servers, loading, error, reload, removeServer, updateServer }),
    [servers, loading, error, reload, removeServer, updateServer],
  );

  return <ServersContext.Provider value={value}>{children}</ServersContext.Provider>;
}

export function useServers(): ServersValue {
  return useContext(ServersContext);
}
