import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { messagesApi, pressComponentErrorMessage } from '@discordia/core';
import type { MessageComponent } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

interface MessageComponentsProps {
  channelId: string;
  messageId: string;
  components?: MessageComponent[];
  /** Aislado u otra restricción: los botones se ven pero no se pueden tocar. */
  disabledReason?: string | null;
}

/**
 * Botones que puso un bot en su mensaje (p. ej. ⏯️ ⏭️ del reproductor de
 * música). Tocar uno le avisa al bot; lo que pase después llega como mensajes
 * nuevos del bot.
 */
export function MessageComponents({
  channelId,
  messageId,
  components,
  disabledReason = null,
}: MessageComponentsProps) {
  const [pressing, setPressing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!components?.length) return null;

  const press = async (componentId: string) => {
    setPressing(componentId);
    setError(null);
    try {
      await messagesApi.pressComponent(channelId, messageId, componentId);
    } catch (pressError) {
      setError(pressComponentErrorMessage(pressError));
    } finally {
      setPressing(null);
    }
  };

  const disabled = pressing !== null || Boolean(disabledReason);
  return (
    <View>
      <View accessibilityLabel="Botones del mensaje" style={styles.row}>
        {components.map((component) => (
          <Pressable
            accessibilityHint={disabledReason ?? undefined}
            accessibilityLabel={component.label}
            accessibilityRole="button"
            accessibilityState={{ disabled, busy: pressing === component.id }}
            disabled={disabled}
            hitSlop={4}
            key={component.id}
            onPress={() => void press(component.id)}
            style={({ pressed }) => [
              styles.button,
              pressed && styles.buttonPressed,
              disabled && styles.buttonDisabled,
            ]}
          >
            <Text style={component.emoji ? styles.emoji : styles.label}>
              {component.emoji ?? component.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  button: {
    alignItems: 'center',
    backgroundColor: colors.panelElevated,
    borderColor: colors.border,
    borderRadius: radius.sm,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 40,
    minWidth: 48,
    paddingHorizontal: 14,
  },
  buttonPressed: { backgroundColor: colors.borderStrong },
  buttonDisabled: { opacity: 0.5 },
  emoji: { fontSize: 18 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
});
