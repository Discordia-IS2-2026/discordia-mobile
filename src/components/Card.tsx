import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, radius, spacing } from '../theme';

interface CardProps {
  children: ReactNode;
  /** Dibuja el borde sutil de las tarjetas secundarias. */
  outlined?: boolean;
  /** Sin padding interno, para tarjetas que contienen listas. */
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Superficie elevada estándar del diseño. */
export function Card({ children, outlined = false, flush = false, style }: CardProps) {
  return (
    <View
      style={[
        styles.card,
        !flush && styles.padded,
        outlined && styles.outlined,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.panelElevated,
  },
  padded: {
    padding: spacing.lg,
  },
  outlined: {
    borderWidth: 1,
    borderColor: colors.border,
  },
});
