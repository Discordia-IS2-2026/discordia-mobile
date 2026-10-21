import { useEffect } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth, useUnread, useUserProfiles } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MentionBadge } from "../components/MentionBadge";
import { useDirectMessages } from "../directMessages";
import { unreadMessagesLabel } from "../mentionCount";
import { useNav } from "../navigation";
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
  const profiles = useUserProfiles(
    conversations.flatMap((item) =>
      item.participantIds.filter((id) => id !== user?.id),
    ),
  );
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

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a servidores"
          onPress={() => go({ name: "home" })}
          style={styles.back}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Mensajes directos</Text>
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
      <FlatList
        data={conversations}
        keyExtractor={(item) => item.conversationId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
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
              {profile?.avatar_url ? (
                <Image
                  source={{ uri: profile.avatar_url }}
                  style={styles.avatar}
                />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.initial}>
                    {name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={styles.identity}>
                <Text style={[styles.name, unread > 0 && styles.nameUnread]}>
                  {name}
                </Text>
                <Text style={styles.subtitle}>Conversación privada</Text>
              </View>
              <MentionBadge count={unread} label={unreadMessagesLabel} />
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { flex: 1, color: colors.textStrong, fontSize: 18, fontWeight: "800" },
  back: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  backText: { color: colors.text, fontSize: 24 },
  status: { color: colors.textMuted, fontSize: 12, padding: spacing.md },
  list: { padding: spacing.lg, gap: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
  },
  pressed: { backgroundColor: colors.panelElevated },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.lg,
    backgroundColor: colors.avatar,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: { color: colors.background, fontWeight: "800", fontSize: 20 },
  identity: { flex: 1 },
  name: { color: colors.text, fontWeight: "700", fontSize: 16 },
  nameUnread: { color: colors.textStrong, fontWeight: "800" },
  subtitle: { color: colors.textMuted, fontSize: 12, marginTop: spacing.xs },
  chevron: { color: colors.textMuted, fontSize: 24 },
  empty: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    marginTop: spacing.xl,
    lineHeight: 22,
  },
  errorBox: {
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  error: { color: "#f08d91", fontSize: 13 },
  link: { color: colors.accent, fontWeight: "700", fontSize: 14 },
  loadMore: { padding: spacing.lg, alignItems: "center" },
});
