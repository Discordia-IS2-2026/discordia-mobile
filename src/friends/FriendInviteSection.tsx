import { useState } from "react";
import {
  Alert,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  friendErrorMessage,
  friendInviteCodeFrom,
  friendInvitesApi,
  friendInviteUrl,
  useFriends,
} from "@discordia/core";
import type { FriendInvitePreview } from "@discordia/core";

import { Avatar } from "../components/Avatar";
import { webUrl } from "../config";
import { colors, radius, spacing } from "../theme";

/**
 * Link de invitación de amistad en Amigos → Agregar (US Amigos).
 *
 * - "Compartir mi link": pide mi link (POST /users/me/friends/invites, el mismo
 *   mientras siga vigente) y abre el menú de compartir del sistema. El link es de
 *   la web ({EXPO_PUBLIC_WEB_URL}/friend-invite/{code}): se abre en el navegador.
 * - "Tengo un link": pegar el link (o el código suelto), ver de quién es y
 *   aceptarlo; quedan amigos al instante, sin solicitud.
 *
 * La app todavía no abre links solos (deep links): por eso se pega.
 */
export function FriendInviteSection() {
  const friends = useFriends();
  const [sharing, setSharing] = useState(false);
  const [input, setInput] = useState("");
  const [preview, setPreview] = useState<FriendInvitePreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const code = friendInviteCodeFrom(input);

  const share = async () => {
    setSharing(true);
    try {
      const invite = await friendInvitesApi.mine();
      const url = friendInviteUrl(webUrl, invite.code);
      await Share.share({
        message: `Agregame como amigo en Discordia: ${url}`,
      });
    } catch (error) {
      Alert.alert(
        "Amigos",
        friendErrorMessage(error, "No se pudo crear el link."),
      );
    } finally {
      setSharing(false);
    }
  };

  const askRevoke = () =>
    Alert.alert(
      "Revocar link",
      "Tu link deja de funcionar para todos. Quienes ya lo aceptaron siguen siendo tus amigos.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Revocar",
          style: "destructive",
          onPress: () => {
            friendInvitesApi
              .revoke()
              .then(() =>
                Alert.alert(
                  "Amigos",
                  "Revocaste tu link. El próximo será uno nuevo.",
                ),
              )
              .catch((error: unknown) =>
                Alert.alert(
                  "Amigos",
                  friendErrorMessage(error, "No se pudo revocar el link."),
                ),
              );
          },
        },
      ],
    );

  const check = async () => {
    if (!code || checking) return;
    setChecking(true);
    setFeedback(null);
    setPreview(null);
    try {
      setPreview(await friendInvitesApi.preview(code));
    } catch (error) {
      setFeedback({
        ok: false,
        text: friendErrorMessage(error, "No se pudo abrir el link."),
      });
    } finally {
      setChecking(false);
    }
  };

  const accept = async () => {
    if (!code || !preview || accepting) return;
    setAccepting(true);
    try {
      const result = await friendInvitesApi.accept(code);
      friends.reload();
      setPreview(null);
      setInput("");
      setFeedback({
        ok: true,
        text: `Ahora sos amigo de ${result.user.name}.`,
      });
    } catch (error) {
      setFeedback({
        ok: false,
        text: friendErrorMessage(error, "No se pudo aceptar el link."),
      });
    } finally {
      setAccepting(false);
    }
  };

  const note =
    preview?.status === "self"
      ? "Es tu propio link."
      : preview?.status === "friends"
        ? `Ya sos amigo de ${preview.inviter.name}.`
        : null;

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Invitar con link</Text>
      <Text style={styles.hint}>
        Quien abra tu link y lo acepte queda como tu amigo, sin solicitud. Sirve
        para varias personas y vence a los 7 días.
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: sharing, disabled: sharing }}
          disabled={sharing}
          onPress={() => void share()}
          style={[
            styles.button,
            styles.primary,
            styles.grow,
            sharing && styles.disabled,
          ]}
        >
          <Text style={styles.buttonText}>
            {sharing ? "Creando…" : "Compartir mi link"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={askRevoke}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Revocar</Text>
        </Pressable>
      </View>

      <Text style={[styles.title, styles.spaced]}>Tengo un link</Text>
      <TextInput
        accessibilityLabel="Link de invitación"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(value) => {
          setInput(value);
          setPreview(null);
          setFeedback(null);
        }}
        onSubmitEditing={() => void check()}
        placeholder="Pegá el link o el código"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="go"
        style={styles.input}
        value={input}
      />
      {input.trim() !== "" && !code && (
        <Text style={styles.error}>
          Eso no parece un link de invitación de amistad.
        </Text>
      )}

      {preview ? (
        <View style={styles.preview}>
          <Avatar
            id={preview.inviter.id}
            name={preview.inviter.name}
            size={40}
            uri={preview.inviter.avatar_url}
          />
          <View style={styles.grow}>
            <Text style={styles.name}>{preview.inviter.name}</Text>
            <Text style={styles.hint}>
              {note ?? "Te invitó a ser su amigo."}
            </Text>
          </View>
          {!note && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: accepting, disabled: accepting }}
              disabled={accepting}
              onPress={() => void accept()}
              style={[
                styles.button,
                styles.green,
                accepting && styles.disabled,
              ]}
            >
              <Text style={styles.buttonText}>
                {accepting ? "Agregando…" : "Agregar"}
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: checking, disabled: !code || checking }}
          disabled={!code || checking}
          onPress={() => void check()}
          style={[styles.button, (!code || checking) && styles.disabled]}
        >
          <Text style={styles.buttonText}>
            {checking ? "Buscando…" : "Ver invitación"}
          </Text>
        </Pressable>
      )}

      {feedback && (
        <Text
          accessibilityRole={feedback.ok ? undefined : "alert"}
          style={feedback.ok ? styles.ok : styles.error}
        >
          {feedback.text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.panelElevated,
  },
  title: { color: colors.textStrong, fontSize: 16, fontWeight: "600" },
  spaced: { marginTop: spacing.md },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: "row", gap: spacing.sm },
  grow: { flex: 1 },
  button: {
    alignItems: "center",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  primary: { backgroundColor: colors.accent },
  green: { backgroundColor: colors.green },
  disabled: { opacity: 0.5 },
  buttonText: { color: colors.textStrong, fontSize: 14, fontWeight: "600" },
  input: {
    height: 44,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
    fontSize: 14,
  },
  preview: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  name: { color: colors.textStrong, fontSize: 15, fontWeight: "600" },
  ok: { color: colors.green, fontSize: 13 },
  error: { color: "#f08d91", fontSize: 13 },
});
