import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useMemberRoles } from "@discordia/core";
import type { MemberRoleUnavailableReason } from "@discordia/core";

import { colors, radius, spacing } from "../../theme";

export const MEMBER_ROLE_UNAVAILABLE_LABELS: Record<
  MemberRoleUnavailableReason,
  string
> = {
  MISSING_MANAGE_ROLES_PERMISSION: "No tenés permiso para gestionar roles",
  TARGET_PROTECTED: "No podés modificar los roles de este miembro",
  INSUFFICIENT_ROLE_HIERARCHY: "El rol está fuera de tu jerarquía",
  ROLE_PERMISSIONS_OUT_OF_SCOPE:
    "El rol contiene permisos que no podés administrar",
  ROLE_ALREADY_ASSIGNED: "Ya tiene este rol",
  ROLE_NOT_ASSIGNED: "No tiene este rol",
};

export interface MemberRolesPanelProps {
  serverId: string;
  membershipId: string;
  actorId: string;
}

export function MemberRolesPanel({
  serverId,
  membershipId,
  actorId,
}: MemberRolesPanelProps) {
  const {
    context,
    loading,
    error,
    busy,
    mutationError,
    notice,
    reload,
    mutate,
  } = useMemberRoles(serverId, membershipId, actorId);

  const roles = context?.roles ?? [];
  const assignedRoles = roles.filter((role) => role.assigned);
  const canModifyAny = roles.some((role) => role.canAssign || role.canRemove);

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Roles del miembro</Text>

      {loading && (
        <View accessibilityLiveRegion="polite" style={styles.statusRow}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={styles.feedbackText}>Cargando roles...</Text>
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
          <Pressable
            accessibilityLabel="Reintentar roles"
            accessibilityRole="button"
            disabled={busy || loading}
            onPress={() => void reload()}
            style={({ pressed }) => [
              styles.retryButton,
              (busy || loading) && styles.disabled,
              pressed && !busy && !loading && styles.pressed,
            ]}
          >
            <Text style={styles.retryText}>Reintentar roles</Text>
          </Pressable>
        </View>
      )}

      {!loading && !error && context && roles.length === 0 && (
        <Text style={styles.feedbackText}>No hay roles en este servidor.</Text>
      )}

      {!loading && !error && context && roles.length > 0 && (
        <>
          <View style={styles.assignedSummary}>
            <Text style={styles.assignedLabel}>Roles asignados</Text>
            {assignedRoles.length === 0 ? (
              <Text style={styles.feedbackText}>Sin roles asignados</Text>
            ) : (
              <View style={styles.chipsRow}>
                {assignedRoles.map((role) => (
                  <View key={role.roleId} style={styles.assignedChip}>
                    <Text style={styles.assignedChipText}>{role.name}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {!canModifyAny && (
            <Text style={styles.feedbackText}>
              No podés cambiar los roles de este miembro.
            </Text>
          )}

          <ScrollView
            contentContainerStyle={styles.rolesList}
            style={styles.rolesScroll}
          >
            {roles.map((role) => {
              const action = role.assigned ? "remove" : "assign";
              const enabled =
                (action === "assign" ? role.canAssign : role.canRemove) &&
                !busy &&
                !loading &&
                !error;
              const unavailableReason =
                action === "assign"
                  ? role.assignUnavailableReason
                  : role.removeUnavailableReason;
              const reasonText =
                !(action === "assign" ? role.canAssign : role.canRemove) &&
                unavailableReason
                  ? (MEMBER_ROLE_UNAVAILABLE_LABELS[unavailableReason] ??
                    "Esta acción no está disponible")
                  : null;
              const actionLabel =
                action === "assign"
                  ? `Asignar rol ${role.name}`
                  : `Quitar rol ${role.name}`;

              return (
                <View key={role.roleId} style={styles.roleRow}>
                  <View style={styles.roleCopy}>
                    <View style={styles.roleTitleRow}>
                      <Text style={styles.roleName}>{role.name}</Text>
                      <View
                        style={[
                          styles.stateBadge,
                          role.assigned
                            ? styles.stateBadgeAssigned
                            : styles.stateBadgeUnassigned,
                        ]}
                      >
                        <Text
                          style={[
                            styles.stateBadgeText,
                            role.assigned && styles.stateBadgeTextAssigned,
                          ]}
                        >
                          {role.assigned ? "Asignado" : "Sin asignar"}
                        </Text>
                      </View>
                    </View>
                    {reasonText && (
                      <Text style={styles.reasonText}>{reasonText}</Text>
                    )}
                  </View>

                  <Pressable
                    accessibilityLabel={actionLabel}
                    accessibilityRole="button"
                    disabled={!enabled}
                    onPress={() => void mutate(action, role.roleId)}
                    style={({ pressed }) => [
                      styles.actionButton,
                      role.assigned ? styles.removeButton : styles.assignButton,
                      !enabled && styles.disabled,
                      pressed && enabled && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionButtonText,
                        role.assigned && styles.removeButtonText,
                      ]}
                    >
                      {role.assigned ? "Quitar" : "Asignar"}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </>
      )}

      {mutationError && mutationError !== error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {mutationError}
        </Text>
      )}

      {notice && (
        <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
          {notice}
        </Text>
      )}

      {busy && (
        <Text accessibilityLiveRegion="polite" style={styles.feedbackText}>
          Actualizando roles...
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.background,
  },
  sectionTitle: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  feedbackText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  errorBox: {
    gap: spacing.xs,
  },
  errorText: {
    color: "#f08d91",
    fontSize: 12,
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
  assignedSummary: {
    gap: 4,
  },
  assignedLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  assignedChip: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: "rgba(98, 102, 232, 0.16)",
  },
  assignedChipText: {
    color: colors.textStrong,
    fontSize: 12,
    fontWeight: "700",
  },
  rolesScroll: {
    maxHeight: 220,
  },
  rolesList: {
    gap: spacing.xs,
  },
  roleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: colors.panel,
  },
  roleCopy: {
    flex: 1,
    gap: 2,
  },
  roleTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  roleName: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  stateBadge: {
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderWidth: 1,
  },
  stateBadgeAssigned: {
    borderColor: colors.green,
    backgroundColor: "rgba(35, 165, 90, 0.14)",
  },
  stateBadgeUnassigned: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
  },
  stateBadgeText: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
  },
  stateBadgeTextAssigned: {
    color: colors.textStrong,
  },
  reasonText: {
    color: colors.textMuted,
    fontSize: 11,
  },
  actionButton: {
    minWidth: 72,
    minHeight: 34,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  assignButton: {
    backgroundColor: colors.accent,
  },
  removeButton: {
    borderWidth: 1,
    borderColor: "#58383d",
    backgroundColor: "#24191d",
  },
  actionButtonText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "800",
  },
  removeButtonText: {
    color: "#f08d91",
  },
  noticeText: {
    color: colors.green,
    fontSize: 12,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
