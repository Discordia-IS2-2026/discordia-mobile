import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  directMessagesApi,
  formatChannelPlace,
  getUserErrorMessage,
  serversApi,
  useAuth,
  useChannelPlaces,
  useNotificationHistory,
  useUnread,
  useUserProfiles,
} from '@discordia/core';
import type { ChannelPlace, NotificationHistoryItem, ServerSummary } from '@discordia/core';

import { MentionBadge } from '../components/MentionBadge';
import { mentionCountLabel, unreadMessagesLabel } from '../mentionCount';
import { useNav } from '../navigation';
import type { NotificationsTab, Route } from '../navigation';
import { formatRelativeTime } from '../relativeTime';
import { colors, radius, spacing } from '../theme';

const TABS: ReadonlyArray<{ id: NotificationsTab; label: string }> = [
  { id: 'unread', label: 'No leídos' },
  { id: 'history', label: 'Historial' },
];

/** Nombres de tus servidores (los ids vienen sin nombre en read-states e historial). */
function useServerNames(): (serverId: string) => string {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    serversApi
      .list(controller.signal)
      .then(setServers)
      .catch(() => {
        // Sin nombres se muestra "Servidor": el tap sigue funcionando.
      });
    return () => controller.abort();
  }, []);
  return (serverId) => servers.find((server) => server.id === serverId)?.name ?? 'Servidor';
}

/**
 * Centro de notificaciones, como el panel de la campana de la web: "No leídos"
 * (canales y DMs sin leer, con "marcar todo como leído") e "Historial"
 * (menciones y DMs de los últimos 30 días). Cada pestaña se monta al elegirla:
 * el historial se recarga cada vez.
 */
