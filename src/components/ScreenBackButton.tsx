import { Pressable, StyleSheet, Text } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { colors, spacing } from '../theme';

export function ScreenBackButton({ onPress, disabled = false }: {
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Volver"
      disabled={disabled}
      onPress={onPress}
      style={styles.back}
    >
      <ArrowLeft color={colors.text} size={22} />
      <Text style={styles.text}>Volver</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    minHeight: 48,
    flexShrink: 0,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  text: { color: colors.text, fontSize: 14 },
});
