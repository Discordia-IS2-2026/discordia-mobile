import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';

export function LoadingStatus({ label }: { label: string }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.container}>
      <ActivityIndicator
        accessibilityLabel={label}
        accessibilityState={{ busy: true }}
        color={colors.accent}
        size="small"
      />
      <Text accessible={false} style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  label: { color: colors.textSecondary, fontSize: 14, flexShrink: 1 },
});