export function NotificationsScreen({
  initialTab = 'unread',
  back,
}: {
  initialTab?: NotificationsTab;
  /** La pantalla que abrió la campana; sin ella, el inicio. */
  back?: Route;
}) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<NotificationsTab>(initialTab);
  const serverName = useServerNames();
  const goBack = useCallback(() => go(back ?? { name: 'home' }), [go, back]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [goBack]);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          onPress={goBack}
          style={styles.back}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Notificaciones</Text>
      </View>
      <View style={styles.tabs}>
        {TABS.map((candidate) => {
          const selected = tab === candidate.id;
          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={candidate.id}
              onPress={() => setTab(candidate.id)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>
                {candidate.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {tab === 'unread' ? (
        <UnreadTab bottomInset={insets.bottom} serverName={serverName} back={back} />
      ) : (
        <HistoryTab bottomInset={insets.bottom} serverName={serverName} back={back} />
      )}
    </View>
  );
}

interface TabProps {
  bottomInset: number;
  serverName: (serverId: string) => string;
  /** El "volver" de Notificaciones: se conserva al abrir un canal y regresar. */
  back?: Route;
}

/** Canales sin leer agrupados por servidor y DMs sin leer; el ack-all limpia los dos. */
function UnreadTab({ bottomInset, serverName, back: origin }: TabProps) {
  const { go } = useNav();
  const { user } = useAuth();
  const { unreadByServer, unreadDirects, markAllRead } = useUnread();
  const [isMarking, setIsMarking] = useState(false);
  const [participants, setParticipants] = useState<Record<string, string[]>>({});
  const back: Route = { name: 'notifications', tab: 'unread', back: origin };

  const unreadChannels = useMemo(
    () =>
      unreadByServer.flatMap((server) =>
        server.channels.map((channel) => ({ serverId: server.serverId, channelId: channel.channelId })),
      ),
    [unreadByServer],
  );
  // Los hilos no están en la lista de canales: "Hilo · #padre" (getThread con caché).
  const placeOf = useChannelPlaces(unreadChannels);

  // Participantes de las conversaciones sin leer: el read-state solo trae el id.
  const missingConversationIds = unreadDirects
    .filter((direct) => !(direct.conversationId in participants))
    .map((direct) => direct.conversationId)
    .join(',');
  useEffect(() => {
    if (!missingConversationIds) return;
    const controller = new AbortController();
    for (const conversationId of missingConversationIds.split(',')) {
      directMessagesApi
        .getConversation(conversationId, controller.signal)
        .then((conversation) =>
          setParticipants((current) => ({ ...current, [conversationId]: conversation.participantIds })),
        )
        .catch(() => {
          // Sin participantes se muestra un nombre genérico: el tap sigue funcionando.
        });
    }
    return () => controller.abort();
  }, [missingConversationIds]);
  const peerOf = (conversationId: string) =>
    participants[conversationId]?.find((id) => id !== user?.id);
  const profiles = useUserProfiles(
    unreadDirects.map((direct) => peerOf(direct.conversationId)).filter((id): id is string => Boolean(id)),
  );

  async function handleMarkAll() {
    if (isMarking) return;
    setIsMarking(true);
    try {
      await markAllRead();
    } catch (caught) {
      Alert.alert('Error', getUserErrorMessage(caught, 'No pudimos marcar todo como leído.'));
    } finally {
      setIsMarking(false);
    }
  }

  const isEmpty = unreadByServer.length === 0 && unreadDirects.length === 0;

  return (
    <ScrollView contentContainerStyle={[styles.list, { paddingBottom: bottomInset + spacing.lg }]}>
      <Pressable
        accessibilityRole="button"
        disabled={isEmpty || isMarking}
        onPress={handleMarkAll}
        style={({ pressed }) => [styles.markAll, (isEmpty || isMarking) && styles.disabled, pressed && styles.pressed]}
      >
        <Text style={styles.markAllText}>Marcar todo como leído</Text>
      </Pressable>

      {isEmpty ? (
        <Text style={styles.empty}>No tenés mensajes sin leer.</Text>
      ) : (
        <>
          {unreadDirects.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Mensajes directos</Text>
              {unreadDirects.map((direct) => {
                const peer = peerOf(direct.conversationId);
                const name = (peer && profiles[peer]?.name) || 'Usuario';
                return (
                  <Pressable
                    accessibilityLabel={`${name}, ${unreadMessagesLabel(direct.unreadCount)}`}
                    accessibilityRole="button"
                    key={direct.conversationId}
                    onPress={() => go({ name: 'direct-message', conversationId: direct.conversationId })}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  >
                    <Text numberOfLines={1} style={styles.rowTitle}>
                      {name}
                    </Text>
                    <MentionBadge count={direct.unreadCount} label={unreadMessagesLabel} />
                  </Pressable>
                );
              })}
            </View>
          )}
          {unreadByServer.map((server) => (
            <View key={server.serverId} style={styles.section}>
              <Text style={styles.sectionTitle}>{serverName(server.serverId)}</Text>
              {server.channels.map((channel) => {
                const name = unreadChannelLabel(placeOf(channel.channelId));
                return (
                  <Pressable
                    accessibilityLabel={
                      channel.mentionCount > 0
                        ? `${name}, ${mentionCountLabel(channel.mentionCount)}`
                        : `${name}, tiene mensajes sin leer`
                    }
                    accessibilityRole="button"
                    key={channel.channelId}
                    onPress={() =>
                      go({ name: 'channel-link', serverId: server.serverId, channelId: channel.channelId, back })
                    }
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  >
                    <Text numberOfLines={1} style={styles.rowTitle}>
                      {name}
                    </Text>
                    <MentionBadge count={channel.mentionCount} />
                    <Text style={styles.time}>{formatRelativeTime(channel.lastMessageAt)}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

/** Menciones y DMs de los últimos 30 días, del más nuevo al más viejo. Sin contenido. */
function HistoryTab({ bottomInset, serverName, back: origin }: TabProps) {
  const { go } = useNav();
  const { items, isLoading, isLoadingMore, error, hasMore, hasLoaded, refresh, loadMore, retry } =
    useNotificationHistory();

  // Se monta al abrir la pestaña: cada vez que se abre, primera página fresca.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const userIds = useMemo(
    () => items.map((item) => (item.type === 'mention' ? item.authorId : item.senderId)),
    [items],
  );
  const profiles = useUserProfiles(userIds);
  const mentionChannels = useMemo(
    () => items.flatMap((item) => (item.type === 'mention' ? [item] : [])),
    [items],
  );
  const placeOf = useChannelPlaces(mentionChannels);

  const describe = (item: NotificationHistoryItem): string => {
    if (item.type === 'mention') {
      const author = profiles[item.authorId]?.name ?? 'Alguien';
      return `${author} te mencionó en ${formatChannelPlace(placeOf(item.channelId))}`;
    }
    return `${profiles[item.senderId]?.name ?? 'Alguien'} te mandó un mensaje directo`;
  };

  const open = (item: NotificationHistoryItem) =>
    go(
      item.type === 'mention'
        ? {
            name: 'channel-link',
            serverId: item.serverId,
            channelId: item.channelId,
            // En un hilo, ChannelLinkScreen abre el hilo con scroll a este mensaje.
            messageId: item.messageId,
            back: { name: 'notifications', tab: 'history', back: origin },
          }
        : { name: 'direct-message', conversationId: item.conversationId },
    );

  const isEmpty = hasLoaded && !isLoading && !error && items.length === 0;

  return (
    <FlatList
      contentContainerStyle={[styles.list, { paddingBottom: bottomInset + spacing.lg }]}
      data={items}
      keyExtractor={(item) => item.id}
      ListEmptyComponent={
        isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Cargando historial…</Text>
          </View>
        ) : isEmpty ? (
          <Text style={styles.empty}>No tenés notificaciones de los últimos 30 días.</Text>
        ) : null
      }
      ListFooterComponent={
        <>
          {error && (
            <View style={styles.errorBox}>
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.link}>Reintentar</Text>
              </Pressable>
            </View>
          )}
          {hasMore && !error && (
            <Pressable
              accessibilityRole="button"
              disabled={isLoadingMore}
              onPress={loadMore}
              style={styles.loadMore}
            >
              <Text style={styles.link}>{isLoadingMore ? 'Cargando…' : 'Cargar más'}</Text>
            </Pressable>
          )}
        </>
      }
      renderItem={({ item }) => {
        const title = describe(item);
        const when = formatRelativeTime(item.createdAt);
        return (
          <Pressable
            accessibilityLabel={[title, item.type === 'mention' && serverName(item.serverId), when, !item.read && 'sin leer']
              .filter(Boolean)
              .join(', ')}
            accessibilityRole="button"
            onPress={() => open(item)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            {!item.read && <View style={styles.unreadDot} />}
            <View style={styles.rowText}>
              <Text numberOfLines={2} style={[styles.rowTitle, !item.read && styles.rowTitleUnread]}>
                {title}
              </Text>
              {item.type === 'mention' && <Text style={styles.muted}>{serverName(item.serverId)}</Text>}
            </View>
            <Text style={styles.time}>{when}</Text>
          </Pressable>
        );
      }}
    />
  );
}

/** "# canal" o, en un hilo, "Hilo · #padre" (como el historial). */
function unreadChannelLabel(place: ChannelPlace | undefined): string {
  if (place?.kind === 'channel') return `# ${place.channelName}`;
  if (place) return formatChannelPlace(place);
  return '# canal';
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
  },
  back: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  backText: { color: colors.text, fontSize: 24 },
  title: { flex: 1, color: colors.textStrong, fontSize: 18, fontWeight: '800' },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabSelected: { borderBottomColor: colors.accent },
  tabText: { color: colors.textMuted, fontWeight: '700', fontSize: 14 },
  tabTextSelected: { color: colors.textStrong },
  list: { padding: spacing.lg, gap: spacing.sm },
  section: { gap: spacing.sm, marginTop: spacing.md },
  sectionTitle: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
  },
  pressed: { backgroundColor: colors.panelElevated },
  rowText: { flex: 1, gap: spacing.xs },
  rowTitle: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  rowTitleUnread: { color: colors.textStrong, fontWeight: '800' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text },
  time: { color: colors.textMuted, fontSize: 12 },
  muted: { color: colors.textMuted, fontSize: 12 },
  markAll: {
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
  },
  markAllText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  disabled: { opacity: 0.5 },
  empty: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: spacing.xl,
    lineHeight: 22,
  },
  center: { alignItems: 'center', gap: spacing.md, marginTop: spacing.xl },
  errorBox: { padding: spacing.md, gap: spacing.sm, backgroundColor: '#24191d', borderRadius: radius.md },
  error: { color: '#f08d91', fontSize: 13 },
  link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
  loadMore: { padding: spacing.lg, alignItems: 'center' },
});
