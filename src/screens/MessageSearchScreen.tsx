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
import { SearchIcon, XIcon } from "../components/icons";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";

function SearchAuthorAvatar({
  id,
  name,
  url,
}: {
  id: string;
  name: string;
  url?: string | null;
}) {
  return <Avatar id={id} name={name} uri={url} size={32} />;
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
    profiles[id]?.name?.trim() || 'Usuario desconocido';
  const visibleAuthors = authorIds.filter((id) =>
    name(id)
      .toLocaleLowerCase()
      .includes(authorQuery.trim().toLocaleLowerCase()),
  );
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

  const runSearch = () => {
    if (!text.trim() && !authorId) return;
    void search.search({
      q: text.trim() || undefined,
      authorId: authorId || undefined,
    });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 14 }]}>
      <View style={styles.searchBar}>
        <SearchIcon color={colors.textTertiary} size={18} />
        <TextInput
          accessibilityLabel="Texto del mensaje"
          maxLength={200}
          onChangeText={setText}
          onSubmitEditing={runSearch}
          placeholder="Buscar en este servidor"
          placeholderTextColor={colors.textTertiary}
          returnKeyType="search"
          style={styles.searchInput}
          value={text}
        />
        {text || authorId ? (
          <Pressable
            accessibilityLabel="Limpiar búsqueda"
            onPress={() => {
              setText("");
              setAuthorId("");
            }}
          >
            <XIcon color={colors.textTertiary} size={16} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.quickCard}>
        <Text style={styles.quickTitle}>Búsqueda rápida</Text>
        <View style={styles.chips}>
          <Pressable
            accessibilityLabel="Elegir autor"
            accessibilityRole="button"
            onPress={() => {
              setAuthorQuery("");
              setChoosingAuthor(true);
            }}
            style={[
              styles.chip,
              styles.authorChip,
              authorId ? styles.chipActive : null,
            ]}
          >
            {authorId ? (
              <SearchAuthorAvatar
                key={`${authorId}:${profiles[authorId]?.avatar_url}`}
                id={authorId}
                name={name(authorId)}
                url={profiles[authorId]?.avatar_url}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={[styles.chipText, authorId ? styles.chipTextActive : null]}
            >
              {authorId ? `de: ${name(authorId)}` : "Todos los autores"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Buscar"
            accessibilityRole="button"
            disabled={!text.trim() && !authorId}
            onPress={runSearch}
            style={[styles.searchButton, !text.trim() && !authorId && styles.searchButtonDisabled]}
          >
            <SearchIcon color={colors.textStrong} size={16} />
            <Text style={styles.searchButtonText}>Buscar</Text>
          </Pressable>
          {authorId ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAuthorId("")}
              style={styles.chip}
            >
              <Text style={styles.chipText}>quitar autor</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.resultsPanel}>
        <View style={styles.resultsHeader}>
          <Text style={styles.resultsTitle}>Resultados</Text>
          <Text style={styles.resultsCount}>
            {search.items.length} {search.items.length === 1 ? "mensaje" : "mensajes"}
          </Text>
        </View>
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
                id={item.authorId}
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
                {new Date(item.createdAt).toLocaleDateString(undefined, {
                  day: "2-digit",
                  month: "2-digit",
                })}
                {" · "}
                {new Date(item.createdAt).toLocaleTimeString(undefined, {
                  hour: "2-digit",
                  minute: "2-digit",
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
                  if (channel) go({ name: "channel", server, channel, messageId: item.messageId });
                }}
                disabled={
                  !channels.some((channel) => channel.id === item.channelId)
                }
              >
                <Text style={styles.link}>Ver mensaje</Text>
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
              style={styles.loadMore}
            >
              <Text style={styles.link}>Cargar más resultados</Text>
            </Pressable>
          ) : null
        }
      />
      </View>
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
                    id={item}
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
    paddingHorizontal: 12,
    gap: 12,
  },
  searchBar: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.panelElevated,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 0,
  },
  quickCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
    backgroundColor: colors.panelElevated,
  },
  quickTitle: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    height: 24,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelSunken,
  },
  authorChip: {
    height: 32,
    gap: 6,
    paddingHorizontal: 8,
  },
  searchButton: {
    minHeight: 36,
    marginLeft: "auto",
    borderRadius: radius.md,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.accent,
  },
  searchButtonDisabled: { opacity: 0.5 },
  searchButtonText: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "600",
  },
  chipActive: {
    backgroundColor: "#221a3a",
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "500",
  },
  chipTextActive: {
    color: colors.accentSoft,
  },
  resultsPanel: {
    flex: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    backgroundColor: colors.panel,
  },
  resultsHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    marginBottom: 6,
  },
  resultsTitle: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "600",
  },
  resultsCount: {
    color: colors.textTertiary,
    fontSize: 11,
  },
  loadMore: {
    alignItems: "center",
    paddingVertical: 12,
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
  text: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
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
  author: { color: colors.textStrong, fontWeight: "600", fontSize: 14, lineHeight: 20 },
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
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
    borderRadius: 14,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resultHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  resultIdentity: { flex: 1 },
  resultTime: { color: colors.textTertiary, fontSize: 11 },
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
