import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import {
  canShowForwardSource,
  filterForwardTargets,
  forwardErrorMessage,
  forwardMessage,
  forwardTargetKey,
  useForwardTargets,
} from '@discordia/core';
import type { ForwardOrigin, ForwardTarget, MessageAttachment } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { ActionSheet } from './ActionSheet';
import { Avatar } from './Avatar';

/** Lo que hace falta del mensaje: sirve para canales y chats privados. */
export interface ForwardSheetMessage {
  messageId: string;
  content: string;
  attachments?: MessageAttachment[];
}

const attachmentsLabel = (attachments: readonly MessageAttachment[]): string =>
  attachments.some((item) => item.kind === 'gif')
    ? 'GIF'
    : attachments.length === 1
      ? '1 archivo adjunto'
      : `${attachments.length} archivos adjuntos`;

/**
 * Reenviar un mensaje (equivale a ForwardMessageModal de web): se elige un chat
 * privado o un canal donde se puede escribir y, si el original es de un canal, si
 * se muestra de qué servidor viene. El origen de un chat privado nunca se muestra.
 */
export function ForwardMessageSheet({
  message,
  origin,
  onClose,
  onForwarded,
}: {
  message: ForwardSheetMessage;
  origin: ForwardOrigin;
  onClose: () => void;
  /** Avisa el destino (p. ej. para un aviso "Mensaje reenviado"). */
  onForwarded?: (target: ForwardTarget) => void;
}) {
  const { targets, loading, error: loadError } = useForwardTargets(true);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ForwardTarget | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El estado tarda un render: con el ref un doble toque no reenvía dos veces.
  const sendingRef = useRef(false);
  const visible = useMemo(() => filterForwardTargets(targets, query), [targets, query]);
  const attachments = message.attachments ?? [];
  const selectedKey = selected ? forwardTargetKey(selected) : null;

  const close = () => {
    if (!sendingRef.current) onClose();
  };

  const send = async () => {
    if (!selected || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      await forwardMessage({ messageId: message.messageId, origin, target: selected, showSource });
      sendingRef.current = false;
      onForwarded?.(selected);
      onClose();
    } catch (caught) {
      setError(forwardErrorMessage(caught));
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <ActionSheet onClose={close} title="Reenviar mensaje" visible>
      <View style={styles.preview}>
        {message.content.length > 0 && (
          <Text numberOfLines={3} style={styles.previewText}>
            {message.content}
          </Text>
        )}
        {attachments.length > 0 && (
          <Text style={styles.previewMeta}>{attachmentsLabel(attachments)}</Text>
        )}
      </View>

      <TextInput
        accessibilityLabel="Buscar destino"
        autoCorrect={false}
        onChangeText={setQuery}
        placeholder="Buscar canales o personas"
        placeholderTextColor={colors.textMuted}
        style={styles.search}
        value={query}
      />

      <ScrollView style={styles.list}>
        {loading && targets.length === 0 ? (
          <Text style={styles.empty}>Cargando destinos…</Text>
        ) : loadError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {loadError}
          </Text>
        ) : visible.length === 0 ? (
          <Text style={styles.empty}>
            {query.trim() ? 'No hay destinos con ese nombre.' : 'No hay a dónde reenviarlo.'}
          </Text>
        ) : (
          visible.map((target) => {
            const key = forwardTargetKey(target);
            const checked = key === selectedKey;
            const title = target.kind === 'dm' ? target.name : `#${target.channelName}`;
            const subtitle = target.kind === 'dm' ? 'Mensaje directo' : target.serverName;
            return (
              <Pressable
                accessibilityLabel={`${title}, ${subtitle}`}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled: sending }}
                disabled={sending}
                key={key}
                onPress={() => setSelected(target)}
                style={({ pressed }) => [
                  styles.target,
                  checked && styles.targetChecked,
                  pressed && styles.targetPressed,
                ]}
              >
                <Avatar
                  id={target.kind === 'dm' ? target.recipientId : target.serverId}
                  initials={target.kind === 'dm' ? 1 : 2}
                  name={target.kind === 'dm' ? target.name : target.serverName}
                  size={32}
                  uri={target.kind === 'dm' ? target.avatarUrl : target.serverIconUrl}
                />
                <View style={styles.targetText}>
                  <Text numberOfLines={1} style={styles.targetTitle}>
                    {target.kind === 'channel' && target.isThread ? `↳ ${target.channelName}` : title}
                  </Text>
                  <Text numberOfLines={1} style={styles.targetSubtitle}>
                    {subtitle}
                  </Text>
                </View>
                <View style={[styles.radio, checked && styles.radioChecked]} />
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {canShowForwardSource(origin) && (
        <View style={styles.sourceRow}>
          <View style={styles.sourceText}>
            <Text style={styles.sourceTitle}>Mostrar de qué servidor viene</Text>
            <Text style={styles.sourceHint}>
              Quien lo reciba va a ver el canal y el servidor del original.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Mostrar de qué servidor viene"
            disabled={sending}
            onValueChange={setShowSource}
            thumbColor={colors.textStrong}
            trackColor={{ false: colors.borderStrong, true: colors.accent }}
            value={showSource}
          />
        </View>
      )}

      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={sending}
          onPress={close}
          style={[styles.button, styles.cancelButton]}
        >
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !selected || sending }}
          disabled={!selected || sending}
          onPress={() => void send()}
          style={[styles.button, styles.sendButton, (!selected || sending) && styles.disabled]}
        >
          <Text style={styles.sendText}>{sending ? 'Reenviando…' : 'Reenviar'}</Text>
        </Pressable>
      </View>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  preview: {
    gap: spacing.xs,
    borderLeftWidth: 3,
    borderLeftColor: colors.borderStrong,
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: colors.panelElevated,
  },
  previewText: {
    color: colors.text,
    fontSize: 13,
  },
  previewMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  search: {
    minHeight: 40,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  list: {
    maxHeight: 280,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  target: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  targetChecked: {
    backgroundColor: 'rgba(124,92,252,0.18)',
  },
  targetPressed: {
    backgroundColor: colors.panelElevated,
  },
  targetText: {
    flex: 1,
    minWidth: 0,
  },
  targetTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  targetSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.borderStrong,
  },
  radioChecked: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sourceText: {
    flex: 1,
  },
  sourceTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  sourceHint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: colors.panelElevated,
  },
  cancelText: {
    color: colors.text,
    fontWeight: '700',
  },
  sendButton: {
    backgroundColor: colors.accent,
  },
  sendText: {
    color: '#ffffff',
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.5,
  },
});
