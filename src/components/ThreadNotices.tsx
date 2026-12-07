import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useThreadUnread } from '@discordia/core';
import type { Message } from '@discordia/core';

import { CheckIcon, MessageSquareIcon, PencilIcon } from './icons';
import { ThreadUnreadIndicator, threadUnreadLabel } from './ThreadUnread';
import { colors, radius, spacing } from '../theme';

/**
 * Aviso del sistema de un hilo, como en Discord: "X inició un hilo: nombre" en
 * el canal padre y "X cambió el nombre del hilo: nombre" dentro del hilo.
 */
export type ThreadNoticeEvent =
  | {
      id: string;
      kind: 'thread-created';
      createdAt: string;
      actorId: string;
      threadName: string;
      onOpenThread: () => void;
      onOpenThreads: () => void;
    }
  | {
      id: string;
      kind: 'thread-renamed';
      createdAt: string;
      actorId: string;
      threadName: string;
    }
  | {
      id: string;
      kind: 'thread-resolved' | 'thread-reopened';
      createdAt: string;
      actorId: string;
    }
  | {
      id: string;
      kind: 'thread-answer-accepted';
      createdAt: string;
      actorId: string;
      /** Mensaje destacado como respuesta: el aviso salta a él. */
      messageId: string;
    };

const time = (iso: string) => {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
};

/**
 * Ubica cada aviso antes del primer mensaje posterior; los que son más nuevos
 * que todos los mensajes van al final. Si queda historial sin cargar, los avisos
 * anteriores al mensaje más viejo esperan a que se cargue.
 */
export function placeThreadNotices(
  messages: readonly Message[],
  events: readonly ThreadNoticeEvent[],
  hasMore: boolean,
): { before: Map<string, ThreadNoticeEvent[]>; trailing: ThreadNoticeEvent[] } {
  const before = new Map<string, ThreadNoticeEvent[]>();
  const oldest = hasMore && messages.length > 0 ? time(messages[0].createdAt) : null;
  const sorted = events
    .filter((event) => oldest === null || time(event.createdAt) >= oldest)
    .sort((a, b) => time(a.createdAt) - time(b.createdAt));
  let next = 0;
  for (const message of messages) {
    const at = time(message.createdAt);
    const group: ThreadNoticeEvent[] = [];
    while (next < sorted.length && time(sorted[next].createdAt) < at) group.push(sorted[next++]);
    if (group.length > 0) before.set(message.messageId, group);
  }
  return { before, trailing: sorted.slice(next) };
}

const formatTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export function ThreadNotice({
  event,
  actorName,
  onJump,
}: {
  event: ThreadNoticeEvent;
  actorName: string;
  /** Ir a un mensaje del hilo (la respuesta destacada). */
  onJump?: (messageId: string) => void;
}) {
  const answerId = event.kind === 'thread-answer-accepted' ? event.messageId : null;
  return (
    <View accessibilityRole="text" style={styles.notice}>
      <View style={styles.noticeIcon}>
        {event.kind === 'thread-created' || event.kind === 'thread-reopened' ? (
          <MessageSquareIcon color={colors.textTertiary} size={16} />
        ) : event.kind === 'thread-renamed' ? (
          <PencilIcon color={colors.textTertiary} size={16} />
        ) : (
          <CheckIcon color={colors.green} size={16} strokeWidth={2} />
        )}
      </View>
      <Text style={styles.noticeText}>
        <Text style={styles.strong}>{actorName}</Text>
        {event.kind === 'thread-created' ? (
          <>
            {' inició un hilo: '}
            <Text onPress={event.onOpenThread} style={styles.strong}>
              {event.threadName}
            </Text>
            {'. '}
            <Text onPress={event.onOpenThreads} style={styles.link}>
              Ver todos los hilos
            </Text>
            {'.'}
          </>
        ) : event.kind === 'thread-renamed' ? (
          <>
            {' cambió el nombre del hilo: '}
            <Text style={styles.strong}>{event.threadName}</Text>
          </>
        ) : event.kind === 'thread-resolved' ? (
          ' marcó el hilo como resuelto.'
        ) : event.kind === 'thread-reopened' ? (
          ' reabrió el hilo.'
        ) : (
          <>
            {' destacó '}
            <Text
              onPress={answerId && onJump ? () => onJump(answerId) : undefined}
              style={styles.answerLink}
            >
              una respuesta
            </Text>
            {'.'}
          </>
        )}
        <Text style={styles.time}>{`  ${formatTime(event.createdAt)}`}</Text>
      </Text>
    </View>
  );
}

/** Tarjeta del hilo que nació de un mensaje, debajo del mensaje original. */
export function MessageThreadCard({
  threadId,
  name,
  archived,
  resolved = false,
  onOpen,
}: {
  /** Id del hilo: su estado de no leídos. */
  threadId: string;
  name: string;
  archived: boolean;
  /** Hilo resuelto (estilo Stack Overflow). */
  resolved?: boolean;
  onOpen: () => void;
}) {
  const unread = useThreadUnread(threadId);
  return (
    <Pressable
      accessibilityLabel={`Abrir el hilo ${name}${threadUnreadLabel(unread)}`}
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.cardIcon}>
        <MessageSquareIcon color={colors.accentHover} size={16} />
      </View>
      <View style={styles.cardText}>
        <Text numberOfLines={1} style={[styles.cardTitle, unread.unread && styles.cardTitleUnread]}>
          {name}
        </Text>
        <Text style={styles.cardMeta}>
          {archived ? 'Hilo archivado' : 'Ver hilo'}
          {resolved && <Text style={styles.cardResolved}> · Resuelto</Text>}
        </Text>
      </View>
      <ThreadUnreadIndicator threadId={threadId} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notice: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    marginBottom: spacing.md,
  },
  // Alineado con el avatar (32 px) de MessageRow.
  noticeIcon: { alignItems: 'center', paddingTop: 2, width: 32 },
  noticeText: { color: colors.textSecondary, flex: 1, fontSize: 14, lineHeight: 20 },
  strong: { color: colors.text, fontWeight: '700' },
  link: { color: colors.accentHover, fontWeight: '600' },
  answerLink: { color: colors.green, fontWeight: '600' },
  time: { color: colors.textTertiary, fontSize: 11 },
  card: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.panelSunken,
    borderColor: colors.border,
    borderRadius: radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    marginLeft: 44,
    marginTop: spacing.sm,
    maxWidth: 320,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  cardPressed: { backgroundColor: colors.panelElevated },
  cardIcon: {
    alignItems: 'center',
    backgroundColor: colors.panelElevated,
    borderRadius: radius.md,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  cardText: { flexShrink: 1 },
  cardTitle: { color: colors.textStrong, fontSize: 14, fontWeight: '600' },
  cardTitleUnread: { fontWeight: '800' },
  cardMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 1 },
  cardResolved: {
    color: colors.green,
    fontWeight: '600',
  },
});
