import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, radius } from '../theme';

interface BadgeProps {
  count: number;
  /** Tono del badge. `mention` es el rosa del diseño. */
  tone?: 'mention' | 'accent';
  style?: StyleProp<ViewStyle>;
}

/** Contador compacto para menciones y no leídos. */
export function Badge({ count, tone = 'mention', style }: BadgeProps) {
  if (count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);

  return (
    <View
      accessibilityLabel={`${count} sin leer`}
      style={[
        styles.badge,
        { backgroundColor: tone === 'accent' ? colors.accent : colors.mention },
        style,
      ]}
    >
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: colors.textStrong,
    fontSize: 10,
    fontWeight: '700',
  },
});
