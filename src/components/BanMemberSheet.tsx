import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { serversApi } from "@discordia/core";
import type { ServerBan, ServerMember, ServerSummary } from "@discordia/core";

import {
  BAN_REASON_MAX_LENGTH,
  banErrorsByStatus,
  getBanErrorMessage,
} from "../bans";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";

/** Confirmación para vetar a un miembro, con motivo opcional (equivale a BanMemberModal de web). */
export function BanMemberSheet({
  server,
  member,
  memberName,
  initialReason = "",
  onClose,
  onBanned,
}: {
  server: ServerSummary;
  /** Solo se usa userId: sirve también para vetar desde un reporte. */
  member: Pick<ServerMember, "userId">;
  memberName: string;
  /** Motivo con el que arranca el campo (p. ej. el del reporte). */
  initialReason?: string;
  onClose: () => void;
  onBanned: (ban: ServerBan) => void;
}) {
  const [reason, setReason] = useState(
    initialReason.slice(0, BAN_REASON_MAX_LENGTH),
  );
  const [error, setError] = useState<string | null>(null);
  const [isBanning, setIsBanning] = useState(false);
  // El estado tarda un render: con el ref un doble toque no manda dos POST.
  const banningRef = useRef(false);

  const close = () => {
    if (!banningRef.current) onClose();
  };

  const ban = async () => {
    if (banningRef.current) return;
    banningRef.current = true;
    setIsBanning(true);
    setError(null);
    try {
      const trimmed = reason.trim();
      onBanned(
        await serversApi.banMember(
          server.id,
          member.userId,
          trimmed === "" ? undefined : trimmed,
        ),
      );
    } catch (caught) {
      setError(
        getBanErrorMessage(
          caught,
          "No se pudo vetar al miembro. Intentá de nuevo.",
          banErrorsByStatus,
        ),
      );
    } finally {
      banningRef.current = false;
      setIsBanning(false);
    }
  };

  return (
    <ActionSheet title="Vetar miembro" visible onClose={close}>
      <Text style={styles.description}>
        {memberName} va a perder el acceso a {server.name} y no va a poder
        volver a unirse con ninguna invitación mientras el veto esté activo.
      </Text>
      <Text style={styles.label}>Motivo (opcional)</Text>
      <TextInput
        accessibilityLabel="Motivo del veto"
        editable={!isBanning}
        maxLength={BAN_REASON_MAX_LENGTH}
        multiline
        onChangeText={setReason}
        placeholder="Visible para quienes moderan el servidor"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        value={reason}
      />
      <Text style={styles.counter}>
        {reason.length}/{BAN_REASON_MAX_LENGTH}
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isBanning}
          onPress={close}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={isBanning}
          onPress={() => void ban()}
          style={[styles.button, styles.banButton]}
        >
          <Text style={styles.banText}>
            {isBanning ? "Vetando..." : "Vetar"}
          </Text>
        </Pressable>
      </View>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  description: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
    marginTop: spacing.sm,
  },
  input: {
    minHeight: 72,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    backgroundColor: colors.input,
    textAlignVertical: "top",
  },
  counter: {
    color: colors.textMuted,
    fontSize: 11,
    textAlign: "right",
  },
  error: {
    color: "#f08d91",
    fontSize: 13,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelButton: {
    backgroundColor: colors.panelElevated,
  },
  cancelText: {
    color: colors.text,
    fontWeight: "700",
  },
  banButton: {
    backgroundColor: "#b52d3c",
  },
  banText: {
    color: "#ffffff",
    fontWeight: "800",
  },
});
