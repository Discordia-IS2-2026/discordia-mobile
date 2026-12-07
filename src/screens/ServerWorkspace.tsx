import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  defaultServerChannel,
  getUserErrorMessage,
  serversApi,
  useAuth,
} from '@discordia/core';
import type { Category } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import {
  VisibleChannelsProvider,
  useVisibleChannels,
} from '../useVisibleChannels';
import { ServerFrame } from '../components/ServerFrame';
import { LoadingStatus } from '../components/LoadingStatus';
import { colors, spacing } from '../theme';
import { ChannelScreen } from './ChannelScreen';
import { ServerScreen } from './ServerScreen';

type ServerRoute = Extract<Route, { name: 'server' }>;
type WorkspaceRoute = Extract<Route, { name: 'server' | 'channel' | 'thread' }>;

/** Only data needed to choose the destination belongs on the entry path. */
function ServerEntry({ route }: { route: ServerRoute }) {
  const { go } = useNav();
  const access = useVisibleChannels(route.server.id);
  const insets = useSafeAreaInsets();
  const [categories, setCategories] = useState<{
    revision: number;
    items: Category[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const textChannels = access.channels.filter(
    (channel) => channel.type === 'TEXT',
  );
  const generals = textChannels.filter(
    (channel) => channel.name.trim().toLowerCase() === 'general',
  );
  const needsCategories =
    access.verified &&
    !access.refreshing &&
    !access.error &&
    textChannels.length > 0 &&
    generals.length !== 1;

  useEffect(() => {
    if (!needsCategories) return;
    const controller = new AbortController();
    setError(null);
    serversApi
      .listCategories(route.server.id, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted)
          setCategories({ revision: access.revision, items });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            getUserErrorMessage(
              caught,
              'No pudimos determinar el canal de entrada.',
            ),
          );
        }
      });
    return () => controller.abort();
  }, [needsCategories, route.server.id, access.revision, attempt]);

  useEffect(() => {
    if (
      !access.verified ||
      access.refreshing ||
      access.error ||
      (needsCategories && error)
    )
      return;
    if (textChannels.length === 0) {
      go({ name: 'server', server: route.server }, route);
      return;
    }
    const landing =
      generals.length === 1
        ? generals[0]
        : categories?.revision === access.revision
          ? defaultServerChannel(access.channels, categories.items)
          : undefined;
    if (landing)
      go({ name: 'channel', channel: landing, server: route.server }, route);
  }, [
    access,
    categories,
    error,
    needsCategories,
    generals,
    textChannels.length,
    go,
    route,
  ]);

  const failure = access.error ?? (needsCategories ? error : null);
  return (
    <View style={[styles.entry, { paddingTop: insets.top + spacing.lg }]}>
      <Text style={styles.title}>{route.server.name}</Text>
      {failure ? (
        <>
          <Text accessibilityRole="alert" style={styles.error}>
            {failure}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (access.error) void access.refresh(true);
              else {
                setError(null);
                setAttempt((value) => value + 1);
              }
            }}
          >
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </>
      ) : (
        <LoadingStatus label="Abriendo servidor…" />
      )}
    </View>
  );
}

export function ServerWorkspace({ route }: { route: WorkspaceRoute }) {
  const { user } = useAuth();
  const serverId = route.server.id;
  return (
    <ServerFrame serverId={serverId}>
      <VisibleChannelsProvider
        key={`${user?.id}:${serverId}`}
        serverId={serverId}
      >
        {route.name === 'server' ? (
          route.openDefaultChannel && !route.openSettings ? (
            <ServerEntry key={serverId} route={route} />
          ) : (
            <ServerScreen
              key={`${serverId}:${route.key ?? 0}`}
              server={route.server}
              openSettings={route.openSettings}
              settingsBack={route.settingsBack}
            />
          )
        ) : (
          <ChannelScreen
            key={`${serverId}:${route.name === 'thread' ? route.thread.id : route.channel.id}:${route.messageId ?? ''}`}
            server={route.server}
            channel={route.name === 'thread' ? route.thread : route.channel}
            parentChannel={route.name === 'thread' ? route.parent : undefined}
            initialMessageId={route.messageId}
          />
        )}
      </VisibleChannelsProvider>
    </ServerFrame>
  );
}

const styles = StyleSheet.create({
  entry: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
  },
  title: { color: colors.textStrong, fontSize: 18, fontWeight: '700' },
  error: { color: colors.text, marginVertical: spacing.lg },
  retry: { color: colors.accent },
});
