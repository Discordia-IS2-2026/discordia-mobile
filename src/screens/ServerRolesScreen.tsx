import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  getRoleManagementErrorMessage,
  useRoleManagement,
} from "@discordia/core";
import type { ServerSummary } from "@discordia/core";

import {
  RoleReorderButtons,
  RoleReorderToolbar,
} from "../components/roles/RoleReorderControls";
import { useNav } from "../navigation";
import type { RoleEditorTab } from "../navigation";
import { permissionSummary } from "../roles/permissionLabels";
import { useRoleOrder } from "../roles/useRoleOrder";
import { colors, radius, spacing } from "../theme";
import { RoleEditorScreen } from "./RoleEditorScreen";

export interface ServerRolesScreenProps {
  server: ServerSummary;
  roleId?: string;
  initialTab?: RoleEditorTab;
}

export function ServerRolesScreen({
  server,
  roleId,
  initialTab = "permissions",
}: ServerRolesScreenProps) {
  const { route, go } = useNav();
  const insets = useSafeAreaInsets();
  const management = useRoleManagement(server.id);
  const { context, roles, isLoading, error, reload, createRole, reorderRoles } =
    management;

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [administrationError, setAdministrationError] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const handleOrderSaved = useCallback(() => {
    setNotice("Orden de roles guardado");
  }, []);

  const order = useRoleOrder({
    serverId: server.id,
    context,
    isLoading,
    loadError: error,
    reload,
    reorderRoles,
    onSaved: handleOrderSaved,
  });

  const creatingRef = useRef(false);
  const confirmingRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeRef = useRef(server.id);
  scopeRef.current = server.id;

  const routeRoleId =
    route.name === "role-editor" && route.server.id === server.id
      ? route.roleId
      : undefined;
  const routeTab =
    route.name === "role-editor" && route.server.id === server.id
      ? route.tab
      : undefined;
  const activeRoleId = roleId ?? routeRoleId;

  const createDirty = showCreate && name.length > 0;
  const busy = creating || order.saving;
  const hasUnsavedChanges = createDirty || order.dirty;

  const latestRef = useRef({
    serverId: server.id,
    busy,
    hasUnsavedChanges,
  });
  latestRef.current = {
    serverId: server.id,
    busy,
    hasUnsavedChanges,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setShowCreate(false);
    setName("");
    setCreating(false);
    setCreateError(null);
    setAdministrationError(null);
    setNotice(null);
  }, [server.id]);

  useEffect(() => {
    if (!notice || activeRoleId) return;
    const timer = setTimeout(() => {
      setNotice(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [notice, activeRoleId]);

  const orderedRoles = useMemo(
    () =>
      [...roles]
        .filter((role) => role.serverId === server.id)
        .sort((a, b) => b.position - a.position || a.id.localeCompare(b.id)),
    [roles, server.id],
  );

  const activeContext = order.editing ? order.base : context;

  const displayRoles = useMemo(() => {
    if (!order.editing) return orderedRoles;
    const sourceRoles = order.base?.roles ?? orderedRoles;
    const byId = new Map(sourceRoles.map((role) => [role.id, role]));
    return order.ids
      .map((id) => byId.get(id))
      .filter((role): role is NonNullable<typeof role> => Boolean(role));
  }, [order.base, order.editing, order.ids, orderedRoles]);

  const confirmIfDirty = useCallback((onConfirm: () => void) => {
    const current = latestRef.current;
    if (current.busy || confirmingRef.current) return;
    if (!current.hasUnsavedChanges) {
      onConfirm();
      return;
    }
    const expectedServerId = current.serverId;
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
            if (!mountedRef.current || scopeRef.current !== expectedServerId)
              return;
            onConfirm();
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
  }, []);

  const handleBackToServer = useCallback(() => {
    confirmIfDirty(() => {
      order.cancel();
      setShowCreate(false);
      setName("");
      setCreateError(null);
      setNotice(null);
      go({ name: "server", server, key: Date.now() });
    });
  }, [confirmIfDirty, go, order, server]);

  useEffect(() => {
    if (activeRoleId) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        handleBackToServer();
        return true;
      },
    );
    return () => subscription.remove();
  }, [activeRoleId, handleBackToServer]);

  const handleSelectRole = (selectedRoleId: string) => {
    if (order.editing || busy) return;
    confirmIfDirty(() => {
      setShowCreate(false);
      setName("");
      setCreateError(null);
      setAdministrationError(null);
      setNotice(null);
      go({ name: "role-editor", server, roleId: selectedRoleId });
    });
  };

  const handleStartReorder = () => {
    if (!order.canStart || busy) return;
    confirmIfDirty(() => {
      setShowCreate(false);
      setName("");
      setCreateError(null);
      setNotice(null);
      order.start();
    });
  };

  async function handleCreateRole() {
    setNotice(null);
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 100) {
      setCreateError("El nombre debe tener entre 1 y 100 caracteres.");
      return;
    }
    if (
      creatingRef.current ||
      order.editing ||
      !context?.actor.canCreateRoles ||
      isLoading ||
      Boolean(error)
    ) {
      return;
    }
    const expectedServerId = server.id;
    creatingRef.current = true;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createRole(trimmed);
      if (!mountedRef.current || scopeRef.current !== expectedServerId) return;
      setName("");
      setShowCreate(false);
      setNotice("Rol creado");
      go({ name: "role-editor", server, roleId: created.id });
    } catch (caught) {
      if (mountedRef.current && scopeRef.current === expectedServerId) {
        setCreateError(
          getRoleManagementErrorMessage(caught, "No pudimos crear el rol."),
        );
      }
    } finally {
      creatingRef.current = false;
      if (mountedRef.current && scopeRef.current === expectedServerId) {
        setCreating(false);
      }
    }
  }

  if (activeRoleId) {
    return (
      <RoleEditorScreen
        initialNotice={notice}
        initialTab={routeTab ?? initialTab}
        management={management}
        onBack={() => go({ name: "roles", server })}
        onClearNotice={() => setNotice(null)}
        onDeleted={() => {
          setAdministrationError(null);
          setNotice("Rol eliminado");
          go({ name: "roles", server });
        }}
        onDeleteNotFound={(message) => {
          if (!mountedRef.current || scopeRef.current !== server.id) return;
          setNotice(null);
          setAdministrationError(message);
        }}
        roleId={activeRoleId}
        server={server}
      />
    );
  }

  const canCreate = context?.actor.canCreateRoles === true;
  const createButtonDisabled = busy || isLoading || Boolean(error);
  const confirmCreateDisabled =
    busy || isLoading || Boolean(error) || !canCreate;
  const refreshing = isLoading && context !== null;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityLabel="Volver al servidor"
          accessibilityRole="button"
          disabled={busy}
          onPress={handleBackToServer}
          style={[styles.backButton, busy && styles.disabled]}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={styles.headerTitle}>
            Roles · {server.name}
          </Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>
            Jerarquía de mayor a menor posición
          </Text>
        </View>
        <View style={styles.headerActions}>
          {!order.editing && order.canStart && (
            <Pressable
              accessibilityLabel="Reordenar"
              accessibilityRole="button"
              disabled={createButtonDisabled}
              onPress={handleStartReorder}
              style={({ pressed }) => [
                styles.reorderTrigger,
                createButtonDisabled && styles.disabled,
                pressed && !createButtonDisabled && styles.pressed,
              ]}
            >
              <Text style={styles.reorderTriggerText}>Reordenar</Text>
            </Pressable>
          )}
          {!order.editing && canCreate && !showCreate && (
            <Pressable
              accessibilityLabel="Crear rol"
              accessibilityRole="button"
              disabled={createButtonDisabled}
              onPress={() => {
                setShowCreate(true);
                setName("");
                setCreateError(null);
                setNotice(null);
              }}
              style={({ pressed }) => [
                styles.createTrigger,
                createButtonDisabled && styles.disabled,
                pressed && !createButtonDisabled && styles.pressed,
              ]}
            >
              <Text style={styles.createTriggerText}>Crear rol</Text>
            </Pressable>
          )}
        </View>
      </View>

      {refreshing && (
        <View accessibilityLiveRegion="polite" style={styles.statusBanner}>
          <Text style={styles.statusText}>Actualizando capacidades...</Text>
        </View>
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

      {administrationError && !error && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {administrationError}
          </Text>
        </View>
      )}

      {order.editing && (
        <RoleReorderToolbar
          announcement={order.announcement}
          blocked={isLoading || Boolean(error)}
          dirty={order.dirty}
          error={order.error}
          loading={isLoading}
          onCancel={order.cancel}
          onRecover={() => void order.recover()}
          onSave={() => void order.save()}
          saving={order.saving}
          stale={order.stale}
        />
      )}

      {!order.editing && showCreate && (
        <View style={styles.createCard}>
          <Text style={styles.createLabel}>Nombre del nuevo rol</Text>
          <TextInput
            accessibilityLabel="Nombre del nuevo rol"
            editable={!creating}
            maxLength={100}
            onChangeText={(value) => {
              setName(value);
              if (createError) setCreateError(null);
              if (notice) setNotice(null);
            }}
            placeholder="Ej. Moderadores"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={name}
          />
          {createError && (
            <Text accessibilityRole="alert" style={styles.createError}>
              {createError}
            </Text>
          )}
          <View style={styles.createActions}>
            <Pressable
              accessibilityLabel="Cancelar creación"
              accessibilityRole="button"
              disabled={creating}
              onPress={() => {
                confirmIfDirty(() => {
                  setShowCreate(false);
                  setName("");
                  setCreateError(null);
                });
              }}
              style={[styles.secondaryButton, creating && styles.disabled]}
            >
              <Text style={styles.secondaryButtonText}>Cancelar creación</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Confirmar creación"
              accessibilityRole="button"
              disabled={confirmCreateDisabled}
              onPress={() => void handleCreateRole()}
              style={[
                styles.primaryButton,
                confirmCreateDisabled && styles.disabled,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {creating ? "Creando..." : "Confirmar creación"}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      <FlatList
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        data={displayRoles}
        keyExtractor={(role) => role.id}
        ListEmptyComponent={
          isLoading && !context ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color={colors.accent} size="small" />
              <Text style={styles.empty}>Cargando roles...</Text>
            </View>
          ) : !error ? (
            <Text style={styles.empty}>No hay roles en este servidor.</Text>
          ) : null
        }
        renderItem={({ item, index }) => {
          const isDefault = activeContext?.defaultRoleId === item.id;
          const capabilities = activeContext?.roles.find(
            (role) => role.id === item.id,
          )?.capabilities;
          const readOnly = Boolean(
            capabilities && !capabilities.canEditPermissions,
          );
          const protectedPosition = Boolean(
            order.editing && capabilities && !capabilities.canReorder,
          );
          const effectivePosition = order.editing
            ? displayRoles.length - index - 1
            : item.position;

          const rowContent = (
            <View style={styles.roleInfo}>
              <View style={styles.roleHeader}>
                <Text style={styles.roleName}>{item.name}</Text>
                {isDefault && (
                  <View style={styles.defaultBadge}>
                    <Text style={styles.defaultBadgeText}>Predeterminado</Text>
                  </View>
                )}
                {readOnly && (
                  <View style={styles.readOnlyBadge}>
                    <Text style={styles.readOnlyBadgeText}>Solo lectura</Text>
                  </View>
                )}
                {protectedPosition && (
                  <View style={styles.protectedBadge}>
                    <Text style={styles.protectedBadgeText}>
                      Posición protegida
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.roleHierarchy}>
                Jerarquía #{index + 1} · Posición {effectivePosition}
              </Text>
              <Text numberOfLines={2} style={styles.rolePermissions}>
                {permissionSummary(item)}
              </Text>
            </View>
          );

          if (order.editing) {
            return (
              <View
                style={[
                  styles.roleRow,
                  protectedPosition && styles.roleRowProtected,
                ]}
              >
                {rowContent}
                <RoleReorderButtons
                  canMoveDown={order.canMove(item.id, "down")}
                  canMoveUp={order.canMove(item.id, "up")}
                  onMoveDown={() => order.move(item.id, "down")}
                  onMoveUp={() => order.move(item.id, "up")}
                  roleName={item.name}
                />
              </View>
            );
          }

          return (
            <Pressable
              accessibilityRole="button"
              disabled={creating}
              onPress={() => handleSelectRole(item.id)}
              style={({ pressed }) => [
                styles.roleRow,
                pressed && !creating && styles.pressed,
                creating && styles.disabled,
              ]}
            >
              {rowContent}
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          );
        }}
      />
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
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: "800",
  },
  headerSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  reorderTrigger: {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.panelElevated,
  },
  reorderTriggerText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  createTrigger: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.accent,
  },
  createTriggerText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "800",
  },
  statusBanner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  statusText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  successBanner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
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
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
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
  },
  retryText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  createCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.panel,
  },
  createLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  createError: {
    color: "#f08d91",
    fontSize: 13,
  },
  createActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  secondaryButton: {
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
  secondaryButtonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  primaryButton: {
    flex: 1,
    minHeight: 40,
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
  list: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  roleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  roleRowProtected: {
    borderColor: colors.border,
  },
  roleInfo: {
    flex: 1,
    gap: 4,
  },
  roleHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  roleName: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: "800",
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
  protectedBadge: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    backgroundColor: colors.panelElevated,
  },
  protectedBadgeText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  roleHierarchy: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  rolePermissions: {
    color: colors.text,
    fontSize: 12,
  },
  chevron: {
    color: colors.textMuted,
    fontSize: 20,
    fontWeight: "700",
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginTop: spacing.xl,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  disabled: {
    opacity: 0.45,
  },
});
