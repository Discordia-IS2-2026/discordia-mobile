import { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ApiError,
  invitesApi,
  getUserErrorMessage,
  useAuth,
  useMembershipEvents,
  useNotificationSettings,
  useUnread,
} from '@discordia/core';
import type { InvitePreview, ServerSummary } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '../components/Avatar';
import { CreateServerModal } from '../components/CreateServerModal';
import { getJoinErrorMessage } from '../bans';
import { MentionBadge } from '../components/MentionBadge';
import { MutedIcon } from '../components/MutedIcon';
import { ServerRail } from '../components/ServerRail';
import { BellIcon, MessageSquareIcon, PlusIcon } from '../components/icons';
import { mentionCountLabel, unreadMessagesLabel } from '../mentionCount';
import { useNav } from '../navigation';
import { useServers } from '../servers';
import { unregisterForPush } from '../push/unregisterForPush';
import { colors, radius, spacing } from '../theme';

function ServerAvatar({ server, size = 48 }: { server: ServerSummary; size?: number }) {
  const initial = server.name.charAt(0).toUpperCase();
  if (server.iconUrl) {
    return <Image source={{ uri: server.iconUrl }} style={[styles.avatarImage, { width: size, height: size }]} />;
  }
  return (
    <View style={[styles.avatar, { width: size, height: size }]}>
      <Text style={styles.avatarText}>{initial}</Text>
    </View>
  );
}

