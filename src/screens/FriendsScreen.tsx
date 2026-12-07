import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  formatCustomStatus,
  friendErrorMessage,
  useFriends,
  useUserPresence,
} from "@discordia/core";
import type { FriendEntry } from "@discordia/core";

import { Avatar } from "../components/Avatar";
import { FriendInviteSection } from "../friends/FriendInviteSection";
import { MentionBadge } from "../components/MentionBadge";
import { ArrowLeftIcon, MessageSquareIcon, XIcon } from "../components/icons";
import { friendRequestsLabel } from "../mentionCount";
import { useNav } from "../navigation";
import type { FriendsTab } from "../navigation";
import { presenceLabel, toAvatarStatus } from "../presence/avatarStatus";
import { colors, radius, spacing } from "../theme";

const TABS: Array<{ id: FriendsTab; label: string }> = [
  { id: "friends", label: "Amigos" },
  { id: "pending", label: "Pendientes" },
  { id: "add", label: "Agregar" },
];

/**
 * Amigos (US Amigos), desde Mensajes directos:
 * - Amigos: con su presencia, primero los conectados; tocar abre el MD y mantener
 *   presionado ofrece eliminarlo.
 * - Pendientes: recibidas (aceptar o rechazar) y enviadas (cancelar).
 * - Agregar: solicitud por nombre de usuario exacto.
 *
 * Los datos salen de FriendsProvider (core), que se actualiza solo con el socket
 * de notificaciones.
 */
