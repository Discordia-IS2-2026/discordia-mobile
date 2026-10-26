import { useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import {
  DEFAULT_NOTIFICATION_LEVEL,
  getUserErrorMessage,
} from "@discordia/core";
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

const LEVELS: NotificationLevel[] = ["all", "mentions", "none"];

/**
 * Silenciar y nivel de notificaciones de un canal o servidor (#64/#65). El cambio
 * es optimista (NotificationSettingsProvider): si el backend lo rechaza, vuelve
 * atrás y se avisa acá.
 *
 * Con `inherit` (canal) hay una opción más para volver a heredar (level null). Sin
 * él (servidor), level null es el default (Solo menciones): se muestra marcado y
 * elegirlo guarda null, para no guardar algo equivalente al default.
 */
export function NotificationSettingsOptions({
  muteLabel,
  muteHint,
  levelHints = {},
  setting,
  inherit,
  onChange,
}: {
  muteLabel: string;
  /** Texto de ayuda bajo la opción de silenciar. */
  muteHint?: string;
  /** Texto de ayuda bajo cada nivel. */
  levelHints?: Partial<Record<NotificationLevel, string>>;
  /** Lo configurado en este scope (sin configurar: level null, muted false). */
  setting: NotificationSettingInput;
  /** "Usar la del servidor" y el nivel que se heredaría (se muestra entre paréntesis). */
  inherit?: { label: string; level: NotificationLevel };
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
  const options: {
    key: string;
    label: string;
    hint?: string;
    checked: boolean;
    level: NotificationLevel | null;
  }[] = inherit
    ? [
        ...LEVELS.map((level) => ({
          key: level,
          label: LEVEL_LABELS[level],
          hint: levelHints[level],
          checked: setting.level === level,
          level,
        })),
        {
          key: "inherit",
          label: `${inherit.label} (${LEVEL_LABELS[inherit.level]})`,
          checked: setting.level === null,
          level: null,
        },
      ]
    : LEVELS.map((level) => ({
        key: level,
        label: LEVEL_LABELS[level],
        hint: levelHints[level],
        checked: (setting.level ?? DEFAULT_NOTIFICATION_LEVEL) === level,
        level: level === DEFAULT_NOTIFICATION_LEVEL ? null : level,
      }));

  return (
    <View style={styles.container}>
      <View style={styles.switchRow}>
        <View style={styles.text}>
          <Text style={styles.label}>{muteLabel}</Text>
          {muteHint && <Text style={styles.hint}>{muteHint}</Text>}
        </View>
        <Switch
          accessibilityHint={muteHint}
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
      {options.map(({ key, label, hint, checked, level }) => (
        <Pressable
          key={key}
          accessibilityHint={hint}
          accessibilityLabel={label}
          accessibilityRole="radio"
          accessibilityState={{ checked }}
          onPress={() => save({ level, muted: setting.muted })}
          style={[styles.option, checked && styles.optionChecked]}
        >
          <View style={styles.text}>
            <Text style={styles.optionText}>{label}</Text>
            {hint && <Text style={styles.hint}>{hint}</Text>}
          </View>
          {checked && <Text style={styles.optionText}>●</Text>}
        </Pressable>
      ))}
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
  text: { flex: 1, gap: 2, paddingVertical: spacing.xs },
  label: { color: colors.text, fontSize: 15 },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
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
