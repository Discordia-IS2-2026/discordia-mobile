import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import {
  ApiError,
  auditActionLabel,
  serversApi,
  useAuth,
  useServerPermissions,
  refreshServerPermissions,
  useServerAuditLog,
  useUserProfiles,
} from "@discordia/core";
import type {
  AuditLogFilters,
  AuditLogParticipants,
  ServerSummary,
} from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../components/Avatar";
import { AuditLogFilter } from "../components/AuditLogFilter";
import { LoadingStatus } from "../components/LoadingStatus";
import {
  ArrowLeftIcon,
  BanIcon,
  CheckIcon,
  MicIcon,
  MicOffIcon,
  ShieldIcon,
  UserMinusIcon,
  UsersIcon,
} from "../components/icons";
import type { IconProps } from "../components/icons";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";

const dates = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
});
const actionIcons: Record<string, ComponentType<IconProps>> = {
  SERVER_BANNED: BanIcon,
  SERVER_UNBANNED: CheckIcon,
  SERVER_KICKED: UserMinusIcon,
  TIMEOUT_APPLIED: MicOffIcon,
  TIMEOUT_REMOVED: MicIcon,
};

export function AuditLogScreen({
  server,
  onBack,
}: {
  server: ServerSummary;
  onBack?: () => void;
}) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const isOwner = user?.id.toLowerCase() === server.ownerId.toLowerCase();
  const authority = useServerPermissions(
    user && !isOwner ? server.id : undefined,
  );
  const canModerate = Boolean(
    user &&
    (isOwner ||
      (authority.permissions?.serverId === server.id &&
        authority.permissions.canManage)),
  );
  const checking = Boolean(
    user && !isOwner && !authority.error && !authority.permissions,
  );
  const [selection, setSelection] = useState<{
    serverId: string;
    filters: AuditLogFilters;
  }>({ serverId: server.id, filters: {} });
  const filters = selection.serverId === server.id ? selection.filters : {};
  const setFilters = (patch: AuditLogFilters) =>
    setSelection({ serverId: server.id, filters: { ...filters, ...patch } });
  const [participants, setParticipants] = useState<{
    serverId: string;
    data: AuditLogParticipants;
  } | null>(null);
  const [participantsError, setParticipantsError] = useState<string | null>(
    null,
  );
  const [participantsDenied, setParticipantsDenied] = useState<string | null>(
    null,
  );
  const [participantsAttempt, setParticipantsAttempt] = useState(0);
  const options =
    participants?.serverId === server.id ? participants.data : null;
  const log = useServerAuditLog(
    server.id,
    filters,
    canModerate && participantsDenied !== server.id,
  );
  const accessDenied = log.accessDenied || participantsDenied === server.id;

  useEffect(() => {
    if (!canModerate || log.accessDenied) return;
    const controller = new AbortController();
    setParticipantsError(null);
    setParticipantsDenied(null);
    void serversApi.getAuditLogParticipants(server.id, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted)
          setParticipants({ serverId: server.id, data });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          setParticipantsDenied(server.id);
          setParticipants(null);
        }
        setParticipantsError(
          "No se pudieron cargar los responsables y usuarios afectados.",
        );
      },
    );
    return () => controller.abort();
  }, [server.id, canModerate, log.accessDenied, participantsAttempt]);

  const profiles = useUserProfiles(
    canModerate && !accessDenied
      ? [
          ...log.entries.flatMap((entry) => [
            entry.userId,
            ...(entry.actorId ? [entry.actorId] : []),
          ]),
          ...(options?.actorIds.filter((id): id is string => id !== null) ??
            []),
          ...(options?.userIds ?? []),
        ]
      : [],
  );
  const nameOf = (id: string | null) =>
    id ? (profiles[id]?.name ?? `Usuario ${id}`) : "No registrado";
  const userOptions = (ids: (string | null)[]) =>
    [...ids]
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), "es"))
      .map((id) => ({
        value: id ?? "none",
        label: nameOf(id),
        userId: id ?? undefined,
        avatarUrl: id ? profiles[id]?.avatar_url : null,
      }));
  const userCell = (id: string | null) => (
    <View style={styles.person}>
      {id && (
        <Avatar
          key={id}
          name={nameOf(id)}
          uri={profiles[id]?.avatar_url}
          size={36}
          color={colors.avatar}
        />
      )}
      <Text style={styles.personName}>{nameOf(id)}</Text>
    </View>
  );
  const header = (
    <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          onBack ? "Volver a administrar servidor" : "Volver al servidor"
        }
        onPress={onBack ?? (() => go({ name: "server", server }))}
        style={styles.backButton}
      >
        <ArrowLeftIcon color={colors.text} />
      </Pressable>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          Registro de auditoría
        </Text>
        <Text style={styles.secondary}>{server.name}</Text>
      </View>
    </View>
  );

  if (!canModerate || accessDenied)
    return (
      <View style={styles.shell}>
        {header}
        <View style={styles.intro}>
          {checking ? (
            <LoadingStatus label="Comprobando permisos..." />
          ) : (
            <Text accessibilityRole="alert" style={styles.error}>
              {authority.error ??
                "No tenés permiso para consultar el registro de auditoría."}
            </Text>
          )}
          {authority.error && (
            <Pressable
              accessibilityRole="button"
              onPress={() => void refreshServerPermissions(server.id)}
            >
              <Text style={styles.link}>Reintentar permisos</Text>
            </Pressable>
          )}
        </View>
      </View>
    );

  return (
    <View style={styles.shell}>
      {header}
      <View style={styles.intro}>
        <Text style={styles.secondary}>
          Baneos, expulsiones y aislamientos, incluidos sus levantamientos.
        </Text>
        <View style={styles.filters}>
          <View style={styles.filterRow}>
            <View style={styles.filter}>
              <AuditLogFilter
                label="Acción"
                value={filters.action ?? ""}
                onChange={(action) => setFilters({ action })}
                options={[
                  {
                    value: "",
                    label: "Todas las acciones",
                    shortLabel: "Todas",
                    icon: ShieldIcon,
                  },
                  ...Object.entries(actionIcons).map(([value, icon]) => ({
                    value,
                    label: auditActionLabel(value),
                    icon,
                  })),
                ]}
              />
            </View>
            <View style={styles.filter}>
              <AuditLogFilter
                label="Responsable"
                value={filters.actorId ?? ""}
                disabled={!options}
                onChange={(actorId) => setFilters({ actorId })}
                options={[
                  {
                    value: "",
                    label: "Todos los responsables",
                    shortLabel: "Todos",
                    icon: UsersIcon,
                  },
                  ...userOptions(options?.actorIds ?? []),
                ]}
              />
            </View>
          </View>
          <View style={styles.filterRow}>
            <View style={styles.filter}>
              <AuditLogFilter
                label="Afectado"
                value={filters.userId ?? ""}
                disabled={!options}
                onChange={(userId) => setFilters({ userId })}
                options={[
                  {
                    value: "",
                    label: "Todos los afectados",
                    shortLabel: "Todos",
                    icon: UsersIcon,
                  },
                  ...userOptions(options?.userIds ?? []),
                ]}
              />
            </View>
            <View style={styles.filter}>
              <AuditLogFilter
                label="Fecha y hora"
                value={filters.order ?? "desc"}
                onChange={(order) =>
                  setFilters({ order: order as "asc" | "desc" })
                }
                options={[
                  {
                    value: "desc",
                    label: "Más recientes",
                    shortLabel: "Recientes",
                  },
                  {
                    value: "asc",
                    label: "Más antiguos",
                    shortLabel: "Antiguos",
                  },
                ]}
              />
            </View>
          </View>
        </View>
        <Text style={styles.count}>
          {log.entries.length} ACCIONES REGISTRADAS
        </Text>
        {participantsError && (
          <View>
            <Text accessibilityRole="alert" style={styles.error}>
              {participantsError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setParticipantsAttempt((current) => current + 1)}
            >
              <Text style={styles.link}>Reintentar participantes</Text>
            </Pressable>
          </View>
        )}
      </View>
      <FlatList
        style={styles.list}
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
        }}
        data={log.entries}
        keyExtractor={(entry) => entry.id}
        ListEmptyComponent={
          log.isLoading ? (
            <LoadingStatus label="Cargando registro de auditoría..." />
          ) : !log.error ? (
            <Text style={styles.secondary}>
              {filters.action || filters.actorId || filters.userId
                ? "No hay acciones que coincidan con los filtros."
                : "No hay acciones de moderación registradas."}
            </Text>
          ) : null
        }
        ListFooterComponent={
          <View style={styles.status}>
            {log.error && (
              <View>
                <Text accessibilityRole="alert" style={styles.error}>
                  {log.error}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void log.reload()}
                >
                  <Text style={styles.link}>Reintentar</Text>
                </Pressable>
              </View>
            )}
            {log.hasMore && (
              <Pressable
                accessibilityRole="button"
                disabled={log.isLoadingMore}
                onPress={() => void log.loadMore()}
              >
                <Text style={styles.link}>
                  {log.isLoadingMore ? "Cargando..." : "Cargar más"}
                </Text>
              </Pressable>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const Icon = actionIcons[item.action] ?? ShieldIcon;
          return (
            <View style={styles.card}>
              <View style={styles.cardHeading}>
                <View style={styles.actionIcon}>
                  <Icon size={20} />
                </View>
                <View style={styles.headline}>
                  <Text style={styles.actionText}>
                    {auditActionLabel(item.action)}
                  </Text>
                  <View
                    accessibilityLabel={`Fecha y hora: ${dates.format(new Date(item.occurredAt))}`}
                  >
                    <Text style={styles.date}>
                      {dates.format(new Date(item.occurredAt))}
                    </Text>
                  </View>
                </View>
              </View>
              <View style={styles.people}>
                <View
                  accessibilityLabel={`Responsable: ${nameOf(item.actorId)}`}
                  style={styles.personField}
                >
                  <Text style={styles.fieldLabel}>RESPONSABLE</Text>
                  {userCell(item.actorId)}
                </View>
                <View
                  accessibilityLabel={`Usuario afectado: ${nameOf(item.userId)}`}
                  style={styles.personField}
                >
                  <Text style={styles.fieldLabel}>AFECTADO</Text>
                  {userCell(item.userId)}
                </View>
              </View>
              <View style={styles.reasonBlock}>
                <Text style={styles.fieldLabel}>MOTIVO</Text>
                <Text style={styles.reason}>
                  {item.reason || "Sin motivo registrado"}
                </Text>
              </View>
              {item.until && (
                <Text style={styles.expiry}>
                  Hasta {dates.format(new Date(item.until))}
                </Text>
              )}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: colors.panel,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
    justifyContent: "center",
    alignItems: "center",
  },
  heading: { flex: 1, gap: spacing.xs },
  title: { color: colors.text, fontSize: 16, fontWeight: "800" },
  intro: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    padding: spacing.lg,
    gap: spacing.sm,
  },
  secondary: { color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
  filters: { gap: spacing.sm },
  filterRow: { flexDirection: "row", gap: spacing.sm },
  filter: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  count: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: spacing.xs,
    letterSpacing: 0.4,
  },
  link: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: "600",
    paddingVertical: spacing.sm,
  },
  error: { color: colors.danger, fontSize: 13 },
  list: { flex: 1 },
  card: {
    width: "100%",
    maxWidth: 648,
    alignSelf: "center",
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    gap: spacing.md,
  },
  cardHeading: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  headline: { flex: 1, gap: spacing.xs },
  actionText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
  },
  date: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  people: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  personField: {
    flexBasis: "46%",
    flexGrow: 1,
    minWidth: 136,
    gap: spacing.sm,
  },
  person: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  personName: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 19,
  },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  reasonBlock: { gap: spacing.xs },
  reason: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  expiry: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  status: { paddingVertical: spacing.sm },
});
