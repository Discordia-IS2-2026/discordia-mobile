import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getUserErrorMessage, serversApi } from '@discordia/core';
import type { Category, Channel, ServerSummary } from '@discordia/core';

import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { useAuth } from '@discordia/core';

interface ServerScreenProps {
  server: ServerSummary;
}

export function ServerScreen({ server }: ServerScreenProps) {
  const { go } = useNav();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [loadedChannels, loadedCategories] = await Promise.all([
        serversApi.listChannels(server.id),
        serversApi.listCategories(server.id),
      ]);
      setChannels(loadedChannels);
      setCategories(loadedCategories);
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos cargar los canales.'));
    } finally {
      setIsLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows: Array<{ type: 'category'; category: Category } | { type: 'channel'; channel: Channel }> = [];

  for (const category of categories) {
    const categoryChannels = channels
      .filter((channel) => channel.categoryId === category.id)
      .sort((first, second) => first.position - second.position);
    if (categoryChannels.length === 0) {
      continue;
    }
    rows.push({ type: 'category', category });
    for (const channel of categoryChannels) {
      rows.push({ type: 'channel', channel });
    }
  }

  const uncategorized = channels
    .filter((channel) => channel.categoryId === null)
    .sort((first, second) => first.position - second.position);
  const hasRows = rows.length > 0 || uncategorized.length > 0;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => go({ name: 'home' })} style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          {server.name}
        </Text>
      </View>

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={load}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={styles.list}
        data={[...rows, ...uncategorized.map((channel) => ({ type: 'channel' as const, channel }))]}
        keyExtractor={(row) => (row.type === 'category' ? `cat-${row.category.id}` : `ch-${row.channel.id}`)}
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando canales...</Text>
          ) : (
            <Text style={styles.empty}>Este servidor no tiene canales todavia.</Text>
          )
        }
        refreshControl={<RefreshControl onRefresh={load} refreshing={isLoading} />}
        renderItem={({ item }) =>
          item.type === 'category' ? (
            <Text style={styles.category}>{item.category.name}</Text>
          ) : (
            <Pressable
              onPress={() => go({ name: 'channel', channel: item.channel, server })}
              style={({ pressed }) => [styles.channel, pressed && styles.pressed]}
            >
              <Text style={styles.channelSymbol}>
                {item.channel.type === 'VOICE' ? '🔊' : '#'}
              </Text>
              <Text numberOfLines={1} style={styles.channelName}>
                {item.channel.name}
              </Text>
            </Pressable>
          )
        }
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
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 22,
  },
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  errorBox: {
    margin: spacing.lg,
    borderWidth: 1,
    borderColor: '#58383d',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: '#24191d',
  },
  errorText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  list: {
    padding: spacing.lg,
    gap: spacing.xs,
  },
  category: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  channel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  channelSymbol: {
    color: colors.textMuted,
    fontSize: 16,
    width: 20,
    textAlign: 'center',
  },
  channelName: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});