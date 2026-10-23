import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import {
  SERVER_PERMISSIONS,
  getRoleManagementErrorMessage,
} from "@discordia/core";
import type { RoleManagementCapabilities, ServerRole } from "@discordia/core";

import {
  equalPermissions,
  isKnownServerPermission,
  permissionLabels,
} from "../../roles/permissionLabels";
import { colors, radius, spacing } from "../../theme";

export interface RolePermissionsEditorProps {
  role: ServerRole;
  capabilities?: RoleManagementCapabilities;
  unavailable?: boolean;
  hidden?: boolean;
  onSave: (permissions: string[]) => Promise<ServerRole>;
  onStatusChange?: (status: { dirty: boolean; busy: boolean }) => void;
  onSuccess?: (message: string) => void;
  onInteraction?: () => void;
}

export function RolePermissionsEditor({
  role,
  capabilities,
  unavailable = false,
  hidden = false,
  onSave,
  onStatusChange,
  onSuccess,
  onInteraction,
}: RolePermissionsEditorProps) {
  const [baseline, setBaseline] = useState<string[]>(role.permissions);
  const [draft, setDraft] = useState<string[]>(role.permissions);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const mounted = useRef(true);

  const dirty = !equalPermissions(draft, baseline);
  const remoteChanged = !equalPermissions(role.permissions, baseline);
  const unknown = role.permissions.filter(
    (permission) => !isKnownServerPermission(permission),
  );
  const editable = capabilities?.canEditPermissions === true;
  const requiredMissing =
    capabilities?.requiredPermissions.some(
      (permission) => !draft.includes(permission),
    ) ?? false;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    onStatusChange?.({ dirty, busy: saving });
  }, [dirty, saving, onStatusChange]);

  useEffect(() => {
    if (!dirty && !saving) {
      setBaseline(role.permissions);
      setDraft(role.permissions);
    }
  }, [role.permissions, dirty, saving]);

  function togglePermission(permission: string, nextValue: boolean) {
    if (savingRef.current || saving || unavailable || !editable) return;
    const required =
      capabilities?.requiredPermissions.includes(permission) ?? false;
    const selectable =
      capabilities?.selectablePermissions.includes(permission) ?? false;
    if (required || !selectable) return;

    setDraft((current) =>
      nextValue
        ? [...current.filter((item) => item !== permission), permission]
        : current.filter((item) => item !== permission),
    );
    setError(null);
    onInteraction?.();
  }

  function handleDiscard() {
    if (savingRef.current || saving || !dirty) return;
    setDraft(role.permissions);
    setBaseline(role.permissions);
    setError(null);
    onInteraction?.();
  }

  async function handleSave() {
    if (
      savingRef.current ||
      !dirty ||
      !editable ||
      unavailable ||
      remoteChanged ||
      requiredMissing ||
      unknown.length > 0
    ) {
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    onInteraction?.();
    try {
      const updated = await onSave([...new Set(draft)].sort());
      if (!mounted.current) return;
      setBaseline(updated.permissions);
      setDraft(updated.permissions);
      onSuccess?.("Permisos guardados");
    } catch (caught) {
      if (mounted.current) {
        setError(
          getRoleManagementErrorMessage(
            caught,
            "No pudimos guardar los permisos. Tus cambios siguen en el editor.",
          ),
        );
      }
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const saveDisabled =
    saving ||
    unavailable ||
    !editable ||
    !dirty ||
    remoteChanged ||
    requiredMissing ||
    unknown.length > 0;
  const discardDisabled = saving || !dirty;

  if (hidden) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.intro}>
        Permisos generales del rol. Los permisos específicos de cada canal
        pueden cambiar el acceso final.
      </Text>

      {!editable && (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>
            Este rol está en modo lectura. No tenés autorización para editarlo o
            sus capacidades aún no están disponibles.
          </Text>
        </View>
      )}

      {dirty && (
        <View accessibilityLiveRegion="polite" style={styles.dirtyBanner}>
          <Text style={styles.dirtyText}>Tenés cambios sin guardar.</Text>
        </View>
      )}

      {dirty && remoteChanged && !saving && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            Los permisos de este rol cambiaron en el servidor. Descartá los
            cambios para cargar la versión actual antes de editarla.
          </Text>
        </View>
      )}

      {unknown.length > 0 && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            Este rol tiene permisos que esta versión no reconoce. No se
            eliminarán automáticamente; actualizá la aplicación antes de
            guardar.
          </Text>
        </View>
      )}

      <View style={styles.permissionsList}>
        {SERVER_PERMISSIONS.map((permission) => {
          const required =
            capabilities?.requiredPermissions.includes(permission) ?? false;
          const selectable =
            capabilities?.selectablePermissions.includes(permission) ?? false;
          const checked = draft.includes(permission);
          const disabled =
            saving || unavailable || !editable || required || !selectable;
          const info = permissionLabels[permission];
          const extraNote = required
            ? " Este permiso debe permanecer en tu rol."
            : !selectable && editable
              ? " No podés conceder este permiso."
              : "";

          return (
            <View
              key={permission}
              style={[
                styles.permissionRow,
                disabled && styles.permissionRowDisabled,
              ]}
            >
              <View style={styles.permissionCopy}>
                <View style={styles.permissionHeader}>
                  <Text style={styles.permissionTitle}>{info.title}</Text>
                  {required && (
                    <View style={styles.requiredBadge}>
                      <Text style={styles.requiredBadgeText}>Obligatorio</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.permissionDescription}>
                  {info.description}
                  {extraNote}
                </Text>
              </View>
              <Switch
                accessibilityLabel={info.title}
                disabled={disabled}
                onValueChange={(value) => togglePermission(permission, value)}
                trackColor={{
                  false: colors.borderStrong,
                  true: "rgba(98, 102, 232, 0.6)",
                }}
                value={checked}
              />
            </View>
          );
        })}

        {unknown.map((permission) => (
          <View
            key={permission}
            style={[styles.permissionRow, styles.permissionRowDisabled]}
          >
            <View style={styles.permissionCopy}>
              <Text style={styles.permissionTitle}>
                Permiso no reconocido: {permission}
              </Text>
              <Text style={styles.permissionDescription}>
                Conservado en el servidor; requiere una versión más reciente de
                la app para editarse.
              </Text>
            </View>
            <Switch
              accessibilityLabel={`Permiso no reconocido: ${permission}`}
              disabled
              trackColor={{
                false: colors.borderStrong,
                true: "rgba(98, 102, 232, 0.6)",
              }}
              value
            />
          </View>
        ))}
      </View>

      {error && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        </View>
      )}

      <View style={styles.actions}>
        <Pressable
          accessibilityLabel="Descartar cambios"
          accessibilityRole="button"
          disabled={discardDisabled}
          onPress={handleDiscard}
          style={({ pressed }) => [
            styles.secondaryButton,
            discardDisabled && styles.buttonDisabled,
            pressed && !discardDisabled && styles.pressed,
          ]}
        >
          <Text style={styles.secondaryButtonText}>Descartar cambios</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Guardar"
          accessibilityRole="button"
          disabled={saveDisabled}
          onPress={() => void handleSave()}
          style={({ pressed }) => [
            styles.primaryButton,
            saveDisabled && styles.buttonDisabled,
            pressed && !saveDisabled && styles.pressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>
            {saving ? "Guardando..." : "Guardar"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  intro: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  noticeBox: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  noticeText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  dirtyBanner: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: "rgba(98, 102, 232, 0.14)",
  },
  dirtyText: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  permissionsList: {
    gap: spacing.sm,
  },
  permissionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  permissionRowDisabled: {
    opacity: 0.78,
  },
  permissionCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  permissionHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  permissionTitle: {
    color: colors.textStrong,
    fontSize: 14,
    fontWeight: "700",
  },
  requiredBadge: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: "rgba(98, 102, 232, 0.16)",
  },
  requiredBadgeText: {
    color: colors.textStrong,
    fontSize: 11,
    fontWeight: "700",
  },
  permissionDescription: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: "#f08d91",
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  secondaryButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  primaryButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "800",
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.85,
  },
});
