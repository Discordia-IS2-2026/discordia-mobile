import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  getUserErrorMessage,
  ownershipTransfersApi,
  useAuth,
  useOwnershipTransfers,
  useUserProfiles,
} from '@discordia/core';
import type { ServerSummary, UserOwnershipTransfer } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNav } from '../navigation';
import { useServers } from '../servers';
import { colors, radius, spacing } from '../theme';

interface OwnershipTransfersScreenProps {
  serverId?: string;
  server?: ServerSummary;
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pendiente',
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
  CANCELLED: 'Cancelada',
};

export function OwnershipTransfersScreen({
  serverId,
  server: serverProp,
}: OwnershipTransfersScreenProps) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { servers } = useServers();
  const { markRead, onUpdated, reload: reloadPending } = useOwnershipTransfers();
  // Desde un push llega solo el id: el servidor sale de tu lista (título y "volver").
  const server =
    serverProp ?? (serverId ? servers.find((candidate) => candidate.id === serverId) : undefined);

  const [transfers, setTransfers] = useState<UserOwnershipTransfer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await ownershipTransfersApi.listMine();
      const all = response.data;
      setTransfers(serverId ? all.filter((transfer) => transfer.serverId === serverId) : all);
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No se pudieron cargar las transferencias.'));
    } finally {
      setIsLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  // Abrir las transferencias deja leídos sus avisos (el punto de la campana).
  useEffect(() => {
    void markRead();
  }, [markRead]);

  // Mientras está abierta, cada cambio (del otro usuario o de otro dispositivo) la refresca.
  useEffect(() => onUpdated(() => void load()), [onUpdated, load]);

  const ids = transfers.flatMap((transfer) => [transfer.fromOwnerId, transfer.toUserId]);
  const profiles = useUserProfiles(ids);

  const runAction = async (title: string, action: () => Promise<unknown>) => {
    try {
      await action();
      // El contador de pendientes (Ajustes del servidor y la flechita) se actualiza ya.
      reloadPending();
      setReloadKey((current) => current + 1);
    } catch (caught) {
      Alert.alert('Error', getUserErrorMessage(caught, `No se pudo ${title.toLowerCase()}.`));
    }
  };

  const confirmAction = (transfer: UserOwnershipTransfer, action: 'accept' | 'reject' | 'cancel') => {
    const labels = {
      accept: 'Aceptar',
      reject: 'Rechazar',
      cancel: 'Cancelar',
    };
    const verbs = {
      accept: 'aceptar',
      reject: 'rechazar',
      cancel: 'cancelar la solicitud',
    };
    Alert.alert(`${labels[action]} transferencia`, `¿Queres ${verbs[action]} la transferencia del servidor "${transfer.serverName}"?`, [
      { text: 'Cerrar', style: 'cancel' },
      {
        text: labels[action],
        style: action === 'accept' ? 'default' : 'destructive',
        onPress: () => {
          const call =
            action === 'accept'
              ? ownershipTransfersApi.accept(transfer.serverId, transfer.id)
              : action === 'reject'
                ? ownershipTransfersApi.reject(transfer.serverId, transfer.id)
                : ownershipTransfersApi.cancel(transfer.serverId, transfer.id);
          void runAction(labels[action], () => call);
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          onPress={() => go(server ? { name: 'server', server, key: Date.now() } : { name: 'home' })}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>
          {server ? `Transferencias · ${server.name}` : 'Transferencias de propiedad'}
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
        data={transfers}
        keyExtractor={(transfer) => transfer.id}
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando transferencias...</Text>
          ) : (
            <Text style={styles.empty}>No tenes transferencias pendientes por ahora.</Text>
          )
        }
        renderItem={({ item }) => {
          const isIncoming = item.toUserId === user?.id;
          const isOutgoing = item.fromOwnerId === user?.id;
          const canAct = item.status === 'PENDING' && (isIncoming || isOutgoing);
          const otherId = isIncoming ? item.fromOwnerId : item.toUserId;
          const otherName = profiles[otherId]?.name ?? otherId.slice(0, 8);
          const statusColor = item.status === 'PENDING' ? '#f2b14b' : item.status === 'ACCEPTED' ? colors.green : colors.textMuted;

          return (
            <View style={styles.card}>
              <Text style={styles.serverName}>{item.serverName}</Text>
              <Text style={styles.meta}>
                {isIncoming ? 'Solicitada por' : 'Recibirá'} {otherName} ·{' '}
                <Text style={{ color: statusColor }}>{STATUS_LABEL[item.status]}</Text>
              </Text>
              {canAct && (
                <View style={styles.actions}>
                  {isIncoming && (
                    <>
                      <Pressable onPress={() => confirmAction(item, 'accept')} style={styles.acceptButton}>
                        <Text style={styles.acceptButtonText}>Aceptar</Text>
                      </Pressable>
                      <Pressable onPress={() => confirmAction(item, 'reject')} style={styles.rejectButton}>
                        <Text style={styles.rejectButtonText}>Rechazar</Text>
                      </Pressable>
                    </>
                  )}
                  {isOutgoing && (
                    <Pressable onPress={() => confirmAction(item, 'cancel')} style={styles.rejectButton}>
                      <Text style={styles.rejectButtonText}>Cancelar</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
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
    gap: spacing.md,
  },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  serverName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  meta: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  acceptButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  acceptButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  rejectButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  rejectButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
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
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});