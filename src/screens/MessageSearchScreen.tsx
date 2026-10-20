import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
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

import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";

function SearchAuthorAvatar({
  name,
  url,
}: {
  name: string;
  url?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <Image
      source={{ uri: url }}
      style={styles.authorAvatar}
      accessible={false}
      onError={() => setFailed(true)}
    />
  ) : (
    <View style={[styles.authorAvatar, styles.authorAvatarFallback]}>
      <Text style={styles.authorInitial}>
        {name.trim().slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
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
        >
          <Text style={styles.link}>Volver</Text>
        </Pressable>
        <Text style={styles.title}>Buscar mensajes</Text>
      </View>
      <Text style={styles.hint}>{server.name}</Text>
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
            <Text style={styles.author}>{name(item.authorId)}</Text>
            <Text style={styles.hint}>
              #
              {channels.find((channel) => channel.id === item.channelId)
                ?.name ?? "Canal"}{" "}
              · {new Date(item.createdAt).toLocaleString()}
              {item.edited ? " · Editado" : ""}
            </Text>
            <Text selectable style={styles.text}>
              {item.content}
            </Text>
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
    gap: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  title: { color: colors.textStrong, fontSize: 20, fontWeight: "700" },
  text: { color: colors.text, fontSize: 15 },
  hint: { color: colors.textMuted, fontSize: 13 },
  input: {
    padding: spacing.md,
    borderRadius: radius.sm,
    color: colors.text,
    backgroundColor: colors.input,
    borderColor: colors.borderStrong,
    borderWidth: 1,
  },
  button: {
    backgroundColor: colors.accent,
    padding: spacing.md,
    alignItems: "center",
    borderRadius: radius.sm,
  },
  disabled: { opacity: 0.45 },
  link: { color: colors.avatar, paddingVertical: spacing.sm },
  error: { color: "#ff8b98" },
  author: { color: colors.textStrong, fontWeight: "700" },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.sm,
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
    paddingVertical: spacing.lg,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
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
