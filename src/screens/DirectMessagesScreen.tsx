import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  formatCustomStatus,
  useAuth,
  useFriends,
  useUnread,
  useUserPresence,
  useUserProfiles,
} from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../components/Avatar";
import { ServerRail } from "../components/ServerRail";
import { MentionBadge } from "../components/MentionBadge";
import { MessageSquareIcon, PlusIcon, SearchIcon, UsersIcon, XIcon } from "../components/icons";
import { useDirectMessages } from "../directMessages";
import { friendRequestsLabel, unreadMessagesLabel } from "../mentionCount";
import { useNav } from "../navigation";
import { presenceLabel, toAvatarStatus } from "../presence/avatarStatus";
import { colors, radius, spacing } from "../theme";

export function DirectMessagesScreen() {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const {
    conversations,
    nextCursor,
    loading,
    loadingMore,
    error,
    load,
    realtime,
  } = useDirectMessages();
  const { directUnreadCount } = useUnread();
  const { pendingCount } = useFriends();
  const [query, setQuery] = useState("");
  const peerIds = conversations.flatMap((item) =>
    item.participantIds.filter((id) => id !== user?.id),
  );
  const profiles = useUserProfiles(peerIds);
  // useUserPresence se suscribe por el conjunto de ids, no por la referencia.
  const { presence } = useUserPresence(peerIds);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        go({ name: "home" });
        return true;
      },
    );
    return () => subscription.remove();
  }, [go]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((item) => {
      const peer = item.participantIds.find((id) => id !== user?.id);
      const name = (peer ? profiles[peer]?.name : "") ?? "";
      return name.toLowerCase().includes(needle);
    });
  }, [conversations, profiles, query, user?.id]);

  return (
    <View style={styles.shell}>
      <ServerRail />
      <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerIcon}>
          <MessageSquareIcon color={colors.text} size={18} />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Mensajes directos</Text>
          <Text style={styles.subtitle}>
            {conversations.length}{" "}
            {conversations.length === 1 ? "conversación" : "conversaciones"}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Cerrar"
          accessibilityRole="button"
          onPress={() => go({ name: "home" })}
        >
          <XIcon color={colors.textSecondary} size={18} />
        </Pressable>
      </View>
      {!realtime.isConnected && (
        <Text style={styles.status}>
          {realtime.connectionError ?? "Conectando mensajes en vivo…"}
        </Text>
      )}
      {error && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => void load()}>
            <Text style={styles.link}>Reintentar</Text>
          </Pressable>
        </View>
      )}
      {/* Amigos (US Amigos): lista, solicitudes y agregar por nombre de usuario. */}
      <Pressable
        accessibilityLabel={
          pendingCount > 0 ? `Amigos, ${friendRequestsLabel(pendingCount)}` : "Amigos"
        }
        accessibilityRole="button"
        onPress={() => go({ name: "friends" })}
        style={({ pressed }) => [styles.friendsRow, pressed && styles.pressed]}
      >
        <UsersIcon color={colors.textSecondary} size={18} />
        <Text style={styles.friendsText}>Amigos</Text>
        <MentionBadge count={pendingCount} label={friendRequestsLabel} />
      </Pressable>
      <View style={styles.searchRow}>
        <View style={styles.searchField}>
          <SearchIcon color={colors.textTertiary} size={16} />
          <TextInput
            onChangeText={setQuery}
            placeholder="Buscar conversaciones"
            placeholderTextColor={colors.textTertiary}
            style={styles.searchInput}
            value={query}
          />
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.conversationId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 96 },
        ]}
        ListHeaderComponent={
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>MENSAJES DIRECTOS</Text>
            <Text style={styles.sectionCount}>{filtered.length}</Text>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.accent} />
          ) : !error ? (
            <Text style={styles.empty}>
              Todavía no tenés conversaciones. Para iniciar una, abrí un
              servidor, tocá o mantené presionado un miembro y elegí «Mandar
              MD».
            </Text>
          ) : null
        }
        ListFooterComponent={
          nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingMore || loading}
              onPress={() => void load(nextCursor)}
              style={styles.loadMore}
            >
              <Text style={styles.link}>
                {loadingMore ? "Cargando…" : "Cargar más conversaciones"}
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item }) => {
          const peer = item.participantIds.find((id) => id !== user?.id)!;
          const profile = profiles[peer];
          const name = profile?.name ?? "Usuario";
          const unread = directUnreadCount(item.conversationId);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                unread > 0
                  ? `Conversación con ${name}, ${unreadMessagesLabel(unread)}`
                  : `Conversación con ${name}`
              }
              onPress={() =>
                go({
                  name: "direct-message",
                  conversationId: item.conversationId,
                })
              }
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <Avatar
                id={peer}
                name={name}
                uri={profile?.avatar_url}
                size={40}
                status={toAvatarStatus(presence[peer])}
              />
              <View style={styles.identity}>
                <Text
                  numberOfLines={1}
                  style={[styles.name, unread > 0 && styles.nameUnread]}
                >
                  {name}
                </Text>
                <Text numberOfLines={1} style={styles.rowStatus}>
                  {unread > 0
                    ? "Mensajes sin leer"
                    : formatCustomStatus(profile) || presenceLabel(presence[peer])}
                </Text>
              </View>
              <MentionBadge count={unread} label={unreadMessagesLabel} />
            </Pressable>
          );
        }}
      />

      <Pressable
        accessibilityLabel="Iniciar una conversación"
        accessibilityRole="button"
        onPress={() => go({ name: "home" })}
        style={[styles.fab, { bottom: insets.bottom + 20 }]}
      >
        <PlusIcon color={colors.textStrong} size={22} strokeWidth={1.6} />
      </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, flexDirection: "row", backgroundColor: colors.panel },
  container: { flex: 1, backgroundColor: colors.panel },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: colors.panelSunken,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  headerText: { flex: 1 },
  title: { color: colors.textStrong, fontSize: 15, lineHeight: 22, fontWeight: "600" },
  subtitle: { color: colors.textTertiary, fontSize: 10, lineHeight: 12 },
  searchRow: { paddingHorizontal: 12, paddingTop: 12 },
  friendsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 12,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.panelElevated,
  },
  friendsText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "600" },
  searchField: {
    height: 39,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.panelElevated,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    paddingVertical: 0,
  },
  list: { paddingHorizontal: 12, paddingTop: 4, gap: 2 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    paddingHorizontal: 6,
  },
  sectionLabel: {
    color: colors.accentSoft,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.6,
  },
  sectionCount: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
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
  nameUnread: { color: colors.textStrong, fontWeight: "600" },
  rowStatus: { color: colors.textTertiary, fontSize: 12, lineHeight: 16, fontWeight: "500" },
  fab: {
    position: "absolute",
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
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
    marginTop: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  error: { color: "#f08d91", fontSize: 13 },
  link: { color: colors.accent, fontWeight: "700", fontSize: 13 },
  loadMore: { padding: spacing.lg, alignItems: "center" },
  status: { color: colors.textMuted, fontSize: 12, padding: spacing.md },
});
