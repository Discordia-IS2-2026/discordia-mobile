import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getUserErrorMessage, serversApi, useAuth } from '@discordia/core';
import type { ServerSummary } from '@discordia/core';

import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

function ServerAvatar({ server }: { server: ServerSummary }) {
  const initial = server.name.charAt(0).toUpperCase();
  if (server.iconUrl) {
    return <Image source={{ uri: server.iconUrl }} style={styles.avatarImage} />;
  }
  return (
    <View style={styles.avatar}>
      <Text style={styles.avatarText}>{initial}</Text>
    </View>
  );
}

export function HomeScreen() {
  const { user, logout } = useAuth();
  const { go } = useNav();
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setServers(await serversApi.list());
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos cargar tus servidores.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLogout = () => {
    Alert.alert('Cerrar sesion', 'Se cierra en todas tus instancias', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Salir', style: 'destructive', onPress: () => logout() },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Discordia</Text>
        <Text style={styles.headerUser}>{user?.name}</Text>
        <Pressable onPress={handleLogout} style={styles.logout}>
          <Text style={styles.logoutText}>Salir</Text>
        </Pressable>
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
        data={servers}
        keyExtractor={(server) => server.id}
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando servidores...</Text>
          ) : error ? null : (
            <Text style={styles.empty}>
              Todavia no estas en ningun servidor. Crea o junate a uno desde la web.
            </Text>
          )
        }
        refreshControl={<RefreshControl onRefresh={load} refreshing={isLoading} />}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => go({ name: 'server', server: item })}
            style={({ pressed }) => [styles.serverCard, pressed && styles.pressed]}
          >
            <ServerAvatar server={item} />
            <View style={styles.serverInfo}>
              <Text style={styles.serverName}>{item.name}</Text>
              <Text style={styles.serverMeta}>Servidor</Text>
            </View>
          </Pressable>
        )}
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
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  headerUser: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'right',
  },
  logout: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.panelElevated,
  },
  logoutText: {
    color: colors.textMuted,
    fontSize: 13,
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
    gap: spacing.md,
  },
  serverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    backgroundColor: colors.panel,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
  },
  avatarText: {
    color: colors.background,
    fontSize: 18,
    fontWeight: '800',
  },
  serverInfo: {
    flex: 1,
  },
  serverName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  serverMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});