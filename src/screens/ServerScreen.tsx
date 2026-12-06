import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  Image,
  View,
} from "react-native";

import {
  clearServerPermissionsCache,
  defaultServerChannel,
  getUserErrorMessage,
  invitesApi,
  serversApi,
  useAuth,
  useNotificationSettings,
  useOwnershipTransfers,
  useServerPermissions,
  useServerOrderRealtime,
  useVoicePresence,
  useServerMembers,
  useServerBoosts,
  useChannelUnreadWithThreads,
  boostLevelSummary,
  nextLevelLabel,
} from "@discordia/core";
import type {
  Category,
  Channel,
  DefaultPermissions,
  Server,
  ServerSummary,
} from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useNav } from "../navigation";
import type { Route } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { DragOrderList } from "../components/DragOrderList";
import { ServerRail } from "../components/ServerRail";
import {
  ChevronDownIcon,
  HashIcon,
  PlusIcon,
  ImageIcon,
  SparklesIcon,
  SearchIcon,
  ShieldIcon,
  UsersIcon,
  VolumeIcon,
} from "../components/icons";
import { ActionSheet } from "../components/ActionSheet";
import { MutedIcon } from "../components/MutedIcon";
import { NotificationBell } from "../components/NotificationBell";
import { NotificationSettingsOptions } from "../components/NotificationSettingsOptions";
import {
  ServerNotificationSettings,
  ServerNotificationsSheet,
  serverOptionsPressProps,
} from "../components/ServerNotificationSettings";
import { ServerProfileSettings } from "../components/ServerProfileSettings";
import { ServerActivityMetricsPanel } from "../components/ServerActivityMetricsPanel";
import { LoadingStatus } from "../components/LoadingStatus";
import { AuditLogScreen } from "./AuditLogScreen";
import { useServers } from "../servers";
import { VoiceChannelsPanel } from "../components/voice/VoiceChannelsPanel";
import { MentionBadge } from "../components/MentionBadge";
import { mentionCountLabel } from "../mentionCount";
import {
  accessibleOrderDestination,
  canReorder,
  orderBlockEnd,
  reorderRows,
} from "../reordering";
import { useServerOrder } from "../useServerOrder";
import { useVisibleChannels } from "../useVisibleChannels";
import { useVoice } from "../voice/useVoice";
import { decorateVoiceRows } from "../voice/voiceLogic";

interface ServerScreenProps {
  server: ServerSummary;
  /** Recién entrado al servidor: abrir su canal predeterminado. */
  openDefaultChannel?: boolean;
  /** Abrir Ajustes del servidor al entrar ("Ajustes del servidor" de la hoja del long press). */
  openSettings?: boolean;
  /** Con openSettings: a dónde vuelve al cerrar los ajustes. */
  settingsBack?: Route;
}

