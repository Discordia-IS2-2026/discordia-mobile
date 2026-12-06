import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { formatFileSize, serversApi, useServerMedia, useUserProfiles } from '@discordia/core';
import type { Channel, ServerMediaItem, ServerMediaKind, ServerSummary } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArrowLeftIcon, FileTextIcon, ImageIcon, PlayIcon, VideoIcon } from '../components/icons';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

const TABS: { kind: ServerMediaKind; label: string; empty: string }[] = [
  { kind: 'image', label: 'Imágenes', empty: 'Todavía no se mandaron imágenes.' },
  { kind: 'video', label: 'Videos', empty: 'Todavía no se mandaron videos.' },
  { kind: 'file', label: 'Archivos', empty: 'Todavía no se mandaron archivos.' },
];

const COLUMNS = 3;
const GAP = 4;
const PADDING = 12;

const itemKey = (item: ServerMediaItem) => `${item.messageId}:${item.attachment.url}`;

/** Abre el archivo con el sistema (imágenes, videos y PDF): no hay visor propio todavía. */
const openFile = (item: ServerMediaItem) => void Linking.openURL(item.attachment.url);

function TabIcon({ kind, color }: { kind: ServerMediaKind; color: string }) {
  if (kind === 'image') return <ImageIcon color={color} size={16} />;
  if (kind === 'video') return <VideoIcon color={color} size={16} />;
  return <FileTextIcon color={color} size={16} />;
}

/**
 * Galería multimedia del servidor: imágenes, videos y archivos que se mandaron en
 * los canales que el usuario puede ver, por pestaña. Los GIFs no aparecen. Los
 * videos no se precargan: se abren con el reproductor del sistema.
 */
