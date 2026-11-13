import { Alert } from "react-native";

import { useMembershipEvents } from "@discordia/core";

import { bannedNotice } from "./bans";
import { routeServerId, useNav } from "./navigation";
import type { Route } from "./navigation";
import { useVoice } from "./voice/useVoice";
import { useServers } from "./servers";

function routeServerName(route: Route): string | undefined {
  return "server" in route ? route.server?.name : undefined;
}

/**
 * Al usuario actual se le cerró la membresía de un servidor (lo vetaron, o salió
 * desde otro dispositivo). Llega por el socket de notificaciones (membership.revoked).
 *
 * - Si está en una pantalla de ese servidor, vuelve al inicio (que vuelve a pedir
 *   la lista de servidores al montarse).
 * - Si está en una llamada de voz de ese servidor, la corta.
 * - Si fue un veto, lo avisa.
 *
 * No renderiza nada: va una sola vez, adentro de la navegación y de VoiceProvider.
 */
export function MembershipRevocationWatcher() {
  const { route, exitRevokedServer } = useNav();
  const { activeChannel, leave } = useVoice();
  const { removeServer } = useServers();

  useMembershipEvents({
    onRevoked: (event) => {
      removeServer(event.serverId);
      const isCurrentServer = routeServerId(route) === event.serverId;
      const serverName = isCurrentServer ? routeServerName(route) : undefined;

      if (activeChannel?.serverId === event.serverId) void leave();
      if (isCurrentServer) exitRevokedServer();
      if (event.reason === "BANNED") {
        Alert.alert("Te vetaron", bannedNotice(serverName));
      }
      if (event.reason === "KICKED") {
        Alert.alert(
          "Te expulsaron",
          `Perdiste acceso${serverName ? ` a ${serverName}` : " al servidor"}. Podés volver con una nueva invitación.`,
        );
      }
    },
  });

  return null;
}
