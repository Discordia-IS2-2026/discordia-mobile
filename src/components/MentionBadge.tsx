import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { formatMentionCount, mentionCountLabel } from '../mentionCount';
import { colors } from '../theme';

interface MentionBadgeProps {
  count: number;
  /** Posición según dónde va: esquina del avatar del servidor o fila del canal. */
  style?: StyleProp<ViewStyle>;
  /** Texto accesible; por defecto "N menciones" (los DMs usan "N mensajes sin leer"). */
  label?: (count: number) => string;
  /** Tope visible (por defecto 99): la campana usa 9, como la web. */
  max?: number;
}

/**
 * Badge rojo con un contador (menciones o DMs sin leer), como en la web:
 * distingue "te mencionaron" del punto de actividad sin leer. No se muestra en 0.
 */
export function MentionBadge({ count, style, label = mentionCountLabel, max }: MentionBadgeProps) {
  if (count <= 0) return null;

  return (
    <View accessible accessibilityLabel={label(count)} style={[styles.badge, style]}>
      <Text numberOfLines={1} style={styles.text}>
        {formatMentionCount(count, max)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.mention,
  },
  text: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 14,
  },
});