export function ServerMediaScreen({
  server,
  kind: initialKind = 'image',
}: {
  server: ServerSummary;
  kind?: ServerMediaKind;
}) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [kind, setKind] = useState<ServerMediaKind>(initialKind);
  const [channels, setChannels] = useState<Channel[]>([]);
  const media = useServerMedia(server.id, kind);
  const profiles = useUserProfiles([...new Set(media.items.map((item) => item.authorId))]);
  const tab = TABS.find((candidate) => candidate.kind === kind)!;
  const tile = Math.floor((width - PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS);

  const back = () => go({ name: 'server', server });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  });
  useEffect(() => {
    const controller = new AbortController();
    void serversApi
      .listChannels(server.id, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setChannels(items);
      })
      .catch(() => {
        /* Sin nombres de canal la galería sigue sirviendo. */
      });
    return () => controller.abort();
  }, [server.id]);

  const authorName = (id: string) => profiles[id]?.name?.trim() || 'Usuario desconocido';
  const channelOf = (id: string) => channels.find((channel) => channel.id === id);
  const meta = (item: ServerMediaItem) =>
    `${authorName(item.authorId)} · #${channelOf(item.channelId)?.name ?? 'canal'} · ${new Date(
      item.createdAt,
    ).toLocaleDateString()}`;
  const goToMessage = (item: ServerMediaItem) => {
    const channel = channelOf(item.channelId);
    if (channel) go({ name: 'channel', server, channel, messageId: item.messageId });
  };

  const renderRow = ({ item }: { item: ServerMediaItem }) => (
    <View style={styles.row}>
      <Pressable
        accessibilityLabel={`${kind === 'video' ? 'Reproducir' : 'Abrir'} ${item.attachment.name}`}
        accessibilityRole="button"
        onPress={() => openFile(item)}
        style={[styles.rowIcon, kind === 'video' && styles.videoIcon]}
      >
        {kind === 'video' ? (
          <PlayIcon color={colors.text} size={18} />
        ) : (
          <FileTextIcon color={colors.textSecondary} size={20} />
        )}
      </Pressable>
      <Pressable onPress={() => openFile(item)} style={styles.rowText}>
        <Text numberOfLines={1} style={styles.name}>
          {item.attachment.name}
        </Text>
        <Text style={styles.hint}>{formatFileSize(item.attachment.sizeBytes)}</Text>
        <Text numberOfLines={1} style={styles.hint}>
          {meta(item)}
        </Text>
      </Pressable>
      <Pressable
        accessibilityLabel={`Ver el mensaje de ${item.attachment.name}`}
        accessibilityRole="link"
        disabled={!channelOf(item.channelId)}
        onPress={() => goToMessage(item)}
        style={styles.messageLink}
      >
        <Text style={styles.link}>Ver mensaje</Text>
      </Pressable>
    </View>
  );

  const renderTile = ({ item }: { item: ServerMediaItem }) => (
    <Pressable
      accessibilityLabel={`Ver ${item.attachment.name}, de ${authorName(item.authorId)}`}
      accessibilityRole="imagebutton"
      onLongPress={() => goToMessage(item)}
      onPress={() => openFile(item)}
      style={[styles.tile, { width: tile, height: tile }]}
    >
      <Image resizeMode="cover" source={{ uri: item.attachment.url }} style={styles.tileImage} />
    </Pressable>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + 14 }]}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Volver al servidor" accessibilityRole="button" onPress={back}>
          <ArrowLeftIcon color={colors.text} size={20} />
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.title}>
            Archivos multimedia
          </Text>
          <Text numberOfLines={1} style={styles.subtitle}>
            {server.name}
          </Text>
        </View>
      </View>

      <View accessibilityRole="tablist" style={styles.tabs}>
        {TABS.map((candidate) => {
          const selected = candidate.kind === kind;
          return (
            <Pressable
              accessibilityLabel={candidate.label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={candidate.kind}
              onPress={() => setKind(candidate.kind)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <TabIcon color={selected ? colors.text : colors.textTertiary} kind={candidate.kind} />
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>
                {candidate.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {media.error ? (
        <View accessibilityRole="alert" style={styles.error}>
          <Text style={styles.errorText}>{media.error}</Text>
          <Pressable accessibilityRole="button" onPress={() => void media.retry()}>
            <Text style={styles.link}>Reintentar</Text>
          </Pressable>
        </View>
      ) : null}

      <FlatList
        // numColumns no puede cambiar en caliente: cada pestaña monta su lista.
        contentContainerStyle={styles.list}
        columnWrapperStyle={kind === 'image' ? styles.tileRow : undefined}
        data={media.items}
        key={kind}
        keyExtractor={itemKey}
        ListEmptyComponent={
          media.loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.textSecondary} />
              <Text style={styles.hint}>Cargando {tab.label.toLowerCase()}…</Text>
            </View>
          ) : media.loaded && !media.error ? (
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>{tab.empty}</Text>
              <Text style={styles.hint}>
                Cuando alguien los mande en un canal que puedas ver, van a aparecer acá.
              </Text>
            </View>
          ) : null
        }
        ListFooterComponent={
          media.nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={media.loading}
              onPress={() => void media.loadMore()}
              style={styles.loadMore}
            >
              {media.loading ? (
                <ActivityIndicator color={colors.textSecondary} />
              ) : (
                <Text style={styles.link}>Cargar más</Text>
              )}
            </Pressable>
          ) : null
        }
        numColumns={kind === 'image' ? COLUMNS : 1}
        onEndReached={() => void media.loadMore()}
        onEndReachedThreshold={0.5}
        renderItem={kind === 'image' ? renderTile : renderRow}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  headerText: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  subtitle: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 14,
  },
  tabs: {
    flexDirection: 'row',
    gap: 6,
    marginHorizontal: PADDING,
    marginBottom: 10,
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  tab: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.sm,
  },
  tabSelected: {
    backgroundColor: colors.panelSunken,
  },
  tabText: {
    color: colors.textTertiary,
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextSelected: {
    color: colors.text,
  },
  list: {
    paddingHorizontal: PADDING,
    paddingBottom: 24,
    gap: GAP,
  },
  tileRow: {
    gap: GAP,
  },
  tile: {
    overflow: 'hidden',
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    marginBottom: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panelElevated,
  },
  rowIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.panelSunken,
  },
  videoIcon: {
    width: 64,
    backgroundColor: '#000000',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    color: colors.text,
    fontSize: 14,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 15,
  },
  messageLink: {
    paddingVertical: spacing.xs,
  },
  link: {
    color: colors.accentHover,
    fontSize: 12,
    fontWeight: '600',
  },
  error: {
    marginHorizontal: PADDING,
    marginBottom: 10,
    padding: 12,
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: 'rgba(229, 72, 77, 0.12)',
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
  },
  center: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  loadMore: {
    alignItems: 'center',
    paddingVertical: 14,
  },
});
