import { useState } from "react";
import type { ComponentType } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { ActionSheet } from "./ActionSheet";
import { Avatar } from "./Avatar";
import { CheckIcon, ChevronDownIcon } from "./icons";
import type { IconProps } from "./icons";
import { colors, radius, spacing } from "../theme";

export interface AuditFilterOption {
  value: string;
  label: string;
  shortLabel?: string;
  userId?: string;
  avatarUrl?: string | null;
  icon?: ComponentType<IconProps>;
}

function Decoration({ option }: { option: AuditFilterOption }) {
  const Icon = option.icon;
  return option.userId ? (
    <Avatar
      key={option.userId}
      name={option.label}
      uri={option.avatarUrl}
      size={32}
      color={colors.avatar}
    />
  ) : Icon ? (
    <Icon size={18} />
  ) : null;
}

export function AuditLogFilter({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  options: AuditFilterOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { height } = useWindowDimensions();
  const selected =
    options.find((option) => option.value === value) ?? options[0];
  return (
    <View style={styles.column}>
      <Text style={styles.label}>{label.toLocaleUpperCase("es")}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Filtrar ${label}: ${selected.label}`}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.trigger, disabled && styles.disabled]}
      >
        <Decoration option={selected} />
        <Text numberOfLines={1} style={styles.selection}>
          {selected.shortLabel ?? selected.label}
        </Text>
        <ChevronDownIcon />
      </Pressable>
      <ActionSheet
        title={`Filtrar ${label}`}
        visible={open && !disabled}
        onClose={() => setOpen(false)}
      >
        <ScrollView style={{ maxHeight: Math.min(480, height * 0.6) }}>
          {options.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: option.value === value }}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
              style={[styles.option, option.value === value && styles.selected]}
            >
              <Decoration option={option} />
              <Text style={styles.optionText}>{option.label}</Text>
              {option.value === value && <CheckIcon color={colors.accent} />}
            </Pressable>
          ))}
        </ScrollView>
      </ActionSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: spacing.xs },
  label: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  trigger: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  selection: { flex: 1, color: colors.text, fontSize: 13, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  option: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  selected: { backgroundColor: colors.panelElevated },
  optionText: { flex: 1, color: colors.text, fontSize: 14 },
});
