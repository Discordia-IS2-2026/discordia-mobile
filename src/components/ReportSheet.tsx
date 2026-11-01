import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import {
  getReportErrorMessage,
  REPORT_REASON_MAX_LENGTH,
  serversApi,
} from "@discordia/core";
import type { CreateReportInput, ServerSummary } from "@discordia/core";

import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";

export type ReportSheetTarget =
  | { targetType: "MESSAGE"; messageId: string; content: string }
  | { targetType: "USER"; userId: string };

const toInput = (
  target: ReportSheetTarget,
  reason: string,
): CreateReportInput =>
  target.targetType === "MESSAGE"
    ? { targetType: "MESSAGE", messageId: target.messageId, reason }
    : { targetType: "USER", userId: target.userId, reason };

/** Reportar un mensaje o un miembro a los moderadores (equivale a ReportModal de web). */
export function ReportSheet({
  server,
  target,
  targetName,
  onClose,
}: {
  server: ServerSummary;
  target: ReportSheetTarget;
  /** Autor del mensaje o miembro reportado. */
  targetName: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isSent, setIsSent] = useState(false);
  // El estado tarda un render: con el ref un doble toque no manda dos POST.
  const sendingRef = useRef(false);
  const isMessage = target.targetType === "MESSAGE";
  const trimmed = reason.trim();

  const close = () => {
    if (!sendingRef.current) onClose();
  };

  const send = async () => {
    if (sendingRef.current || trimmed === "") return;
    sendingRef.current = true;
    setIsSending(true);
    setError(null);
    try {
      await serversApi.createReport(server.id, toInput(target, trimmed));
      setIsSent(true);
    } catch (caught) {
      setError(getReportErrorMessage(caught, target.targetType));
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  if (isSent) {
    return (
      <ActionSheet title="Reporte enviado" visible onClose={onClose}>
        <Text accessibilityRole="alert" style={styles.description}>
          Enviamos tu reporte a los moderadores de {server.name}. Lo van a
          revisar lo antes posible.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cerrar</Text>
        </Pressable>
      </ActionSheet>
    );
  }

  return (
    <ActionSheet
      title={isMessage ? "Reportar mensaje" : "Reportar miembro"}
      visible
      onClose={close}
    >
      <Text style={styles.description}>
        Los moderadores de {server.name} van a ver tu reporte
        {isMessage ? " y una copia del mensaje tal como está ahora." : "."}
      </Text>
      <View style={styles.target}>
        <Text style={styles.targetName}>{targetName}</Text>
        {target.targetType === "MESSAGE" && (
          <Text numberOfLines={4} style={styles.targetContent}>
            {target.content}
          </Text>
        )}
      </View>
      <Text style={styles.label}>Motivo</Text>
      <TextInput
        accessibilityLabel="Motivo del reporte"
        editable={!isSending}
        maxLength={REPORT_REASON_MAX_LENGTH}
        multiline
        onChangeText={setReason}
        placeholder="Contales qué pasó"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        value={reason}
      />
      <Text style={styles.counter}>
        {reason.length}/{REPORT_REASON_MAX_LENGTH}
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isSending}
          onPress={close}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={isSending || trimmed === ""}
          onPress={() => void send()}
          style={[
            styles.button,
            styles.sendButton,
            trimmed === "" && styles.disabled,
          ]}
        >
          <Text style={styles.sendText}>
            {isSending ? "Enviando..." : "Enviar reporte"}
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
  target: {
    gap: spacing.xs,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: colors.panelElevated,
  },
  targetName: {
    color: colors.text,
    fontWeight: "700",
  },
  targetContent: {
    color: colors.text,
    fontSize: 13,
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
  sendButton: {
    backgroundColor: "#b52d3c",
  },
  sendText: {
    color: "#ffffff",
    fontWeight: "800",
  },
  disabled: {
    opacity: 0.5,
  },
});
