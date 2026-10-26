import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, radius, spacing } from '../theme';

interface ChipProps {
  label: string;
  /** `selected` usa la superficie elevada; `default` queda sobre el panel. */
  selected?: boolean;
  color?: string;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
}

/** Etiqueta tipo píldora para filtros, roles y conexiones. */
export function Chip({
  label,
  selected = false,
  color,
  backgroundColor,
  style,
}: ChipProps) {
  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: backgroundColor ?? (selected ? colors.panelElevated : colors.panelSunken) },
        style,
      ]}
    >
      <Text style={[styles.text, { color: color ?? (selected ? colors.text : colors.textSecondary) }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '500',
  },
});
