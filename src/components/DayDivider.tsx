import { StyleSheet, Text, View } from 'react-native';

import { formatDayKey } from '../messageDays';
import { colors } from '../theme';

/**
 * Línea con la fecha entre mensajes de días distintos (como el DayDivider de la web:
 * líneas finas a los lados y la fecha chica en semi-negrita en el medio).
 */
export function DayDivider({ day }: { day: string }) {
  const label = formatDayKey(day);
  if (!label) return null;
  return (
    <View accessible accessibilityLabel={label} style={styles.row} testID={`day:${day}`}>
      <View style={styles.line} />
      <Text style={styles.label}>{label}</Text>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 10,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  label: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
});
