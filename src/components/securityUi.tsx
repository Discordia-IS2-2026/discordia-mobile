import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, radius, spacing } from '../theme';

// Botón y estilos de la pantalla Seguridad (2FA), compartidos con "Acceso con PIN"
// (SCRUM-48) para que se vean igual.

export function Button({
  label,
  onPress,
  disabled,
  variant = 'secondary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        securityStyles.button,
        variant === 'primary' && securityStyles.buttonPrimary,
        variant === 'danger' && securityStyles.buttonDanger,
        disabled && securityStyles.buttonDisabled,
        pressed && securityStyles.buttonPressed,
      ]}
    >
      <Text style={[securityStyles.buttonText, variant !== 'secondary' && securityStyles.buttonTextStrong]}>
        {label}
      </Text>
    </Pressable>
  );
}

export const securityStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 22,
  },
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    backgroundColor: colors.panel,
  },
  cardHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cardTitle: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: '800',
  },
  eyebrow: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  paragraph: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  statusPill: {
    overflow: 'hidden',
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    color: colors.textSecondary,
    backgroundColor: colors.panelElevated,
    fontSize: 12,
    fontWeight: '700',
  },
  statusPillOn: {
    color: '#a8e6c4',
    backgroundColor: '#16261e',
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: -spacing.sm,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  codeInput: {
    fontSize: 18,
    letterSpacing: 2,
  },
  qr: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: radius.md,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  secret: {
    flex: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    color: colors.text,
    backgroundColor: colors.input,
    fontFamily: 'monospace',
    fontSize: 14,
  },
  warning: {
    borderWidth: 1,
    borderColor: '#6b5a2e',
    borderRadius: radius.md,
    padding: spacing.md,
    color: '#f3dfa8',
    backgroundColor: '#2a2416',
    fontSize: 13,
  },
  codes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.input,
  },
  code: {
    width: '47%',
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 14,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  button: {
    flexGrow: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  buttonPrimary: {
    backgroundColor: colors.accent,
  },
  buttonDanger: {
    backgroundColor: colors.danger,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonText: {
    color: colors.text,
    fontWeight: '700',
  },
  buttonTextStrong: {
    color: '#fff',
    fontWeight: '800',
  },
  errorBox: {
    gap: spacing.sm,
  },
  errorText: {
    color: '#f08d91',
    fontSize: 13,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '800',
  },
  status: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  notice: {
    borderWidth: 1,
    borderColor: '#2f5a45',
    borderRadius: radius.md,
    padding: spacing.md,
    color: '#a8e6c4',
    backgroundColor: '#16261e',
    fontSize: 13,
  },
});
