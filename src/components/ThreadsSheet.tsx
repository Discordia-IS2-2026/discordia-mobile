import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useThreadUnread } from '@discordia/core';
import type { ThreadChannel } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { ThreadUnreadIndicator, threadUnreadLabel } from './ThreadUnread';

interface ThreadsSheetProps {
  visible: boolean;
  threads: ThreadChannel[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  onSelect: (thread: ThreadChannel) => void;
}

/** Lista de hilos activos y archivados del canal abierto. */
export function ThreadsSheet({
  visible,
  threads,
  loading,
  error,
  onClose,
  onRetry,
  onSelect,
}: ThreadsSheetProps) {
  const active = threads.filter((thread) => !thread.archived);
  const archived = threads.filter((thread) => thread.archived);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Cerrar hilos"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Hilos del canal</Text>
              <Text style={styles.subtitle}>
                {active.length} activo{active.length === 1 ? '' : 's'}
                {archived.length > 0 ? ` · ${archived.length} archivado${archived.length === 1 ? '' : 's'}` : ''}
              </Text>
            </View>
            <Pressable accessibilityLabel="Cerrar" onPress={onClose}>
              <Text style={styles.close}>Cerrar</Text>
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.muted}>Cargando hilos…</Text>
            </View>
          ) : error ? (
            <View style={styles.center}>
              <Text style={styles.error}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={onRetry}>
                <Text style={styles.retry}>Reintentar</Text>
              </Pressable>
            </View>
          ) : threads.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.muted}>No hay hilos todavía.</Text>
              <Text style={styles.hint}>
                Mantené presionado un mensaje y elegí “Crear hilo”.
              </Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.list}>
              {[...active, ...archived].map((thread) => (
                <ThreadRow key={thread.id} onSelect={onSelect} thread={thread} />
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

/** Fila de un hilo, con su indicador de no leídos (como un canal). */
function ThreadRow({
  thread,
  onSelect,
}: {
  thread: ThreadChannel;
  onSelect: (thread: ThreadChannel) => void;
}) {
  const unread = useThreadUnread(thread.id);
  return (
    <Pressable
      accessibilityLabel={`${thread.name}${threadUnreadLabel(unread)}`}
      accessibilityRole="button"
      onPress={() => onSelect(thread)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowIcon}>
        <Text style={styles.rowIconText}>#</Text>
      </View>
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowTitle, unread.unread && styles.rowTitleUnread]}>
          {thread.name}
        </Text>
        <Text style={styles.rowMeta}>
          {thread.archived ? 'Archivado' : 'Activo'} ·{' '}
          {new Date(thread.createdAt).toLocaleDateString()}
          {thread.resolved && <Text style={styles.rowResolved}> · Resuelto</Text>}
        </Text>
      </View>
      <ThreadUnreadIndicator threadId={thread.id} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.panelElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '72%',
    paddingBottom: spacing.xl,
    paddingTop: spacing.lg,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerText: { flex: 1 },
  title: { color: colors.textStrong, fontSize: 18, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  close: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  center: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  muted: { color: colors.textSecondary, fontSize: 14 },
  hint: { color: colors.textTertiary, fontSize: 12, textAlign: 'center' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  retry: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  list: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  row: {
    alignItems: 'center',
    borderRadius: radius.lg,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  rowPressed: { backgroundColor: colors.panel },
  rowIcon: {
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  rowIconText: { color: colors.textSecondary, fontSize: 18, fontWeight: '700' },
  rowText: { flex: 1 },
  rowTitle: { color: colors.textStrong, fontSize: 15, fontWeight: '600' },
  rowTitleUnread: { fontWeight: '800' },
  rowMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 2 },
  rowResolved: {
    color: colors.green,
    fontWeight: '600',
  },
});
