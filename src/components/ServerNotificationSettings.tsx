import type { AccessibilityActionEvent } from "react-native";
import { Pressable, StyleSheet, Text } from "react-native";
import { useNotificationSettings } from "@discordia/core";

import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { NotificationSettingsOptions } from "./NotificationSettingsOptions";

/**
 * Silenciar el servidor y su nivel de notificaciones (lo heredan sus canales).
 * Es la misma sección en Ajustes del servidor y en la hoja del long press.
 */
export function ServerNotificationSettings({ serverId }: { serverId: string }) {
  const { serverSetting, updateServer } = useNotificationSettings();
  return (
    <NotificationSettingsOptions
      muteLabel="Silenciar servidor"
      muteHint="No te avisa de nada en este servidor hasta que lo vuelvas a activar"
      levelHints={{
        none: "Sin avisos, salvo en los canales que configures aparte",
      }}
      setting={serverSetting(serverId) ?? { level: null, muted: false }}
      onChange={(setting) => updateServer(serverId, setting)}
    />
  );
}

/** Lo que abre mantener apretado un servidor: como "Opciones de" un canal. */
export function ServerNotificationsSheet({
  server,
  onClose,
}: {
  server: { id: string; name: string };
  onClose: () => void;
}) {
  return (
    <ActionSheet title={`Opciones de ${server.name}`} visible onClose={onClose}>
      <ServerNotificationSettings serverId={server.id} />
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={styles.closeButton}
      >
        <Text style={styles.closeText}>Cerrar</Text>
      </Pressable>
    </ActionSheet>
  );
}

/**
 * Props de un Pressable que abre las opciones del servidor con long press: el
 * gesto y la acción equivalente para TalkBack (como las filas de canales). Si el
 * long press se dispara, el Pressable no llama a onPress al soltar.
 */
export function serverOptionsPressProps(open: () => void) {
  return {
    onLongPress: open,
    accessibilityHint: "Mantené presionado para abrir las opciones del servidor",
    accessibilityActions: [
      { name: "longpress", label: "Opciones del servidor" },
    ],
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === "longpress") open();
    },
  };
}

const styles = StyleSheet.create({
  // Igual que "Cerrar" en las opciones del canal.
  closeButton: {
    minWidth: 96,
    minHeight: 48,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    marginTop: spacing.lg,
  },
  closeText: {
    color: colors.textMuted,
    fontWeight: "700",
  },
});
