import { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getUserErrorMessage, serversApi } from '@discordia/core';

import { useNav } from '../navigation';
import { useServers } from '../servers';
import { colors, radius, spacing } from '../theme';

export function CreateServerModal({ onClose }: { onClose: () => void }) {
  const { go } = useNav();
  const { reload } = useServers();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleCreate() {
    if (!name.trim() || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const server = await serversApi.create({ name: name.trim() });
      await reload();
      onClose();
      go({ name: 'server', server, key: Date.now(), openDefaultChannel: true });
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos crear el servidor.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Crear servidor</Text>
          <Text style={styles.hint}>
            Elegí un nombre para tu servidor. Después vas a poder crear canales y categorías.
          </Text>
          <Text style={styles.label}>Nombre del servidor</Text>
          <TextInput
            autoFocus
            maxLength={50}
            onChangeText={setName}
            onSubmitEditing={handleCreate}
            placeholder="Ej: La comunidad"
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            value={name}
          />
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={isSubmitting || !name.trim()}
              onPress={handleCreate}
              style={({ pressed }) => [
                styles.primaryButton,
                (isSubmitting || !name.trim()) && styles.primaryButtonDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {isSubmitting ? 'Creando...' : 'Crear'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  card: {
    width: '100%',
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.sm,
    backgroundColor: colors.panelElevated,
  },
  title: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    marginTop: spacing.sm,
  },
  input: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.panelSunken,
  },
  error: {
    color: '#f08d91',
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  secondaryButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.full,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '500',
  },
  primaryButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.full,
    backgroundColor: colors.accent,
  },
  primaryButtonDisabled: {
    opacity: 0.5,
  },
  primaryButtonText: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
});
