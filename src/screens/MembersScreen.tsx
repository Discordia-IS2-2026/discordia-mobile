import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getUserErrorMessage, ownershipTransfersApi, serversApi, useAuth, useUserProfiles } from '@discordia/core';
import type { ServerMember, ServerSummary } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

interface MembersScreenProps {
  server: ServerSummary;
}

function friendInitial(profileName: string | undefined, fallback: string): string {
  if (!profileName) return fallback.charAt(0).toUpperCase();
  const trimmed = profileName.trim();
  if (!trimmed) return fallback.charAt(0).toUpperCase();
  const words = trimmed.split(/\s+/).slice(0, 2);
  return words
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();
}

export function MembersScreen({ server }: MembersScreenProps) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [members, setMembers] = useState<ServerMember[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(
    async (cursor?: string) => {
      if (!cursor) setIsLoading(true);
      else setIsLoadingMore(true);
      setError(null);
      try {
        const page = await serversApi.listMembers(server.id, cursor);
        setMembers((current) => {
          const known = new Set(current.map((member) => member.membershipId));
          return cursor ? [...current, ...page.data.filter((m) => !known.has(m.membershipId))] : page.data;
        });
        setNextCursor(page.nextCursor);
      } catch (caught) {
        setError(getUserErrorMessage(caught, 'No se pudieron cargar los miembros.'));
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [server.id],
  );

  useEffect(() => {
    setMembers([]);
    void load();
  }, [load, reloadKey]);

  const memberIds = members.map((member) => member.userId);
  const profiles = useUserProfiles(memberIds);

  const askTransfer = (member: ServerMember) => {
    const memberName = profiles[member.userId]?.name ?? member.userId.slice(0, 8);
    Alert.alert('Transferir propiedad', `¿Transferir la propiedad de "${server.name}" a ${memberName}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Transferir',
        style: 'destructive',
        onPress: async () => {
          try {
            await ownershipTransfersApi.create(server.id, member.userId);
            Alert.alert(
              'Solicitud enviada',
              `Se envió una solicitud de transferencia a ${memberName}. Pueden aceptarla o rechazarla.`,
            );
          } catch (caught) {
            Alert.alert('Error', getUserErrorMessage(caught, 'No se pudo enviar la solicitud.'));
          }
        },
      },
    ]);
  };

  const isOwner = user?.id === server.ownerId;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable onPress={() => go({ name: 'server', server, key: Date.now() })} style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Miembros de {server.name}
        </Text>
      </View>

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setReloadKey((current) => current + 1)}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.lg }]}
        data={members}
        keyExtractor={(member) => member.membershipId}
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando miembros...</Text>
          ) : (
            <Text style={styles.empty}>Este servidor no tiene miembros para mostrar.</Text>
          )
        }
        ListFooterComponent={
          nextCursor ? (
            <Pressable disabled={isLoadingMore} onPress={() => void load(nextCursor)} style={styles.loadMore}>
              {isLoadingMore ? (
                <ActivityIndicator color={colors.accent} size="small" />
              ) : (
                <Text style={styles.loadMoreText}>Cargar más</Text>
              )}
            </Pressable>
          ) : null
        }
        renderItem={({ item }) => {
          const memberIsOwner = item.userId === server.ownerId;
          const isCurrentUser = item.userId === user?.id;
          const profile = profiles[item.userId];
          const displayName = isCurrentUser ? 'Vos' : (profile?.name ?? item.userId.slice(0, 8));

          return (
            <Pressable
              disabled={!(isOwner && !memberIsOwner)}
              onPress={() => askTransfer(item)}
              style={({ pressed }) => [
                styles.memberRow,
                isOwner && !memberIsOwner && styles.memberRowActionable,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {friendInitial(profile?.name, item.userId)}
                </Text>
              </View>
              <View style={styles.memberInfo}>
                <Text style={[styles.memberName, isCurrentUser && styles.memberNameMe]}>
                  {isCurrentUser && profile ? profile.name : displayName}
                </Text>
                <Text style={styles.memberMeta}>
                  {isCurrentUser ? 'Tú' : `ID ${item.userId.slice(0, 8)}${memberIsOwner ? ' · Propietario' : ''}`}
                </Text>
              </View>
              {memberIsOwner && <Text style={styles.ownerBadge}>Propietario</Text>}
            </Pressable>
          );
        }}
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
  list: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  memberRowActionable: {
    borderColor: colors.borderStrong,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  memberNameMe: {
    color: colors.accent,
  },
  memberMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  ownerBadge: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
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
  loadMore: {
    marginTop: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  loadMoreText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});