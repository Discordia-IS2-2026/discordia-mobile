import { useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { getUserErrorMessage } from "@discordia/core";
import type {
  NotificationLevel,
  NotificationSettingInput,
} from "@discordia/core";

import { colors, radius, spacing } from "../theme";

const LEVEL_LABELS: Record<NotificationLevel, string> = {
  all: "Todos",
  mentions: "Solo menciones",
  none: "Ninguno",
};

/**
 * Silenciar y nivel de notificaciones de un canal o servidor (#64/#65). El cambio
 * es optimista (NotificationSettingsProvider): si el backend lo rechaza, vuelve
 * atrás y se avisa acá.
 */
export function NotificationSettingsOptions({
  muteLabel,
  setting,
  inheritLabel,
  inheritedLevel,
  onChange,
}: {
  muteLabel: string;
  /** Lo configurado en este scope (sin configurar: level null, muted false). */
  setting: NotificationSettingInput;
  /** "Usar la del servidor" / "Usar la predeterminada". */
  inheritLabel: string;
  /** El nivel que se heredaría, para mostrarlo junto a inheritLabel. */
  inheritedLevel: NotificationLevel;
  onChange: (setting: NotificationSettingInput) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const save = (next: NotificationSettingInput) => {
    setError(null);
    onChange(next).catch((caught: unknown) =>
      setError(
        getUserErrorMessage(
          caught,
          "No se pudo guardar la preferencia de notificaciones.",
        ),
      ),
    );
  };
  const options: { level: NotificationLevel | null; label: string }[] = [
    { level: "all", label: LEVEL_LABELS.all },
    { level: "mentions", label: LEVEL_LABELS.mentions },
    { level: "none", label: LEVEL_LABELS.none },
    {
      level: null,
      label: `${inheritLabel} (${LEVEL_LABELS[inheritedLevel]})`,
    },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.switchRow}>
        <Text style={styles.label}>{muteLabel}</Text>
        <Switch
          accessibilityLabel={muteLabel}
          onValueChange={(muted) => save({ level: setting.level, muted })}
          trackColor={{
            false: colors.borderStrong,
            true: "rgba(98, 102, 232, 0.6)",
          }}
          value={setting.muted}
        />
      </View>
      <Text style={styles.heading}>Notificaciones</Text>
      {options.map(({ level, label }) => {
        const checked = setting.level === level;
        return (
          <Pressable
            key={level ?? "inherit"}
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            onPress={() => save({ level, muted: setting.muted })}
            style={[styles.option, checked && styles.optionChecked]}
          >
            <Text style={styles.optionText}>{label}</Text>
            {checked && <Text style={styles.optionText}>●</Text>}
          </Pressable>
        );
      })}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
  },
  label: { flex: 1, color: colors.text, fontSize: 15 },
  heading: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    marginTop: spacing.sm,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  optionChecked: { backgroundColor: colors.panelElevated },
  optionText: { color: colors.text, fontSize: 15 },
  error: { color: "#ff9ca6", fontSize: 13 },
});
