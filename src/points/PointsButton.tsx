import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme';

/** The progress slot overlays the button; its text, size and position never change. */
export function PointsButton({
  label,
  accessibilityLabel,
  primary = false,
  disabled = false,
  busy = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  primary?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[styles.button, primary && styles.primary, (disabled || busy) && styles.disabled]}
    >
      <Text style={styles.text}>{label}</Text>
      {busy && (
        <View style={styles.progress}>
          <ActivityIndicator size="small" color={colors.textStrong} />
        </View>
      )}
    </Pressable>
  );
}
const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.55 },
  text: { color: colors.textStrong, fontWeight: '700', textAlign: 'center', fontSize: 14 },
  progress: { position: 'absolute', right: spacing.xs },
});
