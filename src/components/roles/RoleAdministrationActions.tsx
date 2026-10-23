import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { getRoleManagementErrorMessage } from "@discordia/core";
import type { ServerRole } from "@discordia/core";

import { colors, radius, spacing } from "../../theme";
import { DeleteRoleDialog } from "./DeleteRoleDialog";

export interface RoleAdministrationActionsProps {
  role: ServerRole;
  isDefault: boolean;
  isOwner: boolean;
  canDelete: boolean;
  unavailable: boolean;
  pendingChanges: boolean;
  setDefaultRole: (id: string | null) => Promise<void>;
  deleteRole: (id: string) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
  onSuccess: (message: string) => void;
  onInteraction: () => void;
  children: ReactNode;
}

export function RoleAdministrationActions({
  role,
  isDefault,
  isOwner,
  canDelete,
  unavailable,
  pendingChanges,
  setDefaultRole,
  deleteRole,
  onBusyChange,
  onSuccess,
  onInteraction,
  children,
}: RoleAdministrationActionsProps) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    onBusyChange(saving || confirming);
  }, [onBusyChange, saving, confirming]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onBusyChange(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    setConfirming(false);
    setError(null);
  }, [role.id]);

  const defaultButtonDisabled =
    saving || confirming || unavailable || pendingChanges;
  const defaultActionLabel = isDefault
    ? "Quitar como predeterminado"
    : "Establecer como predeterminado";

  const deleteButtonDisabled =
    saving ||
    confirming ||
    unavailable ||
    pendingChanges ||
    isDefault ||
    !canDelete;

  async function handleDefaultPress() {
    if (locked.current || defaultButtonDisabled) return;
    locked.current = true;
    setSaving(true);
    setError(null);
    onInteraction();
    try {
      await setDefaultRole(isDefault ? null : role.id);
      if (mounted.current) {
        onSuccess(
          isDefault
            ? `${role.name} ya no es el rol predeterminado`
            : `${role.name} es ahora el rol predeterminado`,
        );
      }
    } catch (caught) {
      if (mounted.current) {
        setError(
          getRoleManagementErrorMessage(
            caught,
            "No pudimos actualizar el rol predeterminado.",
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
    <View style={styles.container}>
      <View
        accessibilityLabel="Rol predeterminado"
        accessibilityRole="summary"
        style={styles.defaultSection}
      >
        <View style={styles.sectionCopy}>
          <Text style={styles.sectionTitle}>Rol predeterminado</Text>
          <Text style={styles.sectionDescription}>
            Los nuevos miembros recibirán automáticamente este rol.
          </Text>
          <Text style={styles.statusHint}>
            {isDefault
              ? "Actualmente configurado como rol predeterminado del servidor."
              : "Este rol no es el predeterminado del servidor."}
          </Text>
        </View>

        {isOwner && (
          <Pressable
            accessibilityLabel={defaultActionLabel}
            accessibilityRole="button"
            disabled={defaultButtonDisabled}
            onPress={() => void handleDefaultPress()}
            style={({ pressed }) => [
              styles.defaultButton,
              defaultButtonDisabled && styles.disabled,
              pressed && !defaultButtonDisabled && styles.pressed,
            ]}
          >
            <Text style={styles.defaultButtonText}>
              {saving ? "Guardando predeterminado..." : defaultActionLabel}
            </Text>
          </Pressable>
        )}

        {pendingChanges && (
          <Text style={styles.hintText}>
            Guardá o cancelá los cambios pendientes antes de cambiar el
            predeterminado.
          </Text>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          </View>
        )}
      </View>

      {children}

      <View
        accessibilityLabel="Eliminar rol"
        accessibilityRole="summary"
        style={styles.dangerSection}
      >
        <View style={styles.sectionCopy}>
          <Text style={styles.dangerTitle}>Eliminar rol</Text>
          <Text style={styles.sectionDescription}>
            Elimina este rol, sus asignaciones y sus permisos específicos por
            canal. Esta acción no se puede deshacer.
          </Text>
        </View>

        <Pressable
          accessibilityLabel="Eliminar rol"
          accessibilityRole="button"
          disabled={deleteButtonDisabled}
          onPress={() => {
            onInteraction();
            setError(null);
            setConfirming(true);
          }}
          style={({ pressed }) => [
            styles.dangerButton,
            deleteButtonDisabled && styles.disabled,
            pressed && !deleteButtonDisabled && styles.pressed,
          ]}
        >
          <Text style={styles.dangerButtonText}>Eliminar rol</Text>
        </Pressable>

        {(isDefault || !canDelete || pendingChanges) && (
          <Text style={styles.hintText}>
            {isDefault
              ? "Para eliminarlo, primero quitá o reemplazá el rol predeterminado."
              : !canDelete
                ? "No tenés autorización para eliminar este rol."
                : "Guardá o cancelá los cambios pendientes antes de eliminar el rol."}
          </Text>
        )}
      </View>

      {confirming && (
        <DeleteRoleDialog
          onClose={() => setConfirming(false)}
          onDelete={() => deleteRole(role.id)}
          role={role}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  defaultSection: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.panel,
  },
  sectionCopy: {
    gap: 4,
  },
  sectionTitle: {
    color: colors.textStrong,
    fontSize: 14,
    fontWeight: "800",
  },
  sectionDescription: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  statusHint: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  defaultButton: {
    minHeight: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
    paddingHorizontal: spacing.md,
  },
  defaultButtonText: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  dangerSection: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
    marginTop: spacing.xs,
  },
  dangerTitle: {
    color: "#f08d91",
    fontSize: 14,
    fontWeight: "800",
  },
  dangerButton: {
    minHeight: 42,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
  },
  dangerButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "800",
  },
  hintText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: "#f08d91",
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