export function FriendsScreen({ initialTab }: { initialTab?: FriendsTab }) {
  const friends = useFriends();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<FriendsTab>(
    initialTab ?? (friends.pendingCount > 0 ? "pending" : "friends"),
  );
  const { presence } = useUserPresence(friends.friends.map((entry) => entry.user.id));
  const isOnline = (id: string) => (presence[id] ?? "offline") !== "offline";

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      go({ name: "direct-messages" });
      return true;
    });
    return () => subscription.remove();
  }, [go]);

  const fail = (failure: string) => (error: unknown) =>
    Alert.alert("Amigos", friendErrorMessage(error, failure));

  const sortedFriends = [...friends.friends].sort(
    (a, b) => Number(isOnline(b.user.id)) - Number(isOnline(a.user.id)),
  );
  const onlineCount = friends.friends.filter((entry) => isOnline(entry.user.id)).length;

  const askRemove = (entry: FriendEntry) =>
    Alert.alert(
      "Eliminar amigo",
      `¿Querés eliminar a ${entry.user.name} de tus amigos? Pueden seguir hablando por mensaje directo.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () =>
            void friends.remove(entry.user.id).catch(fail("No se pudo eliminar al amigo.")),
        },
      ],
    );

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessibilityLabel="Volver a mensajes directos"
          accessibilityRole="button"
          onPress={() => go({ name: "direct-messages" })}
        >
          <ArrowLeftIcon color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.title}>Amigos</Text>
      </View>

      <View accessibilityRole="tablist" style={styles.tabs}>
        {TABS.map((item) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === item.id }}
            key={item.id}
            onPress={() => setTab(item.id)}
            style={[styles.tab, tab === item.id && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === item.id && styles.tabTextActive]}>
              {item.label}
            </Text>
            {item.id === "pending" && (
              <MentionBadge count={friends.pendingCount} label={friendRequestsLabel} />
            )}
          </Pressable>
        ))}
      </View>

      {friends.loadError && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.error}>
            No se pudo actualizar la lista de amigos.
          </Text>
          <Pressable accessibilityRole="button" onPress={friends.reload}>
            <Text style={styles.link}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      {tab === "add" ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          keyboardShouldPersistTaps="handled"
        >
          <AddFriend />
          <FriendInviteSection />
        </ScrollView>
      ) : friends.loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loading} />
      ) : tab === "friends" ? (
        <FlatList
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          data={sortedFriends}
          keyExtractor={(entry) => entry.user.id}
          ListEmptyComponent={
            <Text style={styles.empty}>
              Todavía no tenés amigos. Mandale una solicitud a alguien desde «Agregar».
            </Text>
          }
          ListHeaderComponent={
            <Text style={styles.section}>
              {`EN LÍNEA — ${onlineCount} · TODOS — ${friends.friends.length}`}
            </Text>
          }
          renderItem={({ item }) => (
            <FriendRow
              entry={item}
              onLongPress={() => askRemove(item)}
              onPress={() => go({ name: "direct-message", recipientId: item.user.id })}
              presenceStatus={presence[item.user.id]}
              showPresence
              subtitle={
                formatCustomStatus(item.user) || presenceLabel(presence[item.user.id])
              }
              trailing={
                <Pressable
                  accessibilityLabel={`Mandar MD a ${item.user.name}`}
                  accessibilityRole="button"
                  onPress={() => go({ name: "direct-message", recipientId: item.user.id })}
                  style={styles.iconButton}
                >
                  <MessageSquareIcon color={colors.textSecondary} size={16} />
                </Pressable>
              }
            />
          )}
        />
      ) : (
        <FlatList
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          data={[
            ...friends.incoming.map((entry) => ({ entry, incoming: true })),
            ...friends.outgoing.map((entry) => ({ entry, incoming: false })),
          ]}
          keyExtractor={(item) => item.entry.user.id}
          ListEmptyComponent={<Text style={styles.empty}>No hay solicitudes pendientes.</Text>}
          renderItem={({ item: { entry, incoming } }) => (
            <FriendRow
              entry={entry}
              subtitle={incoming ? "Te envió una solicitud" : "Solicitud enviada"}
              trailing={
                <View style={styles.trailing}>
                  {incoming && (
                    <Pressable
                      accessibilityLabel={`Aceptar la solicitud de ${entry.user.name}`}
                      accessibilityRole="button"
                      disabled={friends.isBusy(entry.user.id)}
                      onPress={() =>
                        void friends
                          .accept(entry.user.id)
                          .catch(fail("No se pudo aceptar la solicitud."))
                      }
                      style={[styles.iconButton, styles.accept]}
                    >
                      <Text style={styles.acceptText}>✓</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityLabel={
                      incoming
                        ? `Rechazar la solicitud de ${entry.user.name}`
                        : `Cancelar la solicitud a ${entry.user.name}`
                    }
                    accessibilityRole="button"
                    disabled={friends.isBusy(entry.user.id)}
                    onPress={() =>
                      void friends
                        .remove(entry.user.id)
                        .catch(fail("No se pudo completar la acción."))
                    }
                    style={styles.iconButton}
                  >
                    <XIcon color={colors.textSecondary} size={16} />
                  </Pressable>
                </View>
              }
            />
          )}
        />
      )}
    </View>
  );
}

function FriendRow({
  entry,
  subtitle,
  trailing,
  showPresence = false,
  presenceStatus,
  onPress,
  onLongPress,
}: {
  entry: FriendEntry;
  subtitle: string;
  trailing: ReactNode;
  /** Solo los amigos muestran presencia (las solicitudes no la consultan). */
  showPresence?: boolean;
  presenceStatus?: Parameters<typeof toAvatarStatus>[0];
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityHint={onLongPress ? "Mantené presionado para eliminarlo" : undefined}
      accessibilityLabel={entry.user.name}
      disabled={!onPress && !onLongPress}
      onLongPress={onLongPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar
        id={entry.user.id}
        name={entry.user.name}
        size={40}
        status={showPresence ? toAvatarStatus(presenceStatus) : null}
        uri={entry.user.avatar_url}
      />
      <View style={styles.identity}>
        <Text numberOfLines={1} style={styles.name}>
          {entry.user.name}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {subtitle}
        </Text>
      </View>
      {trailing}
    </Pressable>
  );
}

function AddFriend() {
  const friends = useFriends();
  const [username, setUsername] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async () => {
    const name = username.trim();
    if (!name || pending) return;
    setPending(true);
    setFeedback(null);
    try {
      const result = await friends.sendRequest({ username: name });
      setUsername("");
      setFeedback({
        ok: true,
        text:
          result.status === "friends"
            ? `${result.user.name} ya te había enviado una solicitud: ahora son amigos.`
            : `Le enviaste una solicitud de amistad a ${result.user.name}.`,
      });
    } catch (error) {
      setFeedback({ ok: false, text: friendErrorMessage(error, "No se pudo enviar la solicitud.") });
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={styles.add}>
      <Text style={styles.addTitle}>Agregar amigo</Text>
      <Text style={styles.addHint}>
        Escribí su nombre de usuario exacto. No importa si usás mayúsculas o minúsculas.
      </Text>
      <TextInput
        accessibilityLabel="Nombre de usuario"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={255}
        onChangeText={(value) => {
          setUsername(value);
          setFeedback(null);
        }}
        onSubmitEditing={() => void submit()}
        placeholder="Nombre de usuario"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="send"
        style={styles.input}
        value={username}
      />
      {feedback && (
        <Text
          accessibilityRole={feedback.ok ? undefined : "alert"}
          style={feedback.ok ? styles.ok : styles.error}
        >
          {feedback.text}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !username.trim() || pending, busy: pending }}
        disabled={!username.trim() || pending}
        onPress={() => void submit()}
        style={[styles.send, (!username.trim() || pending) && styles.sendDisabled]}
      >
        <Text style={styles.sendText}>{pending ? "Enviando…" : "Enviar solicitud"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.panel },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: colors.panelSunken,
  },
  title: { color: colors.textStrong, fontSize: 15, lineHeight: 22, fontWeight: "600" },
  tabs: { flexDirection: "row", gap: spacing.sm, padding: spacing.md },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  tabActive: { backgroundColor: colors.panelElevated },
  tabText: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
  tabTextActive: { color: colors.textStrong },
  loading: { marginTop: spacing.xl },
  list: { paddingHorizontal: 12, gap: 2 },
  section: {
    color: colors.accentSoft,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.6,
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
  },
  pressed: { backgroundColor: colors.panelElevated },
  identity: { flex: 1, gap: 1 },
  name: { color: colors.text, fontWeight: "500", fontSize: 14, lineHeight: 20 },
  subtitle: { color: colors.textTertiary, fontSize: 12, lineHeight: 16 },
  trailing: { flexDirection: "row", gap: spacing.sm },
  iconButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  accept: { backgroundColor: colors.green },
  acceptText: { color: colors.textStrong, fontSize: 16, fontWeight: "700" },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginTop: spacing.xl,
    lineHeight: 20,
    paddingHorizontal: spacing.lg,
  },
  errorBox: {
    marginHorizontal: spacing.md,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  error: { color: "#f08d91", fontSize: 13 },
  ok: { color: colors.green, fontSize: 13 },
  link: { color: colors.accent, fontWeight: "700", fontSize: 13 },
  add: { padding: spacing.lg, gap: spacing.md },
  addTitle: { color: colors.textStrong, fontSize: 16, fontWeight: "600" },
  addHint: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  input: {
    height: 44,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
    fontSize: 14,
  },
  send: {
    alignItems: "center",
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  sendDisabled: { opacity: 0.5 },
  sendText: { color: colors.textStrong, fontSize: 14, fontWeight: "600" },
});
