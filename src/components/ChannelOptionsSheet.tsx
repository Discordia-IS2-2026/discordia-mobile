import { Pressable, StyleSheet, Text } from "react-native";
import { useNotificationSettings, useServerPermissions } from "@discordia/core";
import type { Channel, ServerSummary } from "@discordia/core";

import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { NotificationSettingsOptions } from "./NotificationSettingsOptions";

/**
 * "Opciones de {canal}": lo que abre mantener apretado un canal en la lista y, con
 * el chat abierto, el nombre o la flechita de la cabecera. Abrir chat (voz), Editar
 * permisos (con canManage) y silenciar y notificaciones del canal.
 */
export function ChannelOptionsSheet({
  channel,
  server,
  onClose,
  inChat = false,
}: {
  channel: Channel;
  server: ServerSummary;
  onClose: () => void;
  /** Desde el chat de ese canal: sin "Abrir chat", que llevaría al mismo chat. */
  inChat?: boolean;
}) {
  const { go } = useNav();
  const notificationSettings = useNotificationSettings();
  const permissionContext = useServerPermissions(server.id);
  const canManageChannelPermissions =
    permissionContext.permissions?.canManage === true &&
    !permissionContext.isLoading &&
    !permissionContext.error;

  return (
    <ActionSheet title={`Opciones de ${channel.name}`} visible onClose={onClose}>
      {/* Chat de texto del canal de voz, sin unirse a la llamada (como en Discord). */}
      {channel.type === "VOICE" && !inChat && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir chat"
          style={styles.secondaryButton}
          onPress={() => {
            onClose();
            go({ name: "channel", channel, server });
          }}
        >
          <Text style={styles.secondaryButtonText}>Abrir chat</Text>
        </Pressable>
      )}
      {canManageChannelPermissions && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Editar permisos"
          style={styles.secondaryButton}
          onPress={() => {
            onClose();
            go({ name: "channel-permissions", channel, server });
          }}
        >
          <Text style={styles.secondaryButtonText}>Editar permisos</Text>
        </Pressable>
      )}
      {/* También en los de voz: su chat de texto avisa igual que un canal de texto. */}
      <NotificationSettingsOptions
        muteLabel="Silenciar canal"
        setting={
          notificationSettings.channelSetting(channel.id) ?? {
            level: null,
            muted: false,
          }
        }
        inherit={{
          label: "Usar la del servidor",
          level: notificationSettings.effectiveLevel(server.id).level,
        }}
        onChange={(setting) =>
          notificationSettings.updateChannel(server.id, channel.id, setting)
        }
      />
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={styles.secondaryButton}
      >
        <Text style={styles.secondaryButtonText}>Cerrar</Text>
      </Pressable>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  // Los mismos botones que tenía la hoja en la lista de canales (ServerScreen).
  secondaryButton: {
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
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: "700",
  },
});
