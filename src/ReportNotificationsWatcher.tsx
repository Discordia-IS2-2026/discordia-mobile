import { Alert } from "react-native";

import { useMembershipEvents } from "@discordia/core";

import { useNav } from "./navigation";
import { useServers } from "./servers";

/**
 * Aviso en vivo de un reporte nuevo (report.created). Solo les llega a los
 * moderadores conectados, por el socket de notificaciones. "Revisar" abre la
 * pantalla de reportes de ese servidor; si ya está ahí, la lista se actualiza sola.
 *
 * No renderiza nada: va una sola vez, adentro de la navegación y de ServersProvider.
 */
export function ReportNotificationsWatcher() {
  const { route, go } = useNav();
  const { servers } = useServers();

  useMembershipEvents({
    onReportCreated: (event) => {
      const server = servers.find((item) => item.id === event.serverId);
      if (!server) return;
      if (route.name === "reports" && route.server.id === server.id) return;
      Alert.alert(
        "Nuevo reporte",
        `${event.targetType === "MESSAGE" ? "Reportaron un mensaje" : "Reportaron a un miembro"} en ${server.name}.`,
        [
          { text: "Después", style: "cancel" },
          { text: "Revisar", onPress: () => go({ name: "reports", server }) },
        ],
      );
    },
  });

  return null;
}
