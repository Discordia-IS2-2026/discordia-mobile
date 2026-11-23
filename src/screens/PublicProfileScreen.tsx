import { useEffect } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  formatCustomStatus,
  useAuth,
  useCommonServers,
  usePublicProfile,
  useUserPresence,
} from '@discordia/core';
import type { UserPresenceStatus } from '@discordia/core';

import { Avatar } from '../components/Avatar';
import { PremiumBadge } from '../premium/PremiumBadge';
import { usePublicPremiumBadges } from '../premium/usePublicPremiumBadges';
import { ArrowLeftIcon } from '../components/icons';
import { toAvatarStatus } from '../presence/avatarStatus';
import { FriendActions } from '../friends/FriendActions';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors, radius, spacing } from '../theme';

const HOME: Route = { name: 'home' };

const PRESENCE_LABEL: Record<UserPresenceStatus, string> = {
  online: 'En línea',
  idle: 'Ausente',
  dnd: 'No molestar',
  offline: 'Desconectado',
};

interface PublicProfileScreenProps {
  userId: string;
  /** A dónde vuelve "‹" (por defecto, al inicio). */
  back?: Route;
}

/**
 * Perfil público de otro usuario (CA1): nombre, foto, descripción, estado de
 * actividad y servidores en común. No muestra email ni datos privados.
 */
export function PublicProfileScreen({ userId, back = HOME }: PublicProfileScreenProps) {
  const { go } = useNav();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { profile, isLoading, notFound, error, reload } = usePublicProfile(userId);
  const {
    servers,
    isLoading: areServersLoading,
    error: serversError,
    reload: reloadServers,
  } = useCommonServers(userId, Boolean(profile));
  const { presence } = useUserPresence([userId]);
  const status = presence[userId] ?? 'offline';
  const isSelf = user?.id.toLowerCase() === userId.toLowerCase();
  const premium = usePublicPremiumBadges(profile && !isLoading ? [userId] : []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      go(back);
      return true;
    });
    return () => subscription.remove();
  }, [go, back]);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          onPress={() => go(back)}
          style={styles.back}
        >
          <ArrowLeftIcon color={colors.text} size={20} />
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Perfil
        </Text>
      </View>

      {isLoading && (
        <View style={styles.state}>
          <ActivityIndicator color={colors.accent} size="large" />
          <Text style={styles.stateText}>Cargando perfil...</Text>
        </View>
      )}

      {!isLoading && notFound && (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Perfil no disponible</Text>
          <Text style={styles.stateText}>Este perfil no está disponible.</Text>
          <Text style={styles.stateText}>La cuenta puede haber sido suspendida o eliminada.</Text>
        </View>
      )}

      {!isLoading && error && (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Perfil no disponible</Text>
          <Text style={styles.stateText}>{error}</Text>
          <Pressable onPress={reload} style={styles.retry}>
            <Text style={styles.retryText}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      {!isLoading && profile && (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        >
          <View style={styles.identity}>
            <Avatar
              name={profile.name}
              size={104}
              status={toAvatarStatus(status)}
              statusBorderColor={colors.background}
              uri={profile.avatar_url}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text style={[styles.name, { flexShrink: 1 }]}>{profile.name}</Text>
              <PremiumBadge premium={premium.badges.get(userId.toLowerCase()) === true} />
            </View>
            {premium.error && (
              <Pressable accessibilityRole="button" onPress={premium.retry}>
                <Text style={{ color: colors.textSecondary }}>
                  No pudimos verificar la insignia. Reintentar
                </Text>
              </Pressable>
            )}
            {formatCustomStatus(profile) ? (
              <Text style={styles.customStatus}>{formatCustomStatus(profile)}</Text>
            ) : null}
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: statusColor(status) }]} />
              <Text style={styles.statusText}>{PRESENCE_LABEL[status]}</Text>
            </View>
            {!isSelf && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Mandar mensaje directo a ${profile.name}`}
                onPress={() => go({ name: 'direct-message', recipientId: userId })}
                style={styles.dmButton}
              >
                <Text style={styles.dmButtonText}>Mandar MD</Text>
              </Pressable>
            )}
            <FriendActions isBot={profile.is_bot} userId={userId} userName={profile.name} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>DESCRIPCIÓN</Text>
            <Text style={styles.bio}>{profile.bio?.trim() ? profile.bio : 'Sin descripción.'}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>SERVIDORES EN COMÚN</Text>
            {areServersLoading && (
              <View style={styles.inlineState}>
                <ActivityIndicator color={colors.accent} size="small" />
                <Text style={styles.stateText}>Cargando servidores...</Text>
              </View>
            )}
            {!areServersLoading && serversError && (
              <View style={styles.inlineState}>
                <Text style={styles.stateText}>{serversError}</Text>
                <Pressable onPress={reloadServers} style={styles.retry}>
                  <Text style={styles.retryText}>Reintentar</Text>
                </Pressable>
              </View>
            )}
            {!areServersLoading && !serversError && servers.length === 0 && (
              <Text style={styles.stateText}>No tienen servidores en común.</Text>
            )}
            {servers.map((server) => (
              <View key={server.id} style={styles.serverRow}>
                <Avatar name={server.name} shape="squircle" size={36} uri={server.iconUrl} />
                <Text numberOfLines={1} style={styles.serverName}>
                  {server.name}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function statusColor(status: UserPresenceStatus): string {
  switch (status) {
    case 'online':
      return colors.statusOnline;
    case 'idle':
      return colors.statusAway;
    case 'dnd':
      return colors.statusDnd;
    default:
      return colors.statusOffline;
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.panel,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  back: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.panelElevated,
  },
  headerTitle: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: '800',
  },
  state: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  stateTitle: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: '700',
  },
  stateText: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  retry: {
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  retryText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  identity: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  name: {
    color: colors.textStrong,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  customStatus: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: radius.full,
  },
  statusText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  dmButton: {
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  dmButtonText: {
    color: colors.textStrong,
    fontSize: 14,
    fontWeight: '600',
  },
  card: {
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  bio: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
  },
  inlineState: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  serverName: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    fontWeight: '500',
  },
});
