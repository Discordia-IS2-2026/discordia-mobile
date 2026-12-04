import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { colors, spacing } from '../theme';

export function RefreshButton({ onPress, accessibilityLabel, busy, disabled }: {
  onPress: () => void;
  accessibilityLabel: string;
  busy: boolean;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={styles.button}
    >
      {busy ? (
        <ActivityIndicator color={colors.textSecondary} size="small" />
      ) : (
        <RefreshCw color={colors.textSecondary} size={20} />
      )}
      <Text style={styles.text}>Actualizar</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  text: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
});
