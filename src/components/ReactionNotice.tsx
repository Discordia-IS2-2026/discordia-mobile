import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme';

/** Same transient, accessible overlay pattern as the permissions confirmation. */
export function useReactionNotice(scope: string) {
  const [notice, setNotice] = useState<{
    scope: string;
    message: string;
    id: number;
  } | null>(null);
  const sequence = useRef(0);
  const show = useCallback(
    (message: string) => {
      setNotice({ scope, message, id: ++sequence.current });
      AccessibilityInfo.announceForAccessibility(message);
    },
    [scope],
  );
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  return { message: notice?.scope === scope ? notice.message : null, show };
}

export function ReactionNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      pointerEvents="none"
      style={styles.toast}
    >
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    bottom: 80,
    left: spacing.md,
    right: spacing.md,
    zIndex: 100,
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: colors.panelSunken,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  text: { color: colors.textStrong, fontSize: 13 },
});
