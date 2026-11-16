import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import {
  MEMBER_TIMEOUT_DURATIONS,
  MEMBER_TIMEOUT_REASON_MAX_LENGTH,
  getLiftMemberTimeoutErrorMessage,
  getMemberTimeoutErrorMessage,
  memberTimeoutDialogCopy,
  serversApi,
} from "@discordia/core";
import type {
  MemberTimeout,
  MemberTimeoutDurationSeconds,
  ServerMember,
  ServerSummary,
} from "@discordia/core";

import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";

/**
 * Aislar temporalmente (CA1), o cambiar el aislamiento de alguien que ya está aislado
 * (servers reemplaza el actual). Equivale a TimeoutMemberDialog de web: duración,
 * motivo opcional y confirmar. Autoridad, jerarquía y duración las valida servers.
 */
export function TimeoutMemberSheet({
  server,
  member,
  memberName,
  onClose,
  onTimedOut,
}: {
  server: ServerSummary;
  member: ServerMember;
  memberName: string;
  onClose: () => void;
  onTimedOut: (timeout: MemberTimeout) => void;
}) {
  const copy = memberTimeoutDialogCopy(memberName, member.timedOutUntil);
  const [duration, setDuration] = useState<MemberTimeoutDurationSeconds>(
    MEMBER_TIMEOUT_DURATIONS[0].seconds,
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // El estado tarda un render: con el ref un doble toque no manda dos PUT.
  const savingRef = useRef(false);

  const close = () => {
    if (!savingRef.current) onClose();
  };

  const confirm = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    setError(null);
    try {
      const trimmed = reason.trim();
      onTimedOut(
        await serversApi.timeoutMember(server.id, member.membershipId, {
          durationSeconds: duration,
          reason: trimmed === "" ? null : trimmed,
        }),
      );
    } catch (caught) {
      setError(getMemberTimeoutErrorMessage(caught));
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <ActionSheet title={copy.title} visible onClose={close}>
      <Text style={styles.description}>
        No va a poder enviar mensajes, reaccionar ni hablar por voz hasta que
        termine. Sigue en el servidor y puede leer y escuchar.
      </Text>
      {copy.currentNotice && (
        <Text accessibilityRole="text" style={styles.notice}>
          {copy.currentNotice}
        </Text>
      )}
      <Text style={styles.label}>Duración</Text>
      <View accessibilityRole="radiogroup" style={styles.durations}>
        {MEMBER_TIMEOUT_DURATIONS.map((option) => {
          const selected = duration === option.seconds;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: isSaving }}
              disabled={isSaving}
              key={option.seconds}
              onPress={() => setDuration(option.seconds)}
              style={[styles.duration, selected && styles.durationSelected]}
            >
              <Text
                style={[
                  styles.durationText,
                  selected && styles.durationTextSelected,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.label}>Motivo (opcional)</Text>
      <TextInput
        accessibilityLabel="Motivo del aislamiento"
        editable={!isSaving}
        maxLength={MEMBER_TIMEOUT_REASON_MAX_LENGTH}
        multiline
        onChangeText={setReason}
        placeholder="Solo lo ven los moderadores"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        value={reason}
      />
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isSaving}
          onPress={close}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={isSaving}
          onPress={() => void confirm()}
          style={[styles.button, styles.confirmButton]}
        >
          <Text style={styles.confirmText}>
            {isSaving ? copy.pendingLabel : copy.confirmLabel}
          </Text>
        </Pressable>
      </View>
    </ActionSheet>
  );
}

/** Quitar el aislamiento antes de que venza (CA3). Idempotente en servers. */
export function LiftMemberTimeoutSheet({
  server,
  member,
  memberName,
  onClose,
  onLifted,
}: {
  server: ServerSummary;
  member: ServerMember;
  memberName: string;
  onClose: () => void;
  onLifted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isLifting, setIsLifting] = useState(false);
  const liftingRef = useRef(false);

  const close = () => {
    if (!liftingRef.current) onClose();
  };

  const lift = async () => {
    if (liftingRef.current) return;
    liftingRef.current = true;
    setIsLifting(true);
    setError(null);
    try {
      await serversApi.liftMemberTimeout(server.id, member.membershipId);
      onLifted();
    } catch (caught) {
      setError(getLiftMemberTimeoutErrorMessage(caught));
    } finally {
      liftingRef.current = false;
      setIsLifting(false);
    }
  };

  return (
    <ActionSheet
      title={`Quitar el aislamiento de ${memberName}`}
      visible
      onClose={close}
    >
      <Text style={styles.description}>
        {memberName} recupera en el acto la posibilidad de enviar mensajes y
        hablar por voz.
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isLifting}
          onPress={close}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={isLifting}
          onPress={() => void lift()}
          style={[styles.button, styles.liftButton]}
        >
          <Text style={styles.confirmText}>
            {isLifting ? "Quitando..." : "Quitar aislamiento"}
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
  notice: {
    color: "#f5c46b",
    backgroundColor: "#2a2316",
    borderRadius: radius.sm,
    padding: spacing.sm,
    fontSize: 13,
    lineHeight: 18,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
    marginTop: spacing.sm,
  },
  durations: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  duration: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.panelElevated,
  },
  durationSelected: {
    borderColor: "#f5a524",
    backgroundColor: "#2a2316",
  },
  durationText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "600",
  },
  durationTextSelected: {
    color: colors.text,
  },
  input: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    backgroundColor: colors.input,
    textAlignVertical: "top",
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
  confirmButton: {
    backgroundColor: "#b9770e",
  },
  liftButton: {
    backgroundColor: colors.accent,
  },
  confirmText: {
    color: "#ffffff",
    fontWeight: "800",
  },
});
