import { useEffect, useState } from 'react';

import { serversApi } from '@discordia/core';

/**
 * Nombres de canales por id, con un listChannels por servidor que haga falta
 * (como useChannelNames de discordia-web). Devuelve undefined mientras un
 * nombre no llegó (o si falló el pedido): el caller muestra un genérico.
 */
export function useChannelNames(
  wanted: ReadonlyArray<{ serverId: string; channelId: string }>,
): (channelId: string) => string | undefined {
  const [names, setNames] = useState<Record<string, string>>({});

  // Uno por servidor con algún canal sin nombre.
  const missingServerIds = [
    ...new Set(
      wanted.filter(({ channelId }) => !(channelId in names)).map(({ serverId }) => serverId),
    ),
  ].join(',');

  useEffect(() => {
    if (!missingServerIds) return;
    const controller = new AbortController();
    for (const serverId of missingServerIds.split(',')) {
      serversApi
        .listChannels(serverId, controller.signal)
        .then((loaded) =>
          setNames((current) => {
            const next = { ...current };
            for (const channel of loaded) next[channel.id] = channel.name;
            return next;
          }),
        )
        .catch(() => {
          // Sin el nombre se muestra un genérico: el tap sigue funcionando.
        });
    }
    return () => controller.abort();
  }, [missingServerIds]);

  return (channelId) => names[channelId];
}
