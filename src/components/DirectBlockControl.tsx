import { useEffect, useRef } from "react";
import {
  Alert,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useDirectBlock, useFriends } from "@discordia/core";
import { colors, radius, spacing } from "../theme";

interface Props {
  userId: string;
  actorId?: string;
  userName?: string;
  hideUnknown?: boolean;
  showError?: boolean;
}

export function DirectBlockControl(props: Props) {
  const block = useDirectBlock(props.userId, props.actorId);
  const { reload, enabled } = block;
  useEffect(() => {
    if (!enabled) return;
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && previous !== "active") reload();
      previous = state;
    });
    return () => subscription.remove();
  }, [enabled, reload]);
  return <DirectBlockActions {...props} block={block} />;
}

export function DirectBlockActions({
  userId,
  actorId,
  userName = "este usuario",
  hideUnknown = false,
  showError = true,
  block,
}: Props & {
  block: ReturnType<typeof useDirectBlock>;
}) {
  const scope = `${actorId?.toLowerCase()}:${userId.toLowerCase()}`;
  const friends = useFriends();
  const latest = useRef({ scope, block });
  latest.current = { scope, block };
  const confirming = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const checking = block.blocked === null || block.canSend === null;
  if (!block.enabled || (hideUnknown && checking)) return null;

  const ask = () => {
    if (block.busy || confirming.current) return;
    if (checking) {
      block.reload();
      return;
    }
    const blocked = block.blocked;
    confirming.current = true;
    Alert.alert(
      blocked ? "Desbloquear usuario" : "Bloquear usuario",
      `¿Querés ${blocked ? "desbloquear" : "bloquear"} a ${userName}? ${
        blocked
          ? "Se quitará tu bloqueo. Podrán intercambiar mensajes si no hay otro bloqueo activo."
          : "No podrán intercambiar mensajes directos y, si son amigos, dejarán de serlo. Podés desbloquearlo después."
      }`,
      [
        {
          text: "Cancelar",
          style: "cancel",
          onPress: () => {
            confirming.current = false;
          },
        },
        {
          text: blocked ? "Desbloquear" : "Bloquear",
          style: blocked ? "default" : "destructive",
          onPress: async () => {
            confirming.current = false;
            const current = latest.current;
            if (
              !mounted.current ||
              current.scope !== scope ||
              current.block.blocked !== blocked
            )
              return;
            const changed = await current.block.toggle();
            // Amigos: bloquear también corta la amistad o la solicitud pendiente
            // (users no se entera del bloqueo solo). Si falla, ya no se pueden
            // escribir ni mandar solicitudes igual.
            if (changed && !blocked && friends.relationshipOf(userId) !== "none") {
              void friends.remove(userId).catch(() => undefined);
            }
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          confirming.current = false;
        },
      },
    );
  };
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        disabled={block.busy}
        onPress={ask}
        style={styles.action}
      >
        <Text style={styles.text}>
          {block.busy
            ? checking
              ? "Cargando bloqueo…"
              : "Guardando…"
            : checking
              ? "Reintentar consulta"
              : block.blocked
                ? "Desbloquear usuario"
                : "Bloquear usuario"}
        </Text>
      </Pressable>
      {showError && block.error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {block.error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    backgroundColor: colors.panelElevated,
    alignItems: "center",
  },
  text: { color: colors.text, fontWeight: "700", fontSize: 14 },
  error: { color: "#f08d91", fontSize: 13, marginTop: spacing.sm },
});
