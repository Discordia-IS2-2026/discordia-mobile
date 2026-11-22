import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Message } from '@discordia/core';

import { colors, spacing } from '../theme';
import { PinIcon } from './icons';

interface PinNoticeProps {
  message: Message;
  actorName: string;
  isOwn: boolean;
  /** "este canal" o "este chat". */
  scope: string;
  onJump?: (messageId: string) => void;
  onOpenPins?: () => void;
  /** Quien fijó puede borrar el aviso (mantener presionado). */
  onRemove?: (messageId: string) => void;
}

/** Aviso del sistema "X fijó un mensaje en este canal", como en Discord. */
export function PinNotice({
  message,
  actorName,
  isOwn,
  scope,
  onJump,
  onOpenPins,
  onRemove,
}: PinNoticeProps) {
  const pinnedMessageId = message.system?.pinnedMessageId;
  const askRemove = () =>
    Alert.alert('Eliminar aviso', 'El aviso deja de verse para todos. El mensaje sigue fijado.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => onRemove?.(message.messageId) },
    ]);
  return (
    <Pressable
      accessibilityHint={isOwn && onRemove ? 'Mantené presionado para eliminar el aviso' : undefined}
      accessibilityRole="text"
      delayLongPress={350}
      onLongPress={isOwn && onRemove ? askRemove : undefined}
      style={styles.row}
    >
      <View style={styles.icon}>
        <PinIcon color={colors.textTertiary} size={14} strokeWidth={1.6} />
      </View>
      <Text style={styles.text}>
        <Text style={styles.actor}>{isOwn ? 'Tú' : actorName}</Text>
        {isOwn ? ' fijaste ' : ' fijó '}
        {onJump && pinnedMessageId ? (
          <Text
            accessibilityRole="link"
            onPress={() => onJump(pinnedMessageId)}
            style={styles.actor}
          >
            un mensaje
          </Text>
        ) : (
          'un mensaje'
        )}
        {` en ${scope}.`}
        {onOpenPins && (
          <>
            {' '}
            <Text accessibilityRole="link" onPress={onOpenPins} style={styles.link}>
              Ver todos los fijados
            </Text>
          </>
        )}
        <Text style={styles.time}>
          {'  '}
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </Text>
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  icon: { alignItems: 'center', paddingTop: 3, width: 32 },
  text: { color: colors.textSecondary, flex: 1, fontSize: 13, lineHeight: 19 },
  actor: { color: colors.textStrong, fontWeight: '600' },
  link: { color: colors.accent, fontWeight: '600' },
  time: { color: colors.textTertiary, fontSize: 11 },
});
