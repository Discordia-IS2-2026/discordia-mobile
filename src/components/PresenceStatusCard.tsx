import { Pressable, StyleSheet, Text, View } from 'react-native';

import { usePresenceControls } from '@discordia/core';
import type { PresenceChoice } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

// CA3: la elección manual. `auto` = en línea / ausente según la actividad.
const OPTIONS: { value: PresenceChoice; label: string; description: string; color: string }[] = [
  { value: 'auto', label: 'En línea', description: 'Automático según tu actividad', color: colors.statusOnline },
  { value: 'dnd', label: 'No molestar', description: 'Los demás te ven ocupado', color: colors.statusDnd },
  { value: 'invisible', label: 'Invisible', description: 'Apareces desconectado para los demás', color: colors.statusOffline },
];

/** CA3: elegir cómo te ven los demás. Dura mientras la sesión esté activa. */
export function PresenceStatusCard() {
  const { choice, setChoice } = usePresenceControls();

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Estado</Text>
      {OPTIONS.map((option) => {
        const selected = choice === option.value;
        return (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            key={option.value}
            onPress={() => setChoice(option.value)}
            style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}
          >
            <View style={[styles.dot, { backgroundColor: option.color }]} />
            <View style={styles.optionText}>
              <Text style={styles.optionLabel}>{option.label}</Text>
              <Text style={styles.optionDescription}>{option.description}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 480,
    padding: spacing.xl,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  title: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  optionSelected: {
    backgroundColor: colors.background,
  },
  pressed: {
    opacity: 0.7,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  optionText: {
    flex: 1,
  },
  optionLabel: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: '600',
  },
  optionDescription: {
    color: colors.textMuted,
    fontSize: 12,
  },
});
