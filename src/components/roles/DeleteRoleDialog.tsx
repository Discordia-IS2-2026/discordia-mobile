import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { getRoleManagementErrorMessage, useRoleMembers } from "@discordia/core";
import type { ServerRole } from "@discordia/core";

import { colors, radius, spacing } from "../../theme";

export interface DeleteRoleDialogProps {
  role: ServerRole;
  onClose: () => void;
  onDelete: () => Promise<void>;
}

/**
 * Confirmación sensible para eliminar un rol: no incluye cierre por toque
 * en el fondo (backdrop) para evitar ejecuciones o descartes accidentales.
 */
export function DeleteRoleDialog({
  role,
  onClose,
  onDelete,
}: DeleteRoleDialogProps) {
  const count = useRoleMembers(role.serverId, role.id, true, 1);
  const locked = useRef(false);
  const mounted = useRef(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const confirmDisabled =
    saving || count.loading || count.total === null || Boolean(count.error);

  async function handleConfirm() {
    if (locked.current || count.total === null || count.error) return;
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      await onDelete();
      if (mounted.current) {
        onClose();
      }
    } catch (caught) {
      if (mounted.current) {
        setError(
          getRoleManagementErrorMessage(
            caught,
            "No pudimos eliminar el rol. Intentá de nuevo.",
          ),
        );
      }
    } finally {
      locked.current = false;
      if (mounted.current) {
        setSaving(false);
      }
    }
  }

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (!locked.current) onClose();
      }}
      transparent
      visible
    >
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <Text style={styles.title}>Eliminar rol «{role.name}»</Text>

          <View style={styles.body}>
            {count.total !== null && (
              <Text style={styles.countText}>
                <Text style={styles.countStrong}>
                  {count.total} {count.total === 1 ? "miembro" : "miembros"}
                </Text>{" "}
                {count.total === 1 ? "tiene" : "tienen"} este rol asignado
                directamente.
              </Text>
            )}

            <Text style={styles.warningText}>
              Perderán el rol y los permisos que reciban exclusivamente de él.
              También se eliminarán sus overrides de permisos por canal.
            </Text>

            <Text style={styles.secondaryWarningText}>
              Esta acción no se puede deshacer. La cantidad es informativa y
              puede cambiar antes de confirmar.
            </Text>
          </View>

          {count.loading && (
            <View accessibilityLiveRegion="polite" style={styles.statusRow}>
              <ActivityIndicator color={colors.accent} size="small" />
              <Text style={styles.statusText}>
                Consultando cantidad de miembros...
              </Text>
            </View>
          )}

          {count.error && (
            <View style={styles.errorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>
                {count.error}
              </Text>
              <Pressable
                accessibilityLabel="Reintentar conteo"
                accessibilityRole="button"
                disabled={saving || count.loading}
                onPress={() => void count.reload()}
                style={({ pressed }) => [
                  styles.retryButton,
                  (saving || count.loading) && styles.disabled,
                  pressed && !saving && !count.loading && styles.pressed,
                ]}
              >
                <Text style={styles.retryText}>Reintentar conteo</Text>
              </Pressable>
            </View>
          )}

          {error && (
            <View style={styles.errorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              accessibilityLabel="Cancelar"
              accessibilityRole="button"
              disabled={saving}
              onPress={() => {
                if (!locked.current) onClose();
              }}
              style={({ pressed }) => [
                styles.cancelButton,
                saving && styles.disabled,
                pressed && !saving && styles.pressed,
              ]}
            >
              <Text style={styles.cancelButtonText}>Cancelar</Text>
            </Pressable>

            <Pressable
              accessibilityLabel="Eliminar rol"
              accessibilityRole="button"
              disabled={confirmDisabled}
              onPress={() => void handleConfirm()}
              style={({ pressed }) => [
                styles.deleteButton,
                confirmDisabled && styles.disabled,
                pressed && !confirmDisabled && styles.pressed,
              ]}
            >
              <Text style={styles.deleteButtonText}>
                {saving ? "Eliminando..." : "Eliminar rol"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: "rgba(0,0,0,0.72)",
  },
  dialog: {
    width: "100%",
    maxWidth: 420,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
    gap: spacing.md,
  },
  title: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: "800",
  },
  body: {
    gap: spacing.sm,
  },
  countText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 18,
  },
  countStrong: {
    color: colors.textStrong,
    fontWeight: "800",
  },
  warningText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 18,
  },
  secondaryWarningText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  statusText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: "#f08d91",
    fontSize: 12,
    lineHeight: 17,
  },
  retryButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.panelElevated,
  },
  retryText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  cancelButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
    paddingHorizontal: spacing.md,
  },
  cancelButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  deleteButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
  },
  deleteButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "800",
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
