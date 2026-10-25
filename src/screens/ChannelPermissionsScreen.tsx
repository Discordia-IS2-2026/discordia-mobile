import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  changePermissionDecision,
  draftOverride,
  hasUnknownChannelPermissions,
  permissionDecision,
  refreshServerPermissions,
  useChannelPermissions,
  useServerPermissions,
} from "@discordia/core";
import type {
  Channel,
  PermissionDecision,
  ServerSummary,
} from "@discordia/core";
import { useNav } from "../navigation";
import {
  isKnownServerPermission,
  permissionLabels,
} from "../roles/permissionLabels";
import { colors, radius, spacing } from "../theme";

const decisions: { value: PermissionDecision; label: string }[] = [
  { value: "allow", label: "Permitir" },
  { value: "inherit", label: "Heredar" },
  { value: "deny", label: "Denegar" },
];

export function ChannelPermissionsScreen({
  channel,
  server,
}: {
  channel: Channel;
  server: ServerSummary;
}) {
  const { go, registerGuard } = useNav();
  const insets = useSafeAreaInsets();
  const authority = useServerPermissions(server.id);
  const canManage = authority.permissions?.canManage === true;
  const correctServer = channel.serverId === server.id;
  const editor = useChannelPermissions(
    server.id,
    channel.id,
    channel.type,
    canManage && correctServer,
  );
  const [selected, setSelected] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const writing = useRef(false);
  const refreshing = useRef(false);
  const confirming = useRef(false);
  const mounted = useRef(true);
  const scope = `${server.id}:${channel.id}`;
  const latest = useRef({ dirty: editor.dirty, saving: editor.saving, scope });
  latest.current = { dirty: editor.dirty, saving: editor.saving, scope };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const confirmDiscard = useCallback(
    (action: () => void, message: string) => {
      if (confirming.current || writing.current || latest.current.saving)
        return;
      confirming.current = true;
      Alert.alert(
        "Cambios sin guardar",
        message,
        [
          {
            text: "Cancelar",
            style: "cancel",
            onPress: () => {
              confirming.current = false;
            },
          },
          {
            text: "Descartar",
            style: "destructive",
            onPress: () => {
              confirming.current = false;
              if (
                mounted.current &&
                latest.current.scope === scope &&
                !writing.current &&
                !latest.current.saving
              )
                action();
            },
          },
        ],
        {
          cancelable: true,
          onDismiss: () => {
            confirming.current = false;
          },
        },
      );
    },
    [scope],
  );

  useEffect(
    () =>
      registerGuard((next, proceed) => {
        // Ending the session must not be blocked by a draft from the previous account.
        if (
          next.name === "login" ||
          next.name === "register" ||
          next.name === "forgot"
        ) {
          proceed();
          return;
        }
        if (writing.current || latest.current.saving) return;
        if (
          next.name === "channel-permissions" &&
          next.channel.id === channel.id &&
          next.server.id === server.id
        ) {
          proceed();
          return;
        }
        if (latest.current.dirty)
          confirmDiscard(
            proceed,
            "Tenés cambios de permisos sin guardar. ¿Querés descartarlos y salir?",
          );
        else proceed();
      }),
    [channel.id, server.id, registerGuard, confirmDiscard],
  );

  const back = useCallback(
    () => go({ name: "server", server, key: Date.now() }),
    [go, server],
  );
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        back();
        return true;
      },
    );
    return () => subscription.remove();
  }, [back]);

  // A normal refresh lets Core detect changed versions/roles without rebasing drafts.
  const refreshRef = useRef(editor.refresh);
  refreshRef.current = editor.refresh;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (
        state === "active" &&
        !writing.current &&
        !refreshing.current &&
        !latest.current.saving
      ) {
        void refreshRef.current();
        void refreshServerPermissions(server.id);
      }
    });
    return () => subscription.remove();
  }, [server.id]);

  const selectedId = editor.roles.some((role) => role.roleId === selected)
    ? selected
    : editor.roles[0]?.roleId;
  useEffect(() => {
    setSelected(selectedId ?? "");
  }, [selectedId]);
  const role = editor.roles.find((item) => item.roleId === selectedId);
  const baseline = editor.snapshot?.data.find(
    (item) => item.roleId === selectedId,
  );
  const override = baseline
    ? draftOverride(baseline, editor.drafts[baseline.roleId])
    : { allow: [], deny: [] };
  const unknown =
    !!editor.snapshot &&
    !!baseline &&
    hasUnknownChannelPermissions(editor.snapshot, baseline);
  const unavailable =
    !canManage ||
    authority.isLoading ||
    !correctServer ||
    editor.loading ||
    editor.saving ||
    editor.denied;
  const roleUnavailable = unavailable || !baseline || unknown;

  async function save() {
    if (
      writing.current ||
      unavailable ||
      editor.conflict ||
      editor.validation ||
      !editor.dirty
    )
      return;
    writing.current = true;
    setNotice(null);
    try {
      const saved = await editor.save();
      if (saved && mounted.current) setNotice("Permisos del canal guardados");
    } finally {
      writing.current = false;
    }
  }

  function recover() {
    confirmDiscard(() => {
      setNotice(null);
      // Core replaces snapshot/drafts only after a successful, validated GET.
      void editor.refresh(true);
    }, "¿Descartar tus cambios y cargar los permisos actuales del canal? Si falla la consulta, tus cambios se conservarán.");
  }

  const button = (
    label: string,
    onPress: () => void,
    disabled = false,
    primary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        {button("Volver al servidor", back, editor.saving)}
        <Text accessibilityRole="header" style={styles.title}>
          Permisos de {channel.type === "TEXT" ? "#" : "🔊 "}
          {channel.name}
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        {!correctServer && (
          <Text accessibilityRole="alert" style={styles.error}>
            Este canal no pertenece al servidor seleccionado.
          </Text>
        )}
        {(authority.isLoading || (editor.loading && !editor.snapshot)) && (
          <View style={styles.row}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.hint}>Cargando permisos…</Text>
          </View>
        )}
        {authority.error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {authority.error}
          </Text>
        )}
        {!authority.isLoading && !canManage && !authority.error && (
          <Text accessibilityRole="alert" style={styles.error}>
            Solo el owner o un administrador puede editar los permisos del
            canal. Gestionar roles no habilita esta operación.
          </Text>
        )}
        {editor.error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {editor.error}
          </Text>
        )}
        {editor.validation && editor.validation !== editor.error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {editor.validation}
          </Text>
        )}

        {button(
          "Actualizar configuración",
          async () => {
            if (refreshing.current || writing.current) return;
            refreshing.current = true;
            setNotice(null);
            try {
              if (canManage) await editor.refresh();
              else await refreshServerPermissions(server.id);
            } finally {
              refreshing.current = false;
            }
          },
          editor.loading ||
            editor.saving ||
            authority.isLoading ||
            !correctServer ||
            (editor.conflict && canManage),
        )}
        {(editor.dirty || editor.conflict || editor.denied) &&
          button(
            "Descartar cambios y actualizar",
            recover,
            editor.loading || editor.saving || !canManage,
          )}

        {editor.snapshot && canManage && correctServer && (
          <>
            <Text style={styles.hint}>
              Elegí un rol. Los cambios de todos los roles se guardan juntos.
              Heredar conserva el resultado de los permisos base y de los demás
              roles según su jerarquía.
            </Text>
            {!editor.roles.length ? (
              <Text style={styles.hint}>
                No hay roles disponibles en este servidor.
              </Text>
            ) : (
              <>
                {button(
                  `Seleccionar rol: ${role?.name ?? "Elegí un rol"}`,
                  () => setSelecting(true),
                  editor.saving,
                )}
                {role && (
                  <View style={styles.card}>
                    <Text style={styles.subtitle}>{role.name}</Text>
                    {editor.drafts[role.roleId] && (
                      <Text style={styles.hint}>
                        Este rol tiene cambios pendientes.
                      </Text>
                    )}
                    {!baseline && (
                      <Text style={styles.error}>
                        Este rol es nuevo. Actualizá la configuración antes de
                        editarlo; si hay cambios pendientes, usá «Descartar
                        cambios y actualizar».
                      </Text>
                    )}
                    {unknown && (
                      <Text style={styles.error}>
                        Hay permisos que esta versión no reconoce. Se
                        conservarán; actualizá la aplicación antes de modificar
                        este rol.
                      </Text>
                    )}
                    {baseline &&
                      editor.snapshot.availablePermissions.map((permission) => {
                        const info = isKnownServerPermission(permission)
                          ? permissionLabels[permission]
                          : null;
                        const decision = permissionDecision(
                          override,
                          permission,
                        );
                        return (
                          <View key={permission} style={styles.permission}>
                            <Text style={styles.subtitle}>
                              {info?.title ?? "Permiso no reconocido"}
                            </Text>
                            {info && (
                              <Text style={styles.hint}>
                                {info.description}
                              </Text>
                            )}
                            <View
                              accessibilityLabel={
                                info?.title ?? "Permiso no reconocido"
                              }
                              style={styles.row}
                            >
                              {decisions.map((item) => (
                                <Pressable
                                  key={item.value}
                                  accessibilityRole="radio"
                                  accessibilityLabel={`${info?.title ?? "Permiso no reconocido"}: ${item.label}`}
                                  accessibilityState={{
                                    checked: decision === item.value,
                                    disabled: roleUnavailable || !info,
                                  }}
                                  disabled={roleUnavailable || !info}
                                  onPress={() => {
                                    setNotice(null);
                                    editor.setDraft(
                                      baseline.roleId,
                                      changePermissionDecision(
                                        override,
                                        permission,
                                        item.value,
                                      ),
                                    );
                                  }}
                                  style={[
                                    styles.button,
                                    styles.segment,
                                    decision === item.value && styles.selected,
                                    (roleUnavailable || !info) &&
                                      styles.disabled,
                                  ]}
                                >
                                  <Text style={styles.buttonText}>
                                    {decision === item.value ? "✓ " : ""}
                                    {item.label}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        );
                      })}
                    <View style={styles.roleActions}>
                      {button(
                        "Restablecer permisos del rol",
                        () => {
                          setNotice(null);
                          editor.setDraft(baseline!.roleId, { reset: true });
                        },
                        roleUnavailable ||
                          (!baseline?.configured &&
                            !editor.drafts[role.roleId]),
                      )}
                      {button(
                        "Deshacer cambios del rol",
                        () => {
                          setNotice(null);
                          editor.setDraft(baseline!.roleId, {
                            allow: baseline!.allow,
                            deny: baseline!.deny,
                          });
                        },
                        roleUnavailable || !editor.drafts[role.roleId],
                      )}
                    </View>
                  </View>
                )}
              </>
            )}
          </>
        )}
        {editor.dirty && (
          <View style={styles.saveBar}>
            <Text style={styles.subtitle}>Cambios sin guardar</Text>
            <Text style={styles.hint}>
              Se guardarán todos los roles modificados.
            </Text>
            <View style={styles.row}>
              {button(
                "Cancelar cambios",
                () =>
                  confirmDiscard(() => {
                    setNotice(null);
                    editor.cancel();
                  }, "¿Descartar todos los cambios de permisos de este canal?"),
                editor.saving || editor.loading,
              )}
              {button(
                editor.saving ? "Guardando…" : "Guardar cambios",
                () => void save(),
                unavailable || editor.conflict || !!editor.validation,
                true,
              )}
            </View>
          </View>
        )}
      </ScrollView>
      {notice && (
        <View
          accessibilityLiveRegion="polite"
          pointerEvents="none"
          style={styles.toast}
        >
          <Text style={styles.buttonText}>{notice}</Text>
        </View>
      )}
      {selecting && (
        <Modal
          transparent
          animationType="fade"
          visible
          onRequestClose={() => setSelecting(false)}
        >
          <View style={styles.backdrop}>
            <View accessibilityViewIsModal style={styles.selector}>
              <Text style={styles.title}>Seleccionar rol</Text>
              <ScrollView>
                {editor.roles.map((item) => (
                  <Pressable
                    key={item.roleId}
                    accessibilityRole="radio"
                    accessibilityLabel={item.name}
                    accessibilityState={{ checked: item.roleId === selectedId }}
                    onPress={() => {
                      setSelected(item.roleId);
                      setSelecting(false);
                    }}
                    style={[
                      styles.button,
                      item.roleId === selectedId && styles.selected,
                    ]}
                  >
                    <Text style={styles.buttonText}>
                      {item.roleId === selectedId ? "✓ " : ""}
                      {item.name}
                      {editor.drafts[item.roleId]
                        ? " · Cambios pendientes"
                        : ""}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              {button("Cerrar selector", () => setSelecting(false))}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    padding: spacing.lg,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    color: colors.textStrong,
    fontSize: 20,
    fontWeight: "700",
    flexShrink: 1,
  },
  content: { padding: spacing.lg, gap: spacing.md },
  card: {
    padding: spacing.md,
    gap: spacing.md,
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  subtitle: { color: colors.textStrong, fontSize: 15, fontWeight: "600" },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  error: { color: "#ffb0b9", fontSize: 14, lineHeight: 20 },
  row: {
    flexDirection: "row",
    gap: spacing.sm,
    flexWrap: "wrap",
    alignItems: "center",
  },
  permission: {
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.md,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  buttonText: { color: colors.text, fontSize: 14, textAlign: "center" },
  segment: { flex: 1, minWidth: 82 },
  selected: { borderColor: colors.accent, backgroundColor: "#303354" },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  roleActions: { gap: spacing.sm, paddingTop: spacing.sm },
  saveBar: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
    paddingTop: spacing.md,
  },
  toast: {
    position: "absolute",
    bottom: 24,
    left: 16,
    right: 16,
    padding: spacing.md,
    backgroundColor: "#263e35",
    borderRadius: radius.md,
  },
  backdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: "rgba(0,0,0,0.7)",
  },
  selector: {
    maxHeight: "80%",
    backgroundColor: colors.panel,
    padding: spacing.lg,
    gap: spacing.md,
    borderRadius: radius.lg,
  },
});
