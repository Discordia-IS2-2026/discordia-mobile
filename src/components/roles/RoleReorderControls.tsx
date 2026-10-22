import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors, radius, spacing } from "../../theme";

export interface RoleReorderToolbarProps {
  dirty: boolean;
  stale: boolean;
  saving: boolean;
  loading: boolean;
  blocked: boolean;
  error: string | null;
  announcement: string;
  onCancel: () => void;
  onSave: () => void;
  onRecover: () => void;
}

export function RoleReorderToolbar({
  dirty,
  stale,
  saving,
  loading,
  blocked,
  error,
  announcement,
  onCancel,
  onSave,
  onRecover,
}: RoleReorderToolbarProps) {
  const saveDisabled = !dirty || saving || stale || blocked;
  const recoverDisabled = saving || loading;

  return (
    <View style={styles.toolbarCard}>
      <View style={styles.toolbarHeader}>
        <Text style={styles.toolbarTitle}>Reordenar roles</Text>
        {dirty && (
          <View accessibilityLiveRegion="polite" style={styles.pendingPill}>
            <Text style={styles.pendingPillText}>
              Tenés cambios de orden sin guardar.
            </Text>
          </View>
        )}
      </View>

      {Boolean(announcement) && (
        <Text accessibilityLiveRegion="polite" style={styles.announcementText}>
          {announcement}
        </Text>
      )}

      {stale && !error && (
        <Text accessibilityRole="alert" style={styles.alertText}>
          El orden de roles cambió en el servidor. Cargá el orden actualizado
          antes de continuar.
        </Text>
      )}

      {error && (
        <Text accessibilityRole="alert" style={styles.alertText}>
          {error}
        </Text>
      )}

      {(stale || Boolean(error)) && (
        <Pressable
          accessibilityLabel="Cargar orden actualizado"
          accessibilityRole="button"
          disabled={recoverDisabled}
          onPress={onRecover}
          style={({ pressed }) => [
            styles.recoverButton,
            recoverDisabled && styles.disabled,
            pressed && !recoverDisabled && styles.pressed,
          ]}
        >
          <Text style={styles.recoverButtonText}>Cargar orden actualizado</Text>
        </Pressable>
      )}

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityLabel="Cancelar"
          accessibilityRole="button"
          disabled={saving}
          onPress={onCancel}
          style={({ pressed }) => [
            styles.cancelButton,
            saving && styles.disabled,
            pressed && !saving && styles.pressed,
          ]}
        >
          <Text style={styles.cancelButtonText}>Cancelar</Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Guardar orden"
          accessibilityRole="button"
          disabled={saveDisabled}
          onPress={onSave}
          style={({ pressed }) => [
            styles.saveButton,
            saveDisabled && styles.disabled,
            pressed && !saveDisabled && styles.savePressed,
          ]}
        >
          <Text style={styles.saveButtonText}>
            {saving ? "Guardando..." : "Guardar orden"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export interface RoleReorderButtonsProps {
  roleName: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

export function RoleReorderButtons({
  roleName,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: RoleReorderButtonsProps) {
  return (
    <View style={styles.arrowsContainer}>
      <Pressable
        accessibilityLabel={`Subir ${roleName}`}
        accessibilityRole="button"
        disabled={!canMoveUp}
        onPress={onMoveUp}
        style={({ pressed }) => [
          styles.arrowButton,
          !canMoveUp && styles.disabled,
          pressed && canMoveUp && styles.pressed,
        ]}
      >
        <Text style={styles.arrowText}>↑</Text>
      </Pressable>
      <Pressable
        accessibilityLabel={`Bajar ${roleName}`}
        accessibilityRole="button"
        disabled={!canMoveDown}
        onPress={onMoveDown}
        style={({ pressed }) => [
          styles.arrowButton,
          !canMoveDown && styles.disabled,
          pressed && canMoveDown && styles.pressed,
        ]}
      >
        <Text style={styles.arrowText}>↓</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toolbarCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.panel,
  },
  toolbarHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  toolbarTitle: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "800",
  },
  pendingPill: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: "rgba(98, 102, 232, 0.16)",
  },
  pendingPillText: {
    color: colors.textStrong,
    fontSize: 11,
    fontWeight: "700",
  },
  announcementText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  alertText: {
    color: "#f08d91",
    fontSize: 13,
  },
  recoverButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.panelElevated,
  },
  recoverButtonText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  cancelButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
    paddingHorizontal: spacing.md,
  },
  cancelButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  saveButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
  },
  saveButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "800",
  },
  arrowsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  arrowButton: {
    minWidth: 38,
    minHeight: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  arrowText: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: "800",
  },
  pressed: {
    backgroundColor: colors.background,
  },
  savePressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