function SettingsModal({
  server,
  isOwner,
  onClose,
  onDelete,
  onLeave,
  onOpenRoles,
  onOpenTransfers,
  onOpenInvite,
  onServerSaved,
  pendingTransferCount,
}: {
  server: ServerSummary;
  isOwner: boolean;
  onClose: () => void;
  onServerSaved: (server: Server) => void;
  onDelete: () => void;
  onLeave: () => void;
  onOpenRoles: () => void;
  onOpenTransfers: () => void;
  onOpenInvite: () => void;
  /** Solicitudes recibidas y pendientes de ESTE servidor (las enviadas no piden nada). */
  pendingTransferCount: number;
}) {
  const [permissions, setPermissions] = useState<DefaultPermissions | null>(
    null,
  );
  const [permissionsError, setPermissionsError] = useState<string | null>(null);
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const metricInsets = useSafeAreaInsets();
  // No se cierra a mitad de un guardado: se perdería el aviso del resultado.
  const requestClose = () => {
    if (!isSavingProfile) onClose();
  };

  useEffect(() => {
    let cancelled = false;
    serversApi
      .getDefaultPermissions(server.id)
      .then((result) => {
        if (!cancelled) setPermissions(result);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setPermissionsError(
            getUserErrorMessage(
              caught,
              "No pudimos cargar los permisos del servidor.",
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [server.id]);

  const mentionRolesAllowed =
    permissions?.permissions.includes("MENTION_ROLES") ?? false;
  const mentionEveryoneAllowed =
    permissions?.permissions.includes("MENTION_EVERYONE") ?? false;

  async function setDefaultPermission(permission: string, allowed: boolean) {
    if (!permissions || isSavingPermissions) return;
    const previous = permissions;
    const nextPermissions = allowed
      ? [
          ...previous.permissions.filter((item) => item !== permission),
          permission,
        ]
      : previous.permissions.filter((item) => item !== permission);

    setPermissions({ ...previous, permissions: nextPermissions });
    setIsSavingPermissions(true);
    setPermissionsError(null);
    try {
      setPermissions(
        await serversApi.updateDefaultPermissions(server.id, nextPermissions),
      );
      // El autocompletado de canales usa la caché de `useServerPermissions`;
      // invalidarla para que tome el cambio sin reiniciar la app.
      clearServerPermissionsCache();
    } catch (caught) {
      setPermissions(previous);
      setPermissionsError(
        getUserErrorMessage(caught, "No pudimos guardar el cambio."),
      );
    } finally {
      setIsSavingPermissions(false);
    }
  }

  if (metricsOpen && permissions?.canManage) return (
    <Modal animationType="slide" visible onRequestClose={() => setMetricsOpen(false)}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: metricInsets.top + spacing.md, paddingBottom: metricInsets.bottom }}>
        <Pressable accessibilityRole="button" onPress={() => setMetricsOpen(false)} style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>Volver a ajustes</Text>
        </Pressable>
        <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
          <Text style={styles.modalTitle}>{server.name}</Text>
          <ServerActivityMetricsPanel serverId={server.id} serverName={server.name} />
        </ScrollView>
      </View>
    </Modal>
  );

  return (
    <Modal animationType="fade" onRequestClose={requestClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalCard, styles.settingsCard]}>
          <Text style={styles.modalTitle}>Ajustes del servidor</Text>
          <Text style={styles.modalHint}>{server.name}</Text>

          <ScrollView
            contentContainerStyle={styles.settingsScrollContent}
            showsVerticalScrollIndicator={false}
            style={styles.settingsScroll}
          >
            {/* Como en la web: con canManage (owner o ADMINISTRATOR) arranca con la información. */}
            {permissions?.canManage ? (
              <ServerProfileSettings
                onSaved={onServerSaved}
                onSavingChange={setIsSavingProfile}
                server={server}
              />
            ) : null}
            <Text
              style={[
                styles.sectionTitle,
                !permissions?.canManage && styles.firstSectionTitle,
              ]}
            >
              Invitar al servidor
            </Text>
            <Text style={styles.sectionHint}>
              Generá un código y compartilo. La otra persona lo ingresa desde
              Inicio → "Unirse con código".
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenInvite}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Invitar a personas</Text>
            </Pressable>

            {permissions?.canManage && <Pressable accessibilityRole="button" onPress={() => setMetricsOpen(true)} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Ver métricas</Text>
            </Pressable>}
            <Text style={styles.sectionTitle}>Notificaciones</Text>
            <Text style={styles.sectionHint}>
              Solo para vos. Los canales usan este nivel salvo que les elijas otro;
              silenciar el servidor apaga los avisos de todos sus canales. Los no
              leídos y las menciones se siguen contando.
            </Text>
            <ServerNotificationSettings serverId={server.id} />

            <Text style={styles.sectionTitle}>Menciones a roles</Text>
            <Text style={styles.sectionHint}>
              Permite que cualquier miembro mencione un rol con @rol y notifique a
              sus integrantes. Si lo desactivás, solo podrán hacerlo quienes
              tengan el permiso por alguno de sus roles.
            </Text>
            {permissions ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Permitir que los miembros mencionen roles
                </Text>
                <Switch
                  accessibilityLabel="Permitir que los miembros mencionen roles"
                  disabled={!permissions.canManage || isSavingPermissions}
                  onValueChange={(value) =>
                    void setDefaultPermission("MENTION_ROLES", value)
                  }
                  trackColor={{
                    false: colors.borderStrong,
                    true: "rgba(98, 102, 232, 0.6)",
                  }}
                  value={mentionRolesAllowed}
                />
              </View>
            ) : (
              !permissionsError && (
                <LoadingStatus label="Cargando permisos..." />
              )
            )}
            {isSavingPermissions && (
              <LoadingStatus label="Guardando permisos..." />
            )}
            {permissionsError && (
              <Text accessibilityRole="alert" style={styles.settingsError}>
                {permissionsError}
              </Text>
            )}
            {permissions && !permissions.canManage && (
              <Text style={styles.sectionHint}>
                Solo el dueño o un administrador puede cambiar esta opción.
              </Text>
            )}

            <Text style={styles.sectionTitle}>Menciones a todo el servidor</Text>
            <Text style={styles.sectionHint}>
              Permite que cualquier miembro mencione a todo el servidor con
              @everyone. Está apagado por defecto: solo el dueño, los
              administradores y quienes lo tengan por un rol pueden usarlo hasta
              que lo actives.
            </Text>
            {permissions && (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Permitir que los miembros mencionen a todo el servidor
                </Text>
                <Switch
                  accessibilityLabel="Permitir que los miembros mencionen a todo el servidor"
                  disabled={!permissions.canManage || isSavingPermissions}
                  onValueChange={(value) =>
                    void setDefaultPermission("MENTION_EVERYONE", value)
                  }
                  trackColor={{
                    false: colors.borderStrong,
                    true: "rgba(98, 102, 232, 0.6)",
                  }}
                  value={mentionEveryoneAllowed}
                />
              </View>
            )}

            <Text style={styles.sectionTitle}>Roles del servidor</Text>
            <Text style={styles.sectionHint}>
              Consulta la jerarquía de roles y administra sus permisos generales.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenRoles}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Roles</Text>
            </Pressable>

            {permissions?.canManage && (
              <View accessibilityLabel="Apartado de registro de auditoría">
                <Text style={styles.sectionTitle}>Registro de auditoría</Text>
                <Text style={styles.sectionHint}>
                  Consultá las medidas de moderación, sus responsables y los usuarios afectados.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ver registro de auditoría del servidor"
                  disabled={isSavingProfile || isSavingPermissions}
                  onPress={() => setAuditOpen(true)}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Ver registro de auditoría</Text>
                </Pressable>
              </View>
            )}

            <Text style={styles.sectionTitle}>Transferencias de propiedad</Text>
            <Text style={styles.sectionHint}>
              Revisa las solicitudes pendientes enviadas o recibidas.
            </Text>
            <Pressable
              accessibilityLabel={
                pendingTransferCount > 0
                  ? "Ver transferencias pendientes, tiene solicitudes pendientes"
                  : "Ver transferencias pendientes"
              }
              accessibilityRole="button"
              onPress={onOpenTransfers}
              style={[styles.secondaryButton, styles.transfersButton]}
            >
              <Text style={styles.secondaryButtonText}>
                Ver transferencias pendientes
              </Text>
              {/* Un punto rojo, sin número (como la corona de la web). */}
              {pendingTransferCount > 0 ? (
                <View
                  accessible
                  accessibilityLabel="tiene solicitudes pendientes"
                  pointerEvents="none"
                  style={styles.transfersPendingDot}
                />
              ) : null}
            </Pressable>

            <Text style={[styles.sectionTitle, styles.dangerZoneTitle]}>
              Zona de riesgo
            </Text>
            {isOwner ? (
              <Pressable onPress={onDelete} style={styles.dangerButton}>
                <Text style={styles.dangerButtonText}>Eliminar servidor</Text>
              </Pressable>
            ) : (
              <Pressable onPress={onLeave} style={styles.dangerButton}>
                <Text style={styles.dangerButtonText}>Abandonar servidor</Text>
              </Pressable>
            )}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            disabled={isSavingProfile}
            onPress={requestClose}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryButtonText}>Cerrar</Text>
          </Pressable>
        </View>
      </View>
      {auditOpen && permissions?.canManage && (
        <Modal animationType="slide" visible onRequestClose={() => setAuditOpen(false)}>
          <AuditLogScreen server={server} onBack={() => setAuditOpen(false)} />
        </Modal>
      )}
    </Modal>
  );
}

