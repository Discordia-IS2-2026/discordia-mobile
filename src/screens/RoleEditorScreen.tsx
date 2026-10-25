import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ApiError,
  getRoleManagementErrorMessage,
  useRoleManagement,
} from "@discordia/core";
import type { ServerSummary } from "@discordia/core";

import { RoleAdministrationActions } from "../components/roles/RoleAdministrationActions";
import { RoleMembersPanel } from "../components/roles/RoleMembersPanel";
import { RolePermissionsEditor } from "../components/roles/RolePermissionsEditor";
import { useNav } from "../navigation";
import type { RoleEditorTab } from "../navigation";
import { colors, radius, spacing } from "../theme";

export type RoleManagementState = ReturnType<typeof useRoleManagement>;

export interface RoleEditorScreenProps {
  server: ServerSummary;
  roleId: string;
  initialTab?: RoleEditorTab;
  management?: RoleManagementState;
  initialNotice?: string | null;
  onClearNotice?: () => void;
  onBack?: () => void;
  onDeleted?: () => void;
  onDeleteNotFound?: (message: string) => void;
  /** Punto de extensión opcional para acciones adicionales de administración. */
  administrationActions?: ReactNode;
  /** Punto de extensión opcional para reemplazar el contenido de la pestaña Miembros. */
  membersTabContent?: ReactNode;
}

export function RoleEditorScreen(props: RoleEditorScreenProps) {
  if (props.management) {
    return <RoleEditorContent {...props} management={props.management} />;
  }
  return <StandaloneRoleEditor {...props} />;
}

function StandaloneRoleEditor(props: RoleEditorScreenProps) {
  const management = useRoleManagement(props.server.id);
  return <RoleEditorContent {...props} management={management} />;
}