function JoinServerModal({ onClose }: { onClose: () => void }) {
  const { go } = useNav();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  async function handlePreview() {
    if (!code.trim() || isLoading) return;
    setError(null);
    setIsLoading(true);
    setPreview(null);
    try {
      setPreview(await invitesApi.preview(code.trim()));
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'Ese código de invitación no es válido.'));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleJoin() {
    if (!code.trim() || isJoining) return;
    setError(null);
    setIsJoining(true);
    try {
      const result = await invitesApi.join(code.trim());
      onClose();
      go({
        name: 'server',
        server: { id: result.serverId, name: preview?.serverName ?? 'Servidor', iconUrl: preview?.serverIconUrl ?? null, ownerId: '' },
        key: Date.now(),
      });
    } catch (caught) {
      setError(getJoinErrorMessage(caught));
    } finally {
      setIsJoining(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Unirse a un servidor</Text>
          <Text style={styles.modalHint}>
            Ingresa el código de invitación que te compartió el dueño del servidor.
          </Text>
          <Text style={styles.label}>Código de invitación</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={(value) => {
              setCode(value);
              setPreview(null);
            }}
            onSubmitEditing={handlePreview}
            placeholder="abcd-efgh"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={code}
          />

          {preview && (
            <View style={styles.preview}>
              <ServerAvatar server={{ id: preview.serverId, name: preview.serverName, iconUrl: preview.serverIconUrl, ownerId: '' }} size={40} />
              <View style={styles.previewInfo}>
                <Text style={styles.previewName}>{preview.serverName}</Text>
                <Text style={styles.previewMeta}>Vas a ver sus canales y unirte a la conversación.</Text>
              </View>
            </View>
          )}

          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}

          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            {preview ? (
              <Pressable
                disabled={isJoining}
                onPress={handleJoin}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>{isJoining ? 'Uniendo...' : 'Unirme'}</Text>
              </Pressable>
            ) : (
              <Pressable
                disabled={isLoading || !code.trim()}
                onPress={handlePreview}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>{isLoading ? 'Buscando...' : 'Ver código'}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function HomeScreen() {
  const { user, logout } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { servers, loading: isLoading, error, reload, removeServer } = useServers();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isJoinOpen, setIsJoinOpen] = useState(false);
  const {
    unreadServerIds,
    serverMentionCount,
    totalMentionCount,
    totalDirectUnreadCount,
    markAllRead,
  } = useUnread();
  const { serverSetting } = useNotificationSettings();
  // "Marcar todo" limpia canales y DMs (el ack-all es uno solo): con cualquiera de los dos.
  const hasUnread = unreadServerIds.size > 0 || totalDirectUnreadCount > 0;
  const notificationCount = totalMentionCount + totalDirectUnreadCount;
  const notificationsLabel = [
    'Notificaciones',
    totalMentionCount > 0 && mentionCountLabel(totalMentionCount),
    totalDirectUnreadCount > 0 && unreadMessagesLabel(totalDirectUnreadCount),
  ]
    .filter(Boolean)
    .join(', ');
  const directsLabel =
    totalDirectUnreadCount > 0
      ? `Mensajes directos, ${unreadMessagesLabel(totalDirectUnreadCount)}`
      : 'Mensajes directos';
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const load = useCallback(() => {
    void reload();
  }, [reload]);

  // Lo vetaron o salió desde otro dispositivo: el servidor deja de estar en la lista
  // sin esperar a recargar. El aviso y la navegación los hace MembershipRevocationWatcher.
  useMembershipEvents({
    onRevoked: (event) => {
      removeServer(event.serverId);
    },
  });

  // Optimista: los indicadores se limpian ya; si el servidor falla, core los
  // repone en el próximo GET y avisamos.
  async function handleMarkAllRead() {
    if (isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await markAllRead();
    } catch (caught) {
      Alert.alert('Error', getUserErrorMessage(caught, 'No pudimos marcar todo como leído.'));
    } finally {
      setIsMarkingAll(false);
    }
  }

  const handleLogout = () => {
    Alert.alert('Cerrar sesión', 'Se cierra en todas tus instancias', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Salir',
        style: 'destructive',
        // Primero la baja del push (necesita el token de acceso), después el logout.
        // unregisterForPush nunca rechaza ni tarda más de 3 s.
        onPress: async () => {
          await unregisterForPush();
          logout();
        },
      },
    ]);
  };

  return (
    <View style={styles.shell}>
      <ServerRail />
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Discordia</Text>
            <Text style={styles.headerSubtitle}>
              {servers.length} {servers.length === 1 ? 'servidor' : 'servidores'}
            </Text>
          </View>
          <Pressable
            accessibilityLabel={notificationsLabel}
            accessibilityRole="button"
            onPress={() => go({ name: 'notifications' })}
          >
            <BellIcon size={18} />
            <MentionBadge
              count={notificationCount}
              label={(count) => (count === 1 ? '1 notificación' : `${count} notificaciones`)}
              style={styles.bellBadge}
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Tu perfil"
            accessibilityRole="button"
            onPress={() => go({ name: 'profile' })}
          >
            <Avatar name={user?.name ?? '?'} size={32} shape="circle" />
          </Pressable>
        </View>

        <View style={styles.quickRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setIsCreateOpen(true)}
            style={styles.quickAction}
          >
            <PlusIcon color={colors.textSecondary} size={14} strokeWidth={1.4} />
            <Text style={styles.quickActionText}>Crear servidor</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setIsJoinOpen(true)}
            style={styles.quickAction}
          >
            <Text style={styles.quickActionText}>Unirse con código</Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityLabel={directsLabel}
          accessibilityRole="button"
          onPress={() => go({ name: 'direct-messages' })}
          style={({ pressed }) => [styles.directRow, pressed && styles.pressed]}
        >
          <View style={styles.directIcon}>
            <MessageSquareIcon color={colors.text} size={18} />
          </View>
          <View style={styles.serverInfo}>
            <Text style={styles.serverName}>Mensajes directos</Text>
            <Text style={styles.serverMeta}>Conversaciones privadas</Text>
          </View>
          <MentionBadge count={totalDirectUnreadCount} label={unreadMessagesLabel} />
        </Pressable>

        {hasUnread && (
          <Pressable
            accessibilityRole="button"
            disabled={isMarkingAll}
            onPress={handleMarkAllRead}
            style={({ pressed }) => [styles.markAllButton, pressed && styles.pressed]}
          >
            <Text style={styles.quickActionText}>Marcar todo como leído</Text>
          </Pressable>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={load}>
              <Text style={styles.retry}>Reintentar</Text>
            </Pressable>
          </View>
        )}

        <FlatList
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.lg }]}
          data={servers}
          keyExtractor={(server) => server.id}
          ListHeaderComponent={
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionLabel}>SERVIDORES</Text>
              <Text style={styles.sectionCount}>{servers.length}</Text>
            </View>
          }
          ListEmptyComponent={
            isLoading ? (
              <Text style={styles.empty}>Cargando servidores...</Text>
            ) : error ? null : (
              <Text style={styles.empty}>
                Todavía no estás en ningún servidor. Crea uno o unite con un código de invitación.
              </Text>
            )
          }
          refreshControl={<RefreshControl onRefresh={load} refreshing={isLoading} />}
          renderItem={({ item }) => {
            const meta = item.ownerId === user?.id ? 'Servidor propio' : 'Servidor';
            const unread = unreadServerIds.has(item.id);
            const mentions = serverMentionCount(item.id);
            // Silenciado: solo la campana tachada; el nombre, el punto y el badge no cambian.
            const muted = serverSetting(item.id)?.muted ?? false;
            const label = [
              item.name,
              meta,
              muted && 'silenciado',
              unread && 'tiene mensajes sin leer',
              mentions > 0 && mentionCountLabel(mentions),
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <Pressable
                accessibilityLabel={unread || muted || mentions > 0 ? label : undefined}
                onPress={() => go({ name: 'server', server: item, key: Date.now() })}
                style={({ pressed }) => [styles.serverCard, pressed && styles.pressed]}
              >
                <View style={styles.avatarWrap}>
                  <ServerAvatar server={item} size={40} />
                  <MentionBadge count={mentions} style={styles.serverMentionBadge} />
                </View>
                <View style={styles.serverInfo}>
                  <Text numberOfLines={1} style={[styles.serverName, unread && styles.serverNameUnread]}>
                    {item.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.serverMeta}>
                    {unread ? 'Mensajes sin leer' : meta}
                  </Text>
                </View>
                {muted && <MutedIcon size={16} />}
                {unread && (
                  <View accessible accessibilityLabel="tiene mensajes sin leer" style={styles.unreadDot} />
                )}
              </Pressable>
            );
          }}
        />

      {isCreateOpen && <CreateServerModal onClose={() => setIsCreateOpen(false)} />}
      {isJoinOpen && <JoinServerModal onClose={() => setIsJoinOpen(false)} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.panel,
  },
  container: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.panelSunken,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  headerSubtitle: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 12,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  quickAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    backgroundColor: colors.panelElevated,
  },
  quickActionText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  directRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginTop: 12,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.panelElevated,
  },
  directIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelSunken,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 6,
  },
  sectionLabel: {
    color: colors.accentSoft,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  sectionCount: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
  },
  userChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  userChipBadge: {
    color: colors.background,
    fontSize: 12,
    fontWeight: '800',
    width: 26,
    height: 26,
    borderRadius: radius.lg,
    textAlign: 'center',
    lineHeight: 26,
    backgroundColor: colors.avatar,
    overflow: 'hidden',
  },
  userChipName: {
    color: colors.textMuted,
    fontSize: 13,
    maxWidth: 160,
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
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  actionButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
  },
  directsButton: {
    flex: 0,
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  bell: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  bellIcon: {
    fontSize: 18,
  },
  // Como el de los servidores: sobresale de la esquina, con borde del color del header.
  // El borde de 2 se suma afuera del badge de 18 (MentionBadge): si no se agranda la
  // caja, el número queda sin lugar y se corre a la derecha (y se corta).
  bellBadge: {
    position: 'absolute',
    right: -8,
    top: -8,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: colors.panel,
  },
  actionText: {
    color: colors.textMuted,
    fontSize: 13,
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
  list: {
    paddingHorizontal: 12,
    paddingTop: 4,
    gap: 2,
  },
  serverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.panel,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  avatarWrap: {
    position: 'relative',
  },
  // Sobresale del avatar, con un borde del color de la tarjeta para separarlo. Mismo
  // ajuste que bellBadge: la caja crece por el borde para no apretar el número.
  serverMentionBadge: {
    position: 'absolute',
    right: -8,
    bottom: -8,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: colors.panel,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarImage: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
  },
  avatarText: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: '600',
  },
  serverInfo: {
    flex: 1,
  },
  serverName: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  serverNameUnread: {
    color: colors.textStrong,
    fontWeight: '600',
  },
  // Como en el rail de la web: punto claro.
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.text,
  },
  markAllButton: {
    alignSelf: 'flex-start',
    marginHorizontal: 12,
    marginTop: 10,
    paddingVertical: 4,
  },
  serverMeta: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  modalTitle: {
    color: colors.textStrong,
    fontSize: 18,
    fontWeight: '800',
  },
  modalHint: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
    marginTop: spacing.sm,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  secondaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  previewInfo: {
    flex: 1,
  },
  previewName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  previewMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
});
