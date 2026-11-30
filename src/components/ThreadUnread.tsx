import { StyleSheet, View } from 'react-native';

import { useThreadUnread } from '@discordia/core';

import { mentionCountLabel } from '../mentionCount';
import { colors } from '../theme';
import { MentionBadge } from './MentionBadge';

/**
 * Indicador de no leídos de un hilo, con la convención de los canales: contador
 * rojo con las menciones; sin menciones pero con mensajes, un punto; si no, nada.
 * Sale del read-state del hilo (UnreadProvider), en vivo; con el hilo abierto
 * (canal activo) queda en nada.
 */
export function ThreadUnreadIndicator({ threadId }: { threadId: string }) {
  const { unread, mentions } = useThreadUnread(threadId);
  if (!unread) return null;
  if (mentions > 0) return <MentionBadge count={mentions} />;
  return <View accessible accessibilityLabel="tiene mensajes sin leer" style={styles.dot} />;
}

/** Para el accessibilityLabel de la fila: ", 2 menciones", ", tiene mensajes sin leer" o "". */
export function threadUnreadLabel({ unread, mentions }: { unread: boolean; mentions: number }) {
  if (!unread) return '';
  return mentions > 0 ? `, ${mentionCountLabel(mentions)}` : ', tiene mensajes sin leer';
}

const styles = StyleSheet.create({
  dot: { backgroundColor: colors.textStrong, borderRadius: 4, height: 8, width: 8 },
});