function DeleteServerModal({
  server,
  onClose,
  onDeleted,
}: {
  server: ServerSummary;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleDelete() {
    if (name.trim() !== server.name) {
      setError("El nombre no coincide.");
      return;
    }
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      await serversApi.delete(server.id, server.name);
      onDeleted();
    } catch (caught) {
      setError(getUserErrorMessage(caught, "No se pudo eliminar el servidor."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Eliminar servidor</Text>
          <Text style={styles.modalHint}>
            Esto lo borra definitivamente, con todos sus canales. Escribi{" "}
            <Text style={styles.inlineStrong}>{server.name}</Text> para
            confirmar.
          </Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setName}
            placeholder={server.name}
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={name}
          />
          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={isSubmitting}
              onPress={handleDelete}
              style={({ pressed }) => [
                styles.deleteButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.deleteButtonText}>
                {isSubmitting ? "Eliminando..." : "Eliminar"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function InviteModal({
  server,
  onClose,
}: {
  server: ServerSummary;
  onClose: () => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const loadCode = useCallback(async () => {
    setError(null);
    setIsLoading(true);
    try {
      const invite = await invitesApi.create(server.id);
      setCode(invite.code);
    } catch (caught) {
      setError(getUserErrorMessage(caught, "No pudimos generar el código."));
    } finally {
      setIsLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    void loadCode();
  }, [loadCode]);

  const shareCode = async () => {
    if (!code) return;
    await Share.share({
      message: `Únete a "${server.name}" en Discordia con el código: ${code}`,
    });
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Invitación para {server.name}</Text>
          {isLoading ? (
            <Text style={styles.modalHint}>Generando código...</Text>
          ) : error ? (
            <>
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
              <Pressable onPress={loadCode} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Reintentar</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.modalHint}>
                Compartí este código; quien lo ingrese en "Unirse con código"
                entra al servidor.
              </Text>
              <View style={styles.codeBox}>
                <Text selectable style={styles.codeText}>
                  {code}
                </Text>
              </View>
            </>
          )}
          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cerrar</Text>
            </Pressable>
            {code && (
              <Pressable onPress={shareCode} style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Compartir</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CreateChannelModal({
  server,
  categories,
  type,
  onClose,
  onCreated,
}: {
  server: ServerSummary;
  categories: Category[];
  type: "TEXT" | "VOICE";
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleCreate() {
    if (!name.trim() || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      await serversApi.createChannel(server.id, {
        name: name.trim(),
        type,
        categoryId,
      });
      onCreated();
      onClose();
    } catch (caught) {
      setError(getUserErrorMessage(caught, "No pudimos crear el canal."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>
            Crear canal de {type === "VOICE" ? "voz" : "texto"}
          </Text>
          <Text style={styles.label}>Nombre del canal</Text>
          <TextInput
            autoFocus
            maxLength={40}
            onChangeText={setName}
            onSubmitEditing={handleCreate}
            placeholder={type === "VOICE" ? "Sala de charla" : "general"}
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={name}
          />
          {categories.length > 0 && (
            <>
              <Text style={styles.label}>Categoría</Text>
              <View style={styles.chips}>
                <Pressable
                  onPress={() => setCategoryId(null)}
                  style={[
                    styles.chip,
                    categoryId === null && styles.chipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      categoryId === null && styles.chipTextSelected,
                    ]}
                  >
                    Sin categoría
                  </Text>
                </Pressable>
                {categories.map((category) => (
                  <Pressable
                    key={category.id}
                    onPress={() => setCategoryId(category.id)}
                    style={[
                      styles.chip,
                      categoryId === category.id && styles.chipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        categoryId === category.id && styles.chipTextSelected,
                      ]}
                    >
                      {category.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={isSubmitting || !name.trim()}
              onPress={handleCreate}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {isSubmitting ? "Creando..." : "Crear"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CreateCategoryModal({
  server,
  onClose,
  onCreated,
}: {
  server: ServerSummary;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleCreate() {
    if (!name.trim() || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      await serversApi.createCategory(server.id, { name: name.trim() });
      onCreated();
      onClose();
    } catch (caught) {
      setError(getUserErrorMessage(caught, "No pudimos crear la categoría."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Crear categoría</Text>
          <Text style={styles.label}>Nombre de la categoría</Text>
          <TextInput
            autoFocus
            maxLength={50}
            onChangeText={setName}
            onSubmitEditing={handleCreate}
            placeholder="Textos"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={name}
          />
          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={isSubmitting || !name.trim()}
              onPress={handleCreate}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {isSubmitting ? "Creando..." : "Crear"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function ServerScreen({
  server: routeServer,
  openDefaultChannel = false,
  openSettings = false,
  settingsBack,
}: ServerScreenProps) {
  // La ruta guarda una copia del servidor al navegar: la cabecera y los ajustes usan la
  // de la lista (useServers), que se actualiza al guardar y con server.updated. La de
  // la ruta solo sirve hasta que la lista la tenga.
  const { servers, updateServer } = useServers();
  const server = servers.find((item) => item.id === routeServer.id) ?? routeServer;
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  // Solicitudes recibidas y pendientes de ESTE servidor: el punto de la flechita y el
  // badge de "Ver transferencias pendientes" (que abre las de este servidor).
  const { transfers: ownershipTransfers } = useOwnershipTransfers();
  const pendingTransferCount = useMemo(() => {
    const me = user?.id.toLowerCase();
    if (!me || server.status === "suspended") return 0;
    return ownershipTransfers.filter(
      (transfer) =>
        transfer.status === "PENDING" &&
        transfer.serverId === server.id &&
        transfer.toUserId.toLowerCase() === me,
    ).length;
  }, [ownershipTransfers, server.id, server.status, user?.id]);
  const hasPendingTransfer = pendingTransferCount > 0;
  const boosts = useServerBoosts(server.id);
  const access = useVisibleChannels(server.id);
  const channels = access.channels;
  const [optionsChannel, setOptionsChannel] = useState<Channel | null>(null);
  useEffect(() => setOptionsChannel(null), [server.id]);
  // Mantener apretado el nombre: silenciar y notificaciones del servidor.
  const [isServerOptionsOpen, setIsServerOptionsOpen] = useState(false);
  useEffect(() => setIsServerOptionsOpen(false), [server.id]);
  const permissionContext = useServerPermissions(server.id);
  const canManageChannelPermissions =
    permissionContext.permissions?.canManage === true &&
    !permissionContext.isLoading &&
    !permissionContext.error;
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(openSettings);
  // Abiertos desde otra pantalla: cerrarlos (X o atrás) vuelve ahí, una sola vez. Las
  // acciones que siguen en el servidor (roles, invitar…) olvidan el regreso.
  const settingsReturn = useRef<Route | null>(openSettings ? (settingsBack ?? null) : null);
  const dismissSettings = () => {
    settingsReturn.current = null;
    setIsSettingsOpen(false);
  };
  const closeSettings = () => {
    const back = settingsReturn.current;
    dismissSettings();
    if (back) go(back);
  };
  const [isDeleting, setIsDeleting] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [channelType, setChannelType] = useState<"TEXT" | "VOICE" | null>(null);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [ownerId, setOwnerId] = useState(server.ownerId);
  // Un banner que no carga (URL vencida o storage caído) deja la cabecera de siempre.
  const [failedBanner, setFailedBanner] = useState<string | null>(null);
  const banner =
    server.bannerUrl && server.bannerUrl !== failedBanner ? server.bannerUrl : null;
  const voice = useVoice();

  // Presencia de los canales de voz de ESTE servidor (SCRUM-24): snapshot + deltas por socket.
  const voiceChannels = useMemo(
    () => channels.filter((channel) => channel.type === "VOICE"),
    [channels],
  );
  const voiceChannelIds = useMemo(
    () => voiceChannels.map((channel) => channel.id),
    [voiceChannels],
  );
  const { presence: voicePresence } = useVoicePresence(voiceChannelIds);

  const categoryRequest = useRef(0);
  const categoryScope = `${user?.id ?? ""}:${server.id}`;
  const currentCategoryScope = useRef(categoryScope);
  currentCategoryScope.current = categoryScope;
  const reloadCategories = useCallback(async () => {
    const generation = ++categoryRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const [loadedCategories, servers] = await Promise.all([
        serversApi.listCategories(server.id),
        serversApi.list(),
      ]);
      if (
        generation !== categoryRequest.current ||
        currentCategoryScope.current !== categoryScope
      )
        return;
      setCategories(loadedCategories);
      setOwnerId(servers.find((item) => item.id === server.id)?.ownerId ?? "");
    } catch (caught) {
      if (
        generation !== categoryRequest.current ||
        currentCategoryScope.current !== categoryScope
      )
        return;
      setError(getUserErrorMessage(caught, "No pudimos cargar los canales."));
    } finally {
      if (
        generation === categoryRequest.current &&
        currentCategoryScope.current === categoryScope
      )
        setIsLoading(false);
    }
  }, [server.id, categoryScope]);
  const reloadChannels = useCallback(async () => {
    await Promise.all([access.refresh(true), reloadCategories()]);
  }, [access.refresh, reloadCategories]);

  const order = useServerOrder({
    server: { ...server, ownerId },
    channels,
    categories,
    onReload: reloadChannels,
    onSaved: (snapshot) => {
      setCategories(snapshot.categories);
      void access.refresh(true);
    },
  });

  useEffect(() => {
    if (!order.editing) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (!order.saving && !order.dragging) order.cancel();
        return true;
      },
    );
    return () => subscription.remove();
  }, [order.editing, order.saving, order.dragging, order.cancel]);

  useEffect(() => {
    setCategories([]);
    void reloadCategories();
    return () => {
      categoryRequest.current++;
    };
  }, [reloadCategories]);

  // Al entrar al servidor se abre #general o, si no existe, el primer canal de
  // texto del listado (mismo criterio que la web). Una sola vez por entrada: al
  // volver desde el canal se queda en la lista.
  const openedDefault = useRef(false);
  useEffect(() => {
    if (!openDefaultChannel || openedDefault.current) return;
    if (!access.verified || access.refreshing || isLoading) return;
    openedDefault.current = true;
    if (access.error || error) return;
    const landing = defaultServerChannel(channels, categories);
    if (landing) go({ name: "channel", channel: landing, server });
  }, [
    openDefaultChannel,
    access.verified,
    access.refreshing,
    access.error,
    isLoading,
    error,
    channels,
    categories,
    go,
    server,
  ]);

  const orderRefresh = useRef<() => void>(() => {});
  useServerOrderRealtime(
    server.id,
    () => orderRefresh.current(),
    !order.editing,
  );

  // Refresh on RabbitMQ notifications and foreground, preserving the draft.
  useEffect(() => {
    if (order.editing) return;
    orderRefresh.current = () => {
      void reloadChannels();
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void reloadCategories();
    });
    return () => {
      orderRefresh.current = () => {};
      subscription.remove();
    };
  }, [reloadChannels, reloadCategories, order.editing]);

  const isOwner = canReorder(ownerId, user?.id);
  const { members } = useServerMembers(server.id);
  // Cada canal suma lo de sus hilos (un getThread por hilo con no leídos, con caché).
  const channelUnread = useChannelUnreadWithThreads(server.id, channels);
  const notificationSettings = useNotificationSettings();

  const confirmLeave = () => {
    Alert.alert(
      "Abandonar servidor",
      `¿Abandonar "${server.name}"? Perdes el acceso a sus canales.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Abandonar",
          style: "destructive",
          onPress: async () => {
            try {
              await serversApi.leave(server.id);
              go({ name: "home" });
            } catch (caught) {
              Alert.alert(
                "Error",
                getUserErrorMessage(
                  caught,
                  "No se pudo abandonar el servidor.",
                ),
              );
            }
          },
        },
      ],
    );
  };

  return (
    <View style={styles.shell}>
      <ServerRail activeServerId={server.id} />
      <View style={styles.container}>
        <View
          style={[
            styles.topbar,
            { paddingTop: insets.top + 12 },
            banner ? [styles.topbarWithBanner, { minHeight: insets.top + 132 }] : null,
          ]}
        >
          {/* Como en Discord: el banner arriba de los canales, con el nombre encima. */}
          {banner ? (
            <View style={styles.bannerLayer}>
              <Image
                accessibilityLabel={`Banner de ${server.name}`}
                onError={() => setFailedBanner(banner)}
                resizeMode="cover"
                source={{ uri: banner }}
                style={styles.bannerImage}
              />
              <View style={styles.bannerShade} />
            </View>
          ) : null}
          <Pressable
            disabled={order.editing}
            {...serverOptionsPressProps(() => setIsServerOptionsOpen(true))}
            style={styles.titleBlock}
          >
            <View style={styles.titleRow}>
              <Text
                numberOfLines={1}
                style={[styles.title, banner ? styles.titleOnBanner : null]}
              >
                {server.name}
              </Text>
              {/* Servidor silenciado: la campana junto al nombre, como el encabezado de la web. */}
              {notificationSettings.serverSetting(server.id)?.muted ? (
                <MutedIcon size={14} />
              ) : null}
            </View>
            <Text style={styles.subtitle}>
              {members.length} {members.length === 1 ? "miembro" : "miembros"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Ajustes"
            disabled={order.editing}
            onPress={() => setIsSettingsOpen(true)}
          >
            <ShieldIcon size={16} strokeWidth={1.2} />
          </Pressable>
          <Pressable
            accessibilityLabel={
              hasPendingTransfer
                ? "Menú del servidor, tiene transferencias pendientes"
                : "Menú del servidor"
            }
            disabled={order.editing}
            onPress={() => setIsSettingsOpen(true)}
          >
            <ChevronDownIcon size={14} />
            {hasPendingTransfer ? (
              <View pointerEvents="none" style={styles.transferDot} />
            ) : null}
          </Pressable>
          <View style={styles.spacer} />
          <NotificationBell
            back={{ name: "server", server }}
            disabled={order.editing}
          />
          <Pressable
            accessibilityLabel="Miembros"
            disabled={order.editing}
            onPress={() => go({ name: "members", server })}
          >
            <UsersIcon size={18} />
          </Pressable>
        </View>

        {!order.editing && (
          <View style={styles.searchRow}>
            <Pressable
              accessibilityLabel="Buscar mensajes en este servidor"
              accessibilityRole="button"
              onPress={() => go({ name: "message-search", server })}
              style={styles.searchField}
            >
              <SearchIcon color={colors.textTertiary} size={16} />
              <Text style={styles.searchText}>Buscar</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Archivos multimedia del servidor"
              accessibilityRole="button"
              onPress={() => go({ name: "server-media", server })}
              style={styles.mediaButton}
            >
              <ImageIcon color={colors.textSecondary} size={18} />
            </Pressable>
            <Pressable
              accessibilityLabel="Boostear servidor"
              accessibilityRole="button"
              onPress={() => go({ name: "server-boosts", server })}
              style={styles.mediaButton}
            >
              <SparklesIcon color={colors.textSecondary} size={18} />
            </Pressable>
          </View>
        )}
        {boosts && !order.editing && (
          <Pressable
            accessibilityLabel={`Boosts del servidor: ${boostLevelSummary(boosts)}. ${nextLevelLabel(boosts)}`}
            accessibilityRole="button"
            onPress={() => go({ name: "server-boosts", server })}
            style={styles.boostStatus}
          >
            <Text style={styles.boostStatusTitle}>{boostLevelSummary(boosts)}</Text>
            <Text style={styles.boostStatusHint}>{nextLevelLabel(boosts)}</Text>
          </Pressable>
        )}

        {order.canManage && !order.editing && (
          <Pressable
            accessibilityRole="button"
            disabled={isLoading || Boolean(error)}
            onPress={order.start}
            style={styles.editOrderLink}
          >
            <Text style={styles.editOrderText}>Editar orden de canales</Text>
          </Pressable>
        )}
        {isOwner && !order.editing && (
          <Pressable
            accessibilityRole="button"
            onPress={() => setIsCategoryOpen(true)}
            style={styles.newCategoryLink}
          >
            <Text style={styles.editOrderText}>+ Nueva categoría</Text>
          </Pressable>
        )}

      {order.editing && (
        <View style={styles.editBar}>
          <Text style={styles.editHint}>
            Arrastra desde ☰. Podes mover canales entre categorias y categorias
            completas.
          </Text>
          <View style={styles.editActions}>
            <Pressable
              accessibilityRole="button"
              disabled={order.saving || order.dragging}
              onPress={order.cancel}
              style={styles.actionButton}
            >
              <Text style={styles.actionText}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={
                !order.canManage ||
                !order.changed ||
                order.saving ||
                order.dragging
              }
              onPress={order.save}
              style={[
                styles.actionButton,
                styles.saveOrderButton,
                (!order.canManage ||
                  !order.changed ||
                  order.saving ||
                  order.dragging) && { opacity: 0.45 },
              ]}
            >
              <Text style={styles.saveOrderText}>
                {order.saving ? "Guardando..." : "Guardar orden"}
              </Text>
            </Pressable>
          </View>
          {order.error && (
            <Text accessibilityRole="alert" style={styles.editError}>
              {order.error}
            </Text>
          )}
        </View>
      )}


      {(error || access.error) && !order.editing && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{access.error ?? error}</Text>
          <Pressable onPress={reloadChannels}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      {channels.length === 0 && !error && !access.error && !order.editing && (
        <Text style={styles.empty}>
          {isLoading || access.refreshing
            ? "Cargando canales..."
            : "No hay canales visibles en este servidor."}
        </Text>
      )}
      {!order.editing && (
        <VoiceChannelsPanel channels={voiceChannels} presence={voicePresence} />
      )}
      {!order.editing && (
        <Text style={styles.sectionHint}>
          {canManageChannelPermissions
            ? "Mantené presionado un canal para editar sus permisos y sus notificaciones."
            : "Mantené presionado un canal para elegir sus notificaciones."}
        </Text>
      )}
      <DragOrderList
        items={
          order.editing
            ? order.items
            : decorateVoiceRows(order.items, voicePresence)
        }
        editable={order.editing && order.canManage}
        disabled={order.saving}
        reorder={reorderRows}
        blockEnd={orderBlockEnd}
        accessibleDestination={accessibleOrderDestination}
        onChange={order.change}
        onDragging={order.setDragging}
        onItemLongPress={
          !order.editing
            ? (item) => {
                if (item.kind === "channel") setOptionsChannel(item.channel);
              }
            : undefined
        }
        // Todos los canales tienen opciones: los de voz, "Abrir chat" (tocarlos une a la llamada).
        hasItemOptions={(item) => item.kind === "channel"}
        leading={(item) =>
          item.kind === "channel" && item.channel.type === "VOICE" ? (
            <VolumeIcon size={16} />
          ) : (
            <HashIcon size={16} strokeWidth={1.4} />
          )
        }
        headingAction={(item) =>
          order.canManage ? (
            <Pressable
              accessibilityLabel={`Crear canal en ${item.name}`}
              onPress={() =>
                setChannelType(
                  item.kind === "category" && /voz|voice/i.test(item.name)
                    ? "VOICE"
                    : "TEXT",
                )
              }
            >
              <PlusIcon size={14} strokeWidth={1.3} />
            </Pressable>
          ) : null
        }
        onItemPress={(item) => {
          if (order.editing || item.kind !== "channel") return;
          if (!channels.some((channel) => channel.id === item.channel.id))
            return;
          // Canal de voz: tocar = unirse a la llamada (SCRUM-21). El texto abre el chat.
          if (item.channel.type === "VOICE") {
            if (voice.status !== "connecting") {
              void voice.join({
                id: item.channel.id,
                name: item.channel.name,
                serverId: item.channel.serverId,
              });
            }
            return;
          }
          go({ name: "channel", channel: item.channel, server });
        }}
        isUnread={(item) =>
          item.kind === "channel" && channelUnread(item.channel.id).unread
        }
        // Solo si ESTE canal está silenciado (también uno de voz, por su chat): el
        // servidor silenciado se ve en el inicio (HomeScreen), no en cada canal.
        isMuted={(item) =>
          item.kind === "channel" &&
          Boolean(notificationSettings.channelSetting(item.channel.id)?.muted)
        }
        trailing={(item) => {
          // También los de voz, por su chat; con las menciones de sus hilos.
          if (item.kind !== "channel") return null;
          const { mentions } = channelUnread(item.channel.id);
          return mentions > 0
            ? {
                element: <MentionBadge count={mentions} />,
                label: mentionCountLabel(mentions),
              }
            : null;
        }}
        onRefresh={order.editing ? undefined : reloadChannels}
        refreshing={isLoading || access.refreshing}
        bottomInset={insets.bottom + spacing.lg}
      />

      {optionsChannel &&
        optionsChannel.serverId === server.id &&
        channels.some((item) => item.id === optionsChannel.id) && (
          <ActionSheet
            title={`Opciones de ${optionsChannel.name}`}
            visible
            onClose={() => setOptionsChannel(null)}
          >
            {/* Chat de texto del canal de voz, sin unirse a la llamada (como en Discord). */}
            {optionsChannel.type === "VOICE" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Abrir chat"
                style={[styles.secondaryButton, { minHeight: 48 }]}
                onPress={() => {
                  const channel = optionsChannel;
                  setOptionsChannel(null);
                  go({ name: "channel", channel, server });
                }}
              >
                <Text style={styles.secondaryButtonText}>Abrir chat</Text>
              </Pressable>
            )}
            {canManageChannelPermissions && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Editar permisos"
                style={[styles.secondaryButton, { minHeight: 48 }]}
                onPress={() => {
                  const channel = optionsChannel;
                  setOptionsChannel(null);
                  go({ name: "channel-permissions", channel, server });
                }}
              >
                <Text style={styles.secondaryButtonText}>Editar permisos</Text>
              </Pressable>
            )}
            {/* También en los de voz: su chat de texto avisa igual que un canal de texto. */}
            <NotificationSettingsOptions
              muteLabel="Silenciar canal"
              setting={
                notificationSettings.channelSetting(optionsChannel.id) ?? {
                  level: null,
                  muted: false,
                }
              }
              inherit={{
                label: "Usar la del servidor",
                level: notificationSettings.effectiveLevel(server.id).level,
              }}
              onChange={(setting) =>
                notificationSettings.updateChannel(
                  server.id,
                  optionsChannel.id,
                  setting,
                )
              }
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setOptionsChannel(null)}
              style={[styles.secondaryButton, { minHeight: 48 }]}
            >
              <Text style={styles.secondaryButtonText}>Cerrar</Text>
            </Pressable>
          </ActionSheet>
        )}
      {isServerOptionsOpen && (
        <ServerNotificationsSheet
          onClose={() => setIsServerOptionsOpen(false)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          server={server}
        />
      )}
      {isSettingsOpen && (
        <SettingsModal
          isOwner={isOwner}
          onClose={closeSettings}
          onDelete={() => {
            dismissSettings();
            setIsDeleting(true);
          }}
          onLeave={() => {
            dismissSettings();
            confirmLeave();
          }}
          onOpenRoles={() => {
            dismissSettings();
            go({ name: "roles", server });
          }}
          onOpenTransfers={() => {
            dismissSettings();
            go({ name: "transfers", serverId: server.id, server });
          }}
          onOpenInvite={() => {
            dismissSettings();
            setIsInviteOpen(true);
          }}
          onServerSaved={updateServer}
          pendingTransferCount={pendingTransferCount}
          server={server}
        />
      )}

      {isDeleting && (
        <DeleteServerModal
          onClose={() => setIsDeleting(false)}
          onDeleted={() => go({ name: "home" })}
          server={server}
        />
      )}

      {isInviteOpen && (
        <InviteModal onClose={() => setIsInviteOpen(false)} server={server} />
      )}

      {channelType && (
        <CreateChannelModal
          categories={categories}
          onClose={() => setChannelType(null)}
          onCreated={reloadChannels}
          server={server}
          type={channelType}
        />
      )}

      {isCategoryOpen && (
        <CreateCategoryModal
          onClose={() => setIsCategoryOpen(false)}
          onCreated={reloadChannels}
          server={server}
        />
      )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  editBar: {
    padding: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.accent,
  },
  editActions: { flexDirection: "row", gap: spacing.sm },
  editHint: { color: colors.textMuted, fontSize: 12 },
  editError: { color: "#f08d91", fontSize: 13 },
  saveOrderButton: { backgroundColor: colors.accent },
  saveOrderText: { color: colors.text, fontWeight: "700", fontSize: 13 },
  shell: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.panel,
  },
  container: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  topbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.panelSunken,
  },
  titleBlock: {
    flexShrink: 1,
    marginRight: 2,
  },
  // Con banner la cabecera crece y los controles quedan abajo, sobre la imagen.
  topbarWithBanner: {
    alignItems: "flex-end",
    overflow: "hidden",
  },
  bannerLayer: {
    ...StyleSheet.absoluteFill,
  },
  bannerImage: {
    width: "100%",
    height: "100%",
  },
  // Oscurece la imagen para que el nombre y los íconos se lean con cualquier banner.
  bannerShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(13, 13, 16, 0.45)",
  },
  titleOnBanner: {
    color: colors.textStrong,
    textShadowColor: "rgba(0, 0, 0, 0.75)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "600",
  },
  subtitle: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 12,
  },
  spacer: {
    flex: 1,
  },
  searchRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  searchField: {
    flex: 1,
    height: 35,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.panelElevated,
  },
  searchText: {
    color: colors.textTertiary,
    fontSize: 13,
  },
  boostStatus: {
    marginHorizontal: 12,
    marginTop: 8,
    gap: 2,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.panelElevated,
  },
  boostStatusTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  boostStatusHint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  mediaButton: {
    width: 35,
    height: 35,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: colors.panelElevated,
  },
  editOrderLink: {
    alignSelf: "flex-start",
    marginHorizontal: 12,
    marginTop: 10,
    paddingVertical: 4,
  },
  editOrderText: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: "500",
  },
  newCategoryLink: {
    alignSelf: "flex-start",
    marginHorizontal: 12,
    paddingVertical: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panelSunken,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  backButton: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 26,
    marginTop: -2,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
  },
  headerSubtitle: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 14,
  },
  headerAction: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 1,
    backgroundColor: colors.panelElevated,
  },
  headerActionText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "500",
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  actionButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
  },
  actionText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "500",
  },
  errorBox: {
    margin: spacing.lg,
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  list: {
    padding: spacing.lg,
    gap: spacing.xs,
  },
  category: {
    color: colors.textTertiary,
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  channelSymbol: {
    color: colors.textMuted,
    fontSize: 16,
    width: 20,
    textAlign: "center",
  },
  channelName: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginTop: spacing.xl,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  // Ajustes tiene muchas secciones: card más chica y con scroll propio.
  settingsCard: {
    maxWidth: 330,
    maxHeight: "70%",
    padding: spacing.lg,
  },
  settingsScroll: {
    flexShrink: 1,
  },
  settingsScrollContent: {
    paddingBottom: spacing.xs,
  },
  firstSectionTitle: {
    marginTop: 0,
  },
  modalTitle: {
    color: colors.textStrong,
    fontSize: 18,
    fontWeight: "800",
  },
  modalHint: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "800",
    marginTop: spacing.lg,
  },
  sectionHint: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  dangerZoneTitle: {
    color: "#f08d91",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  switchLabel: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  settingsError: {
    color: "#f08d91",
    fontSize: 12,
    marginTop: spacing.xs,
  },
  inlineStrong: {
    color: colors.text,
    fontWeight: "800",
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
    marginTop: spacing.md,
    marginBottom: spacing.xs,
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
  error: {
    color: "#f08d91",
    fontSize: 13,
    marginTop: spacing.sm,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    marginTop: spacing.lg,
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "800",
  },
  secondaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    marginTop: spacing.lg,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: "700",
  },
  transfersButton: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  transfersPendingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.mention,
  },
  // Arriba a la derecha de la flechita, con anillo del color de la cabecera (como la campana).
  transferDot: {
    position: "absolute",
    top: -4,
    right: -5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 2,
    borderColor: colors.panelSunken,
    backgroundColor: colors.mention,
  },
  dangerButton: {
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#58383d",
    backgroundColor: "#24191d",
    marginTop: spacing.md,
  },
  dangerButtonText: {
    color: "#f08d91",
    fontWeight: "700",
  },
  deleteButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#b52d3c",
    paddingHorizontal: spacing.md,
  },
  deleteButtonText: {
    color: "#fff",
    fontWeight: "800",
  },
  codeBox: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: spacing.lg,
    backgroundColor: colors.input,
    alignItems: "center",
  },
  codeText: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  chipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  chipTextSelected: {
    color: "#fff",
  },
});
