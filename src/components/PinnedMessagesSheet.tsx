import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { attachmentsLabel } from '@discordia/core';
import type { PinnedMessage, PublicUser } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { Avatar } from './Avatar';
import { PinIcon } from './icons';

interface PinnedMessagesSheetProps {
  visible: boolean;
  /** Fijados del canal; null mientras no se cargaron. */
  pins: PinnedMessage[] | null;
  loading: boolean;
  error: string | null;
  currentUserId: string | null;
  profiles: Record<string, PublicUser>;
  /** Mensaje del canal sin las menciones crudas (`<@id>` → `@Nombre`). */
  renderContent: (message: PinnedMessage['message']) => string;
  onClose: () => void;
  onRetry: () => void;
  /** Con PIN_MESSAGES (y sin aislamiento): cada fijado ofrece "Desfijar". */
  onUnpin?: (messageId: string) => void;
  onJump: (messageId: string) => void;
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Mensajes fijados del canal abierto, del más reciente al más viejo (como en Discord). */
export function PinnedMessagesSheet({
  visible,
  pins,
  loading,
  error,
  currentUserId,
  profiles,
  renderContent,
  onClose,
  onRetry,
  onUnpin,
  onJump,
}: PinnedMessagesSheetProps) {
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
          accessibilityLabel="Cerrar mensajes fijados"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Mensajes fijados</Text>
              {pins && (
                <Text style={styles.subtitle}>
                  {pins.length} fijado{pins.length === 1 ? '' : 's'}
                </Text>
              )}
            </View>
            <Pressable accessibilityLabel="Cerrar" onPress={onClose}>
              <Text style={styles.close}>Cerrar</Text>
            </Pressable>
          </View>

          {loading && pins === null ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.muted}>Cargando mensajes fijados…</Text>
            </View>
          ) : error && pins === null ? (
            <View style={styles.center}>
              <Text style={styles.error}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={onRetry}>
                <Text style={styles.retry}>Reintentar</Text>
              </Pressable>
            </View>
          ) : !pins || pins.length === 0 ? (
            <View style={styles.center}>
              <PinIcon size={28} />
              <Text style={styles.muted}>Este canal no tiene mensajes fijados.</Text>
              <Text style={styles.hint}>
                {onUnpin
                  ? 'Mantené presionado un mensaje y elegí “Fijar mensaje”.'
                  : 'Cuando alguien fije un mensaje, va a aparecer acá.'}
              </Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.list}>
              {error && <Text style={styles.inlineError}>{error}</Text>}
              {pins.map(({ messageId, message, pinnedAt, pinnedBy }) => {
                const author = profiles[message.authorId];
                const authorName =
                  message.authorId === currentUserId
                    ? 'Tú'
                    : (author?.name?.trim() || 'Usuario desconocido');
                const pinnerName =
                  pinnedBy === currentUserId ? 'vos' : (profiles[pinnedBy]?.name ?? 'alguien');
                const attachments = message.attachments?.length ?? 0;
                const isGif = attachmentsLabel(message.attachments) === 'GIF';
                const text = message.poll
                  ? `Encuesta: ${message.poll.question}`
                  : renderContent(message);
                return (
                  <View key={messageId} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Avatar
                        id={message.authorId}
                        name={author?.name?.trim() || authorName}
                        size={32}
                        uri={author?.avatar_url ?? null}
                      />
                      <Text numberOfLines={1} style={styles.author}>
                        {authorName}
                      </Text>
                      <Text style={styles.meta}>{shortDate(message.createdAt)}</Text>
                    </View>
                    {text.length > 0 && (
                      <Text numberOfLines={6} style={styles.content}>
                        {text}
                      </Text>
                    )}
                    {attachments > 0 && (
                      <Text style={styles.meta}>
                        {isGif
                          ? 'GIF'
                          : attachments === 1
                            ? '1 archivo adjunto'
                            : `${attachments} archivos adjuntos`}
                      </Text>
                    )}
                    <Text style={styles.meta}>
                      Fijado por {pinnerName} el {shortDate(pinnedAt)}
                      {message.edited ? ' · editado' : ''}
                    </Text>
                    <View style={styles.actions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => onJump(messageId)}
                        style={styles.action}
                      >
                        <Text style={styles.actionText}>Ir al mensaje</Text>
                      </Pressable>
                      {onUnpin && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => onUnpin(messageId)}
                          style={styles.action}
                        >
                          <Text style={styles.actionText}>Desfijar</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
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
    maxHeight: '80%',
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
  inlineError: { color: colors.danger, fontSize: 12, paddingBottom: spacing.sm },
  retry: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  list: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    gap: 4,
    padding: spacing.md,
  },
  cardHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  author: { color: colors.textStrong, flexShrink: 1, fontSize: 14, fontWeight: '700' },
  meta: { color: colors.textTertiary, fontSize: 11 },
  content: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: spacing.lg, justifyContent: 'flex-end', marginTop: 4 },
  action: { paddingVertical: 4 },
  actionText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
