import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { formatTypingText } from '@discordia/core';

import { colors } from '../theme';

const DOT_DELAY_MS = 160;

/** Tres puntos que suben y bajan desfasados (quietos con "reducir movimiento"). */
function Dots() {
  const values = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  // null = todavía no se sabe: quietos hasta confirmar que se puede animar.
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => mounted && setReduceMotion(enabled))
      .catch(() => mounted && setReduceMotion(true));
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion !== false) return;
    const loops = values.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * DOT_DELAY_MS),
          Animated.timing(value, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.delay((2 - index) * DOT_DELAY_MS + 300),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [reduceMotion, values]);

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.dots}>
      {values.map((value, index) => (
        <Animated.View
          key={index}
          style={[
            styles.dot,
            {
              opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
              transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }],
            },
          ]}
        />
      ))}
    </View>
  );
}

/**
 * "Ana está escribiendo…" arriba del campo. Siempre ocupa su línea (vacía si
 * nadie escribe) para que el composer no salte cuando aparece o desaparece.
 */
export function TypingIndicator({ names }: { names: string[] }) {
  const text = formatTypingText(names);
  return (
    <View accessibilityLiveRegion="polite" style={styles.row} testID="typing-indicator">
      {text && (
        <>
          <Dots />
          <Text numberOfLines={1} style={styles.text}>
            {text}
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 16,
    paddingHorizontal: 6,
    // Se come parte del padding de arriba del composer: suma poco alto.
    marginTop: -6,
    marginBottom: 2,
  },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.textMuted },
  text: { flexShrink: 1, color: colors.textMuted, fontSize: 11, lineHeight: 14 },
});
