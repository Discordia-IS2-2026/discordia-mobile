import { useContext } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import type { StyleProp, TextStyle, ViewStyle } from "react-native";

import { AuthContext, friendErrorMessage, useFriends } from "@discordia/core";

import { colors, radius, spacing } from "../theme";

interface FriendActionsProps {
  userId: string;
  userName: string;
  /** Las cuentas bot no se pueden agregar: no se muestra nada. */
  isBot?: boolean;
  /**
   * - buttons: botones (perfil público).
   * - menu: filas de un menú (acciones de un miembro), con el estilo que pasa el menú.
   */
  variant?: "buttons" | "menu";
  /** Se llama antes de la acción (el menú se cierra). */
  onSelect?: () => void;
  itemStyle?: StyleProp<ViewStyle>;
  itemTextStyle?: StyleProp<TextStyle>;
}

/**
 * Acción de amistad con un usuario según la relación que diga FriendsProvider
 * (US Amigos): agregar, cancelar, aceptar o rechazar, o eliminar al amigo (con
 * confirmación). Los errores se muestran con el mensaje de friendErrorMessage.
 * Igual que en la web; el éxito no necesita aviso: el botón cambia de estado.
 */
export function FriendActions({
  userId,
  userName,
  isBot = false,
  variant = "buttons",
  onSelect,
  itemStyle,
  itemTextStyle,
}: FriendActionsProps) {
  // Sin sesión (o fuera del AuthProvider) no hay relación que mostrar.
  const user = useContext(AuthContext)?.user;
  const friends = useFriends();
  if (isBot || !user || user.id.toLowerCase() === userId.toLowerCase()) return null;

  const relationship = friends.relationshipOf(userId);
  const busy = friends.isBusy(userId);

  const run = (action: () => Promise<unknown>, failure: string) => {
    onSelect?.();
    action().catch((error: unknown) =>
      Alert.alert("Amigos", friendErrorMessage(error, failure)),
    );
  };
  const send = () =>
    run(() => friends.sendRequest({ userId }), "No se pudo enviar la solicitud.");
  const accept = () => run(() => friends.accept(userId), "No se pudo aceptar la solicitud.");
  const decline = () => run(() => friends.remove(userId), "No se pudo rechazar la solicitud.");
  const cancel = () => run(() => friends.remove(userId), "No se pudo cancelar la solicitud.");
  const askRemove = () => {
    onSelect?.();
    Alert.alert(
      "Eliminar amigo",
      `¿Querés eliminar a ${userName} de tus amigos? Pueden seguir hablando por mensaje directo.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => run(() => friends.remove(userId), "No se pudo eliminar al amigo."),
        },
      ],
    );
  };

  const actions: Array<{ label: string; onPress: () => void; primary?: boolean }> =
    relationship === "none"
      ? [{ label: "Agregar amigo", onPress: send, primary: true }]
      : relationship === "outgoing"
        ? [{ label: "Cancelar solicitud de amistad", onPress: cancel }]
        : relationship === "incoming"
          ? [
              { label: "Aceptar solicitud de amistad", onPress: accept, primary: true },
              { label: "Rechazar solicitud de amistad", onPress: decline },
            ]
          : [{ label: "Eliminar amigo", onPress: askRemove }];

  if (variant === "menu") {
    return (
      <>
        {actions.map((action) => (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            key={action.label}
            onPress={action.onPress}
            style={itemStyle}
          >
            <Text style={itemTextStyle}>{action.label}</Text>
          </Pressable>
        ))}
      </>
    );
  }

  return (
    <View style={styles.row}>
      {relationship === "outgoing" && <Text style={styles.note}>Solicitud enviada</Text>}
      {actions.map((action) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          key={action.label}
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.button,
            action.primary && styles.primary,
            (pressed || busy) && styles.pressed,
          ]}
        >
          <Text style={styles.buttonText}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  note: { color: colors.textTertiary, fontSize: 12 },
  button: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  primary: { backgroundColor: colors.green },
  pressed: { opacity: 0.7 },
  buttonText: { color: colors.textStrong, fontSize: 14, fontWeight: "600" },
});
