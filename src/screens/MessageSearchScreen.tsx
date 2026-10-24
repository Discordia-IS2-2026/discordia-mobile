import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  serversApi,
  useMessageSearch,
  useSearchMembers,
  useUserProfiles,
} from "@discordia/core";
import type { Channel, ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../components/Avatar";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";

function SearchAuthorAvatar({
  name,
  url,
}: {
  name: string;
  url?: string | null;
}) {
  return <Avatar name={name} uri={url} size={32} />;
}

export function MessageSearchScreen({ server }: { server: ServerSummary }) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [authorId, setAuthorId] = useState("");
  const [choosingAuthor, setChoosingAuthor] = useState(false);
  const [authorQuery, setAuthorQuery] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const search = useMessageSearch(server.id);
  const members = useSearchMembers(server.id);
  const authorIds = [
    ...new Set([
      ...members.ids,
      ...search.items.map((item) => item.authorId),
      ...(authorId ? [authorId] : []),
    ]),
  ];
  const profiles = useUserProfiles(authorIds);
  const name = (id: string) =>
    profiles[id]?.name ?? `Usuario ${id.slice(0, 8)}`;
  const visibleAuthors = authorIds.filter((id) =>
    name(id)
      .toLocaleLowerCase()
      .includes(authorQuery.trim().toLocaleLowerCase()),
  );
  const back = () => go({ name: "server", server });
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        go({ name: "server", server });
        return true;
      },
    );
    return () => subscription.remove();
  }, [go, server]);
  useEffect(() => {
    const controller = new AbortController();
    void serversApi
      .listChannels(server.id, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setChannels(items);
      })
      .catch(() => {
        /* Results remain usable when channel labels are unavailable. */
      });
    return () => controller.abort();
  }, [server.id]);

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver al servidor"
          onPress={back}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title}>Buscar mensajes</Text>
          <Text numberOfLines={1} style={styles.hint}>
            {server.name}
          </Text>
        </View>
      </View>
      <TextInput
        accessibilityLabel="Texto del mensaje"
        placeholder="Buscar en este servidor"
        placeholderTextColor={colors.textMuted}
        value={text}
        onChangeText={setText}
        style={styles.input}
        maxLength={200}
        returnKeyType="search"
        onSubmitEditing={() => {
          if (text.trim() || authorId)
            void search.search({
              q: text.trim() || undefined,
              authorId: authorId || undefined,
            });
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Elegir autor"
        onPress={() => {
          setAuthorQuery("");
          setChoosingAuthor(true);
        }}
        style={[styles.input, styles.authorRow]}
      >
        {authorId && (
          <SearchAuthorAvatar
            key={`${authorId}:${profiles[authorId]?.avatar_url}`}
            name={name(authorId)}
            url={profiles[authorId]?.avatar_url}
          />
        )}
        <Text style={styles.text}>
          Autor: {authorId ? name(authorId) : "Todos los autores"}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={!text.trim() && !authorId}
        style={[styles.button, !text.trim() && !authorId && styles.disabled]}
        onPress={() =>
          void search.search({
            q: text.trim() || undefined,
            authorId: authorId || undefined,
          })
        }
      >
        <Text style={styles.text}>Buscar</Text>
      </Pressable>
      {members.error && <Text style={styles.hint}>{members.error}</Text>}
      {search.loading && (
        <View>
          <ActivityIndicator />
          <Text style={styles.hint}>Buscando mensajes…</Text>
        </View>
      )}
      {search.error && (
        <View>
          <Text accessibilityRole="alert" style={styles.error}>
            {search.error}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void search.retry()}
          >
            <Text style={styles.link}>Reintentar</Text>
          </Pressable>
        </View>
      )}
      {!search.filters && (
        <Text style={styles.hint}>Buscá por texto, autor o ambos.</Text>
      )}
      <FlatList
        data={search.items}
        keyExtractor={(item) => item.messageId}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.lg }}
        ListEmptyComponent={
          search.filters && !search.loading && !search.error ? (
            <Text style={styles.hint}>No se encontraron mensajes.</Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.result}>
            <View style={styles.resultHead}>
              <Avatar
                name={name(item.authorId)}
                uri={profiles[item.authorId]?.avatar_url}
                size={32}
              />
              <View style={styles.resultIdentity}>
                <Text style={styles.author}>{name(item.authorId)}</Text>
                <Text style={styles.hint}>
                  en #
                  {channels.find((channel) => channel.id === item.channelId)
                    ?.name ?? "canal"}
                </Text>
              </View>
              <Text style={styles.resultTime}>
                {new Date(item.createdAt).toLocaleDateString([], {
                  day: "2-digit",
                  month: "2-digit",
                })}
              </Text>
            </View>
            <Text selectable style={styles.text}>
              {item.content}
            </Text>
            <View style={styles.resultFooter}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const channel = channels.find(
                    (candidate) => candidate.id === item.channelId,
                  );
                  if (channel) go({ name: "channel", server, channel });
                }}
                disabled={
                  !channels.some((channel) => channel.id === item.channelId)
                }
              >
                <Text style={styles.link}>Abrir canal</Text>
              </Pressable>
              {item.edited ? <Text style={styles.hint}>Editado</Text> : null}
            </View>
          </View>
        )}
        ListFooterComponent={
          search.nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={search.loading}
              onPress={() => void search.loadMore()}
              style={styles.input}
            >
              <Text style={styles.link}>Cargar más resultados</Text>
            </Pressable>
          ) : null
        }
      />
      <Modal
        visible={choosingAuthor}
        transparent
        animationType="slide"
        onRequestClose={() => setChoosingAuthor(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Filtrar por autor</Text>
            <TextInput
              accessibilityLabel="Buscar autor"
              placeholder="Buscar por nombre..."
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              value={authorQuery}
              onChangeText={setAuthorQuery}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setAuthorId("");
                setChoosingAuthor(false);
              }}
            >
              <Text style={styles.link}>Todos los autores</Text>
            </Pressable>
            {members.loading && (
              <Text style={styles.hint}>Cargando autores…</Text>
            )}
            <FlatList
              data={visibleAuthors}
              keyExtractor={(id) => id}
              ListEmptyComponent={
                !members.loading ? (
                  <Text style={styles.hint}>No se encontraron autores.</Text>
                ) : null
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={name(item)}
                  accessibilityState={{ selected: authorId === item }}
                  style={[
                    styles.authorRow,
                    authorId === item && styles.authorRowSelected,
                  ]}
                  onPress={() => {
                    setAuthorId(item);
                    setChoosingAuthor(false);
                  }}
                >
                  <SearchAuthorAvatar
                    key={`${item}:${profiles[item]?.avatar_url}`}
                    name={name(item)}
                    url={profiles[item]?.avatar_url}
                  />
                  <Text
                    numberOfLines={1}
                    style={[styles.text, styles.authorName]}
                  >
                    {name(item)}
                  </Text>
                  {authorId === item && <Text style={styles.link}>✓</Text>}
                </Pressable>
              )}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setChoosingAuthor(false)}
            >
              <Text style={styles.link}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  headerText: { flex: 1 },
  backButton: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  backText: { color: colors.text, fontSize: 24, lineHeight: 26, marginTop: -2 },
  title: { color: colors.textStrong, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  text: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: 11, lineHeight: 15 },
  input: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    color: colors.text,
    backgroundColor: colors.panelElevated,
  },
  button: {
    backgroundColor: colors.accent,
    paddingVertical: spacing.md,
    alignItems: "center",
    borderRadius: radius.full,
  },
  disabled: { opacity: 0.45 },
  link: { color: colors.avatar, paddingVertical: spacing.sm },
  error: { color: "#ff8b98" },
  author: { color: colors.textStrong, fontWeight: "600", fontSize: 13, lineHeight: 18 },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  authorRowSelected: { backgroundColor: colors.border },
  authorName: { flex: 1 },
  authorAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  authorAvatarFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.border,
  },
  authorInitial: { color: colors.avatar, fontSize: 16, fontWeight: "600" },
  result: {
    marginTop: spacing.sm,
    padding: spacing.lg,
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resultHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  resultIdentity: { flex: 1 },
  resultTime: { color: colors.textTertiary, fontSize: 10 },
  resultFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backdrop: {
    flex: 1,
    padding: spacing.xl,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.7)",
  },
  sheet: {
    maxHeight: "80%",
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
});