function RoleEditorContent({
  server,
  roleId,
  initialTab = "permissions",
  management,
  initialNotice = null,
  onClearNotice,
  onBack,
  onDeleted,
  onDeleteNotFound,
  administrationActions,
  membersTabContent,
}: RoleEditorScreenProps & { management: RoleManagementState }) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const {
    context,
    roles,
    isLoading,
    error,
    reload,
    updatePermissions,
    setDefaultRole,
    deleteRole,
  } = management;

  const [tab, setTab] = useState<RoleEditorTab>(initialTab);
  const [membersVisited, setMembersVisited] = useState(
    initialTab === "members",
  );
  const [editorStatus, setEditorStatus] = useState({
    dirty: false,
    busy: false,
  });
  const [administrationBusy, setAdministrationBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(initialNotice);

  const confirmingRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeKey = `${server.id}:${roleId}`;
  const busy = editorStatus.busy || administrationBusy;

  const latestRef = useRef({
    scopeKey,
    dirty: editorStatus.dirty,
    busy,
  });
  latestRef.current = {
    scopeKey,
    dirty: editorStatus.dirty,
    busy,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setNotice(initialNotice);
  }, [initialNotice, scopeKey]);

  useEffect(() => {
    setTab(initialTab);
    setMembersVisited(initialTab === "members");
  }, [initialTab, scopeKey]);

  useEffect(() => {
    if (tab === "members") {
      setMembersVisited(true);
    }
  }, [tab]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      setNotice(null);
      onClearNotice?.();
    }, 4000);
    return () => clearTimeout(timer);
  }, [notice, onClearNotice]);

  const clearNotice = useCallback(() => {
    setNotice(null);
    onClearNotice?.();
  }, [onClearNotice]);

  const orderedRoles = useMemo(
    () =>
      [...roles]
        .filter((item) => item.serverId === server.id)
        .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)),
    [roles, server.id],
  );

  const roleIndex = orderedRoles.findIndex((item) => item.id === roleId);
  const selected = roleIndex >= 0 ? orderedRoles[roleIndex] : undefined;
  const managed = context?.roles.find(
    (item) => item.id === roleId && item.serverId === server.id,
  );
  const role = selected ?? managed;
  const hierarchyRank =
    roleIndex >= 0
      ? roleIndex + 1
      : context
        ? [...context.roles]
            .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id))
            .findIndex((item) => item.id === roleId) + 1
        : 0;

  const canReadMembers = Boolean(
    context &&
    (context.actor.isOwner ||
      context.actor.hasAdministratorRole ||
      context.actor.hasManageRolesPermission),
  );
  const showMembersTab = Boolean(membersTabContent) || canReadMembers;

  useEffect(() => {
    if (!showMembersTab && tab === "members") {
      setTab("permissions");
    }
  }, [showMembersTab, tab]);

  const leaveNow = useCallback(() => {
    clearNotice();
    if (onBack) {
      onBack();
      return;
    }
    go({ name: "roles", server });
  }, [clearNotice, go, onBack, server]);

  // Si el rol desaparece externamente (ej. 404 al recargar), volver al listado sin quedar colgado.
  useEffect(() => {
    if (context && !isLoading && !role) {
      leaveNow();
    }
  }, [context, isLoading, role, leaveNow]);

  const requestLeave = useCallback(() => {
    const current = latestRef.current;
    if (current.busy || confirmingRef.current) return;
    if (!current.dirty) {
      leaveNow();
      return;
    }
    confirmingRef.current = true;
    Alert.alert(
      "Cambios sin guardar",
      "Tenés cambios sin guardar. ¿Querés descartarlos?",
      [
        {
          text: "Cancelar",
          style: "cancel",
          onPress: () => {
            confirmingRef.current = false;
          },
        },
        {
          text: "Descartar",
          style: "destructive",
          onPress: () => {
            confirmingRef.current = false;
            if (
              !mountedRef.current ||
              latestRef.current.scopeKey !== scopeKey
            ) {
              return;
            }
            leaveNow();
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          confirmingRef.current = false;
        },
      },
    );
  }, [leaveNow, scopeKey]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        requestLeave();
        return true;
      },
    );
    return () => subscription.remove();
  }, [requestLeave]);

  const handleStatusChange = useCallback(
    (status: { dirty: boolean; busy: boolean }) => {
      setEditorStatus(status);
    },
    [],
  );

  const handleDeleteRole = useCallback(
    async (id: string) => {
      try {
        await deleteRole(id);
        if (!mountedRef.current || latestRef.current.scopeKey !== scopeKey) {
          return;
        }
        setEditorStatus({ dirty: false, busy: false });
        setTab("permissions");
        if (onDeleted) {
          onDeleted();
        } else {
          leaveNow();
        }
      } catch (caught) {
        if (
          latestRef.current.scopeKey === scopeKey &&
          caught instanceof ApiError &&
          caught.status === 404
        ) {
          onDeleteNotFound?.(
            getRoleManagementErrorMessage(
              caught,
              "No pudimos eliminar el rol.",
            ),
          );
        }
        throw caught;
      }
    },
    [deleteRole, leaveNow, onDeleteNotFound, onDeleted, scopeKey],
  );

  const isDefault = Boolean(role && context?.defaultRoleId === role.id);
  const isOwner = context?.actor.isOwner === true;
  const canDelete = managed?.capabilities.canEditPermissions === true;
  const isReadOnly = Boolean(
    managed && !managed.capabilities.canEditPermissions,
  );
  const refreshing = isLoading && context !== null;
  const availableTabs: ReadonlyArray<{ id: RoleEditorTab; label: string }> =
    useMemo(
      () =>
        showMembersTab
          ? [
              { id: "permissions", label: "Permisos" },
              { id: "members", label: "Miembros" },
            ]
          : [{ id: "permissions", label: "Permisos" }],
      [showMembersTab],
    );

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityLabel="Volver a roles"
          accessibilityRole="button"
          disabled={busy}
          onPress={requestLeave}
          style={[styles.backButton, busy && styles.disabled]}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerInfo}>
          <View style={styles.titleRow}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              {role ? role.name : "Rol"}
            </Text>
            {isDefault && (
              <View style={styles.defaultBadge}>
                <Text style={styles.defaultBadgeText}>Predeterminado</Text>
              </View>
            )}
            {isReadOnly && (
              <View style={styles.readOnlyBadge}>
                <Text style={styles.readOnlyBadgeText}>Solo lectura</Text>
              </View>
            )}
          </View>
          <Text numberOfLines={1} style={styles.headerMeta}>
            {role
              ? `${hierarchyRank > 0 ? `Jerarquía #${hierarchyRank} · ` : ""}Posición ${role.position} · ${server.name}`
              : server.name}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        {refreshing && (
          <Text accessibilityLiveRegion="polite" style={styles.refreshingText}>
            Actualizando capacidades...
          </Text>
        )}

        {notice && (
          <View accessibilityLiveRegion="polite" style={styles.successBanner}>
            <Text style={styles.successText}>{notice}</Text>
          </View>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
            <Pressable
              accessibilityLabel="Reintentar carga de roles"
              accessibilityRole="button"
              disabled={busy || isLoading}
              onPress={() => void reload()}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Reintentar carga de roles</Text>
            </Pressable>
          </View>
        )}

        {administrationActions}

        {!role ? (
          isLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={colors.accent} size="small" />
              <Text style={styles.emptyText}>Cargando rol...</Text>
            </View>
          ) : (
            <Text style={styles.emptyText}>
              El rol seleccionado no está disponible.
            </Text>
          )
        ) : (
          <RoleAdministrationActions
            canDelete={canDelete}
            deleteRole={handleDeleteRole}
            isDefault={isDefault}
            isOwner={isOwner}
            onBusyChange={setAdministrationBusy}
            onInteraction={clearNotice}
            onSuccess={(message) => setNotice(message)}
            pendingChanges={editorStatus.dirty}
            role={role}
            setDefaultRole={setDefaultRole}
            unavailable={isLoading || Boolean(error) || editorStatus.busy}
          >
            <View
              accessibilityLabel="Secciones del rol"
              accessibilityRole="tablist"
              style={styles.tabs}
            >
              {availableTabs.map((candidate) => {
                const selectedTab = tab === candidate.id;
                return (
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: selectedTab }}
                    disabled={busy}
                    key={candidate.id}
                    onPress={() => setTab(candidate.id)}
                    style={[styles.tab, selectedTab && styles.tabSelected]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        selectedTab && styles.tabTextSelected,
                      ]}
                    >
                      {candidate.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <RolePermissionsEditor
              capabilities={managed?.capabilities}
              hidden={tab !== "permissions"}
              key={`${server.id}:${role.id}`}
              onInteraction={clearNotice}
              onSave={(permissions) => updatePermissions(role.id, permissions)}
              onStatusChange={handleStatusChange}
              onSuccess={(message) => setNotice(message)}
              role={role}
              unavailable={isLoading || Boolean(error) || administrationBusy}
            />

            {membersTabContent ? (
              tab === "members" ? (
                membersTabContent
              ) : null
            ) : canReadMembers && (tab === "members" || membersVisited) ? (
              <RoleMembersPanel
                hidden={tab !== "members"}
                key={`members:${server.id}:${role.id}`}
                name={role.name}
                roleId={role.id}
                serverId={server.id}
              />
            ) : null}
          </RoleAdministrationActions>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 22,
  },
  headerInfo: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  headerTitle: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: "800",
  },
  headerMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  defaultBadge: {
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: "rgba(98, 102, 232, 0.16)",
  },
  defaultBadgeText: {
    color: colors.textStrong,
    fontSize: 11,
    fontWeight: "700",
  },
  readOnlyBadge: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: colors.panelElevated,
  },
  readOnlyBadgeText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  tabs: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.sm,
  },
  tab: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabSelected: {
    borderBottomColor: colors.accent,
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "700",
  },
  tabTextSelected: {
    color: colors.textStrong,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  refreshingText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  successBanner: {
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: "rgba(35, 165, 90, 0.14)",
  },
  successText: {
    color: colors.textStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: "#f08d91",
    fontSize: 13,
  },
  retryButton: {
    alignSelf: "flex-start",
    paddingVertical: spacing.xs,
  },
  retryText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  centered: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
  },
  disabled: {
    opacity: 0.45,
  },
});
