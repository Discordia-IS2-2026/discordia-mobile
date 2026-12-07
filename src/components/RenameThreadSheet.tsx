import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, radius, spacing } from '../theme';

interface RenameThreadSheetProps {
  visible: boolean;
  currentName: string;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (name: string) => void;
}

/** Cambiar el nombre de un hilo (autor o administrador), como en Discord. */
export function RenameThreadSheet({
  visible,
  currentName,
  saving,
  error,
  onClose,
  onSave,
}: RenameThreadSheetProps) {
  const [name, setName] = useState(currentName);
  useEffect(() => {
    if (visible) setName(currentName);
  }, [visible, currentName]);
  const trimmed = name.trim();
  const canSave = !saving && trimmed.length > 0 && trimmed !== currentName;

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityLabel="Cancelar"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.card}>
          <Text style={styles.title}>Renombrar hilo</Text>
          <TextInput
            accessibilityLabel="Nombre del hilo"
            autoFocus
            editable={!saving}
            maxLength={100}
            onChangeText={setName}
            onSubmitEditing={() => {
              if (canSave) onSave(trimmed);
            }}
            placeholder="Nombre del hilo"
            placeholderTextColor={colors.textTertiary}
            returnKeyType="done"
            selectTextOnFocus
            style={styles.input}
            value={name}
          />
          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
              <Text style={styles.cancel}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave }}
              disabled={!canSave}
              onPress={() => onSave(trimmed)}
              style={[styles.button, styles.primary, !canSave && styles.disabled]}
            >
              {saving ? (
                <ActivityIndicator color={colors.textStrong} size="small" />
              ) : (
                <Text style={styles.save}>Guardar</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.panelElevated,
    borderRadius: radius.xl,
    gap: spacing.md,
    padding: spacing.lg,
  },
  title: { color: colors.textStrong, fontSize: 18, fontWeight: '700' },
  input: {
    backgroundColor: colors.input,
    borderColor: colors.border,
    borderRadius: radius.md,
    borderWidth: 1,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  error: { color: colors.danger, fontSize: 13 },
  actions: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'flex-end' },
  button: {
    alignItems: 'center',
    borderRadius: radius.md,
    justifyContent: 'center',
    minWidth: 92,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
  cancel: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  save: { color: colors.textStrong, fontSize: 14, fontWeight: '700' },
});
