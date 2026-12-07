import { Pressable, StyleSheet, Text, TextInput } from 'react-native';

import { colors, radius, spacing } from '../theme';
import { ActionSheet } from './ActionSheet';

/** Mismo límite que el envío (messaging: de 1 a 2000 caracteres). */
export const MESSAGE_MAX_LENGTH = 2000;

interface EditMessageSheetProps {
  visible: boolean;
  value: string;
  saving: boolean;
  /** El texto se puede guardar (no está vacío ni se pasa del límite). */
  canSave: boolean;
  error: string | null;
  onChange: (value: string) => void;
  onSave: () => void;
  /** Cancelar, tocar afuera o volver atrás. No se llama mientras guarda. */
  onClose: () => void;
}

/** Editar un mensaje propio: la misma hoja en los canales y en los mensajes directos. */
export function EditMessageSheet({
  visible,
  value,
  saving,
  canSave,
  error,
  onChange,
  onSave,
  onClose,
}: EditMessageSheetProps) {
  const close = () => {
    if (!saving) onClose();
  };
  return (
    <ActionSheet onClose={close} title="Editar mensaje" visible={visible}>
      <TextInput
        accessibilityLabel="Editar mensaje"
        editable={!saving}
        maxLength={MESSAGE_MAX_LENGTH}
        multiline
        onChangeText={onChange}
        style={styles.input}
        value={value}
      />
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: saving || !canSave }}
        disabled={saving || !canSave}
        onPress={onSave}
        style={[styles.action, !canSave && styles.disabled]}
      >
        <Text style={styles.actionText}>{saving ? 'Guardando…' : 'Guardar'}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={saving}
        onPress={close}
        style={styles.action}
      >
        <Text style={styles.cancelText}>Cancelar</Text>
      </Pressable>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  input: {
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 80,
    maxHeight: 180,
  },
  error: { color: '#f08d91', fontSize: 13 },
  action: {
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  disabled: { opacity: 0.5 },
  actionText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  cancelText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
});
