import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  ApiError,
  getUserErrorMessage,
  isServerSuspendedError,
  serversApi,
} from "@discordia/core";
import type { ServerMember, ServerSummary } from "@discordia/core";
import { ActionSheet } from "./ActionSheet";
import { colors, radius, spacing } from "../theme";

export function KickMemberSheet({
  server,
  member,
  memberName,
  onClose,
  onKicked,
}: {
  server: ServerSummary;
  member: ServerMember;
  memberName: string;
  onClose: () => void;
  onKicked: () => void;
}) {
  const locked = useRef(false);
  const alive = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const kick = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      await serversApi.kickMember(server.id, member.membershipId);
      if (alive.current) onKicked();
    } catch (caught) {
      if (!alive.current) return;
      setError(
        isServerSuspendedError(caught)
          ? getUserErrorMessage(caught, "Este servidor está suspendido.")
          : caught instanceof ApiError && caught.status === 403
            ? "No podés expulsar a este miembro: no tenés autoridad o su rol es igual o superior al tuyo."
            : caught instanceof ApiError && caught.status === 409
              ? "No se puede expulsar al propietario o el servidor no permite esta operación ahora."
              : caught instanceof ApiError && caught.status === 404
                ? "El miembro ya no pertenece al servidor. Actualizá la lista."
                : getUserErrorMessage(
                    caught,
                    "No pudimos expulsar al miembro. Intentá de nuevo.",
                  ),
      );
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return (
    <ActionSheet
      title="Expulsar del servidor"
      visible
      onClose={() => {
        if (!locked.current) onClose();
      }}
      dismissible={false}
    >
      <Text style={styles.text}>
        {memberName} perderá acceso a {server.name} y sus canales. Podrá volver
        a unirse con una invitación nueva. Esto no es un ban.
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={onClose}
          style={styles.button}
        >
          <Text style={styles.text}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void kick()}
          style={[styles.button, styles.danger]}
        >
          <Text style={styles.text}>
            {busy ? "Expulsando..." : "Confirmar expulsión"}
          </Text>
        </Pressable>
      </View>
    </ActionSheet>
  );
}
const styles = StyleSheet.create({
  text: { color: colors.text, lineHeight: 21 },
  error: { color: "#f08d91" },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  button: {
    flex: 1,
    minHeight: 48,
    padding: spacing.sm,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.panelElevated,
    borderRadius: radius.md,
  },
  danger: { backgroundColor: "#b52d3c" },
});
