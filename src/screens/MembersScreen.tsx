import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  formatCustomStatus,
  getUserErrorMessage,
  memberTimeoutActions,
  memberTimeoutLabel,
  timeoutUntilPhrase,
  ownershipTransfersApi,
  refreshServerPermissions,
  serversApi,
  useAuth,
  useMembershipEvents,
  useServerPermissions,
  useServerRoles,
  useUserPresence,
  useUserProfiles,
} from "@discordia/core";
import type { ServerMember, ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../components/Avatar";
import { toAvatarStatus } from "../presence/avatarStatus";
import { ServerRail } from "../components/ServerRail";
import { ChevronDownIcon, MicOffIcon } from "../components/icons";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { LoadingStatus } from "../components/LoadingStatus";
import { ActionSheet } from "../components/ActionSheet";
import { BanMemberSheet } from "../components/BanMemberSheet";
import { KickMemberSheet } from "../components/KickMemberSheet";
import {
  LiftMemberTimeoutSheet,
  TimeoutMemberSheet,
} from "../components/TimeoutMemberSheet";
import { PremiumBadge } from "../premium/PremiumBadge";
import { usePublicPremiumBadges } from "../premium/usePublicPremiumBadges";
import { ReportSheet } from "../components/ReportSheet";
import { DirectBlockControl } from "../components/DirectBlockControl";
import { FriendActions } from "../friends/FriendActions";
import { MemberRolesPanel } from "../components/roles/MemberRolesPanel";

interface MembersScreenProps {
  server: ServerSummary;
}

/** Colores de las secciones por rol, en orden de jerarquía (frame 02 — Miembros). */
const SECTION_COLORS = [
  "#ec4899",
  "#a855f7",
  "#22c55e",
  "#38bdf8",
  "#f59e0b",
  "#f472b6",
];

type MemberItem =
  | {
      kind: "section";
      key: string;
      label: string;
      color: string;
      count: number;
    }
  | { kind: "member"; key: string; member: ServerMember };

export function MembersScreen({ server }: MembersScreenProps) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [members, setMembers] = useState<ServerMember[]>([]);
  const premiumBadges = usePublicPremiumBadges(
    members.map((member) => member.userId),
  );
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selection, setSelection] = useState<{
    memberId: string;
    serverId: string;
    actorId: string;
  } | null>(null);
  const [banning, setBanning] = useState<ServerMember | null>(null);
  const [kicking, setKicking] = useState<ServerMember | null>(null);
  const [timingOut, setTimingOut] = useState<ServerMember | null>(null);
  const [liftingTimeout, setLiftingTimeout] = useState<ServerMember | null>(
    null,
  );
  const [reporting, setReporting] = useState<ServerMember | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const { roles, isLoading: rolesLoading } = useServerRoles(server.id);
  const [roleMap, setRoleMap] = useState<Record<string, string> | null>(null);
  const [roleSource, setRoleSource] = useState<"roles" | "members">("roles");
  const classifiedRef = useRef<Set<string>>(new Set());
  const rolesKey = roles.map((role) => role.id).join(",");

  const load = useCallback(
    async (cursor?: string) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      if (!cursor) setIsLoading(true);
      else setIsLoadingMore(true);
      setError(null);
      try {
        const page = await serversApi.listMembers(
          server.id,
          cursor,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setMembers((current) => {
          const known = new Set(current.map((member) => member.membershipId));
          return cursor
            ? [
                ...current,
                ...page.data.filter((m) => !known.has(m.membershipId)),
              ]
            : page.data;
        });
        setNextCursor(page.nextCursor);
      } catch (caught) {
        if (!controller.signal.aborted)
          setError(
            getUserErrorMessage(caught, "No se pudieron cargar los miembros."),
          );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [server.id],
  );

  useEffect(() => {
    setMembers([]);
    setSelection(null);
    setBanning(null);
    setKicking(null);
    setTimingOut(null);
    setLiftingTimeout(null);
    void load();
    return () => controllerRef.current?.abort();
  }, [load, reloadKey]);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void refreshServerPermissions(server.id);
        void load();
      }
    });
    return () => listener.remove();
  }, [server.id, load]);

  // Agrupa por el rol de mayor jerarquía. Primero por rol (una request por
  // rol); si el usuario no puede listar miembros por rol, cada miembro expone
  // los suyos con `getMemberRoles`, que sí está disponible para cualquier
  // miembro real.
  useEffect(() => {
    setRoleMap(null);
    setRoleSource("roles");
    classifiedRef.current = new Set();
    if (rolesLoading) return;
    const controller = new AbortController();
    const loadRoleMap = async () => {
      if (!roles.length) {
        setRoleMap({});
        return;
      }
      let failed = 0;
      const entries = await Promise.all(
        roles.map(async (role) => {
          const ids: string[] = [];
          let cursor: string | undefined;
          try {
            for (let page = 0; page < 5; page += 1) {
              const result = await serversApi.listRoleMembers(
                server.id,
                role.id,
                cursor,
                controller.signal,
                100,
              );
              ids.push(...result.data.map((member) => member.membershipId));
              if (!result.nextCursor) break;
              cursor = result.nextCursor;
            }
          } catch {
            failed += 1;
          }
          return { roleId: role.id, ids };
        }),
      );
      if (controller.signal.aborted) return;
      if (failed === roles.length) {
        setRoleSource("members");
        return;
      }
      const next: Record<string, string> = {};
      // `roles` viene de mayor a menor jerarquía: el primero que aparece gana.
      for (const entry of entries) {
        for (const id of entry.ids) if (!next[id]) next[id] = entry.roleId;
      }
      setRoleMap(next);
    };
    void loadRoleMap();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id, rolesKey, rolesLoading]);

  // Fallback sin permisos de gestión: una request por miembro cargado.
  useEffect(() => {
    if (roleSource !== "members") return;
    const pending = members.filter(
      (member) => !classifiedRef.current.has(member.membershipId),
    );
    if (!pending.length) return;
    const controller = new AbortController();
    const classify = async () => {
      const results = await Promise.all(
        pending.map(async (member) => {
          classifiedRef.current.add(member.membershipId);
          try {
            const context = await serversApi.getMemberRoles(
              server.id,
              member.membershipId,
              controller.signal,
            );
            const assigned = context.roles
              .filter((role) => role.assigned)
              .sort((a, b) => b.position - a.position)[0];
            return [member.membershipId, assigned?.roleId ?? null] as const;
          } catch {
            return [member.membershipId, null] as const;
          }
        }),
      );
      if (controller.signal.aborted) return;
      setRoleMap((current) => {
        const next = { ...(current ?? {}) };
        for (const [membershipId, roleId] of results) {
          if (roleId) next[membershipId] = roleId;
        }
        return next;
      });
    };
    void classify();
    return () => controller.abort();
  }, [roleSource, members, server.id]);

  // Alguien entró o salió (o lo vetaron) desde otro dispositivo: se vuelve a pedir
  // la primera página sin vaciar la lista. Si el que se fue es el usuario actual,
  // lo resuelve MembershipRevocationWatcher (vuelve al inicio).
  useMembershipEvents({
    onMemberAdded: (event) => {
      if (event.serverId === server.id) void load();
    },
    onMemberRemoved: (event) => {
      if (event.serverId !== server.id) return;
      if (event.userId.toLowerCase() === user?.id.toLowerCase()) return;
      void load();
    },
    // Aislaron, levantaron o venció el aislamiento de alguien: la marca sale de
    // GET /members (el evento es solo un aviso). El estado propio y los permisos de
    // canales ya los recarga UnreadProvider.
    onMemberTimeoutChanged: (event) => {
      if (event.serverId === server.id) void load();
    },
  });

  const memberIds = members.map((member) => member.userId);
  const profiles = useUserProfiles(memberIds);
  const { presence } = useUserPresence(memberIds);

  const items = useMemo<MemberItem[]>(() => {
    const known = new Set(roles.map((role) => role.id));
    const groups = new Map<string | null, ServerMember[]>();
    for (const member of members) {
      const assigned = roleMap?.[member.membershipId];
      const key = assigned && known.has(assigned) ? assigned : null;
      const group = groups.get(key);
      if (group) group.push(member);
      else groups.set(key, [member]);
    }
    const ordered = (list: ServerMember[]) =>
      [...list].sort((a, b) => {
        const aOwner = a.userId.toLowerCase() === server.ownerId.toLowerCase();
        const bOwner = b.userId.toLowerCase() === server.ownerId.toLowerCase();
        if (aOwner !== bOwner) return aOwner ? -1 : 1;
        return (
          a.joinedAt.localeCompare(b.joinedAt) ||
          a.userId.localeCompare(b.userId)
        );
      });

    const result: MemberItem[] = [];
    let colorIndex = 0;
    for (const role of roles) {
      const group = groups.get(role.id);
      if (!group?.length) continue;
      result.push({
        kind: "section",
        key: `section:${role.id}`,
        label: role.name,
        color: SECTION_COLORS[colorIndex % SECTION_COLORS.length],
        count: group.length,
      });
      colorIndex += 1;
      for (const member of ordered(group)) {
        result.push({ kind: "member", key: member.membershipId, member });
      }
    }
    const rest = groups.get(null);
    if (rest?.length) {
      // Mientras se resuelven los roles no se rotula "MIEMBROS" para no
      // mostrar una sección que después desaparece.
      const grouping = roles.length > 0 && roleMap === null;
      if (!grouping) {
        result.push({
          kind: "section",
          key: "section:none",
          label: "MIEMBROS",
          color: colors.textTertiary,
          count: rest.length,
        });
      }
      for (const member of ordered(rest)) {
        result.push({ kind: "member", key: member.membershipId, member });
      }
    }
    return result;
  }, [members, roleMap, roles, server.ownerId]);

  const askTransfer = (member: ServerMember) => {
    const memberName =
      profiles[member.userId]?.name ?? member.userId.slice(0, 8);
    Alert.alert(
      "Transferir propiedad",
      `¿Transferir la propiedad de "${server.name}" a ${memberName}?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Transferir",
          style: "destructive",
          onPress: async () => {
            try {
              await ownershipTransfersApi.create(server.id, member.userId);
              Alert.alert(
                "Solicitud enviada",
                `Se envió una solicitud de transferencia a ${memberName}. Pueden aceptarla o rechazarla.`,
              );
            } catch (caught) {
              Alert.alert(
                "Error",
                getUserErrorMessage(caught, "No se pudo enviar la solicitud."),
              );
            }
          },
        },
      ],
    );
  };

  const isOwner = user?.id.toLowerCase() === server.ownerId.toLowerCase();
  // Moderan (vetar, ver y levantar vetos) el owner y quien tenga un rol con
  // ADMINISTRATOR, que es lo que indica canManage. La jerarquía entre roles la
  // valida discordia-servers al vetar (403 si el objetivo tiene un rol igual o superior).
  const { permissions } = useServerPermissions(server.id);
  const canModerate =
    isOwner ||
    (permissions?.serverId === server.id && permissions.canManage === true);

  const openMemberActions = (member: ServerMember) => {
    if (!user) return;
    setSelection({
      memberId: member.membershipId,
      serverId: server.id,
      actorId: user.id.toLowerCase(),
    });
  };
  const selected =
    selection?.serverId === server.id &&
    selection.actorId === user?.id.toLowerCase()
      ? members.find((member) => member.membershipId === selection.memberId)
      : undefined;
  const selectedIsCurrentUser = Boolean(
    selected && user && selected.userId.toLowerCase() === user.id.toLowerCase(),
  );
  const selectedName = selected
    ? (profiles[selected.userId]?.name ?? selected.userId.slice(0, 8))
    : "";
  // Rol más alto de cada uno (el de la sección): mismas reglas de aislamiento que web.
  const topRoleOf = (member: ServerMember | undefined) => {
    const roleId = member ? roleMap?.[member.membershipId] : undefined;
    return roleId ? (roles.find((role) => role.id === roleId) ?? null) : null;
  };
  const actorMember = members.find(
    (member) => member.userId.toLowerCase() === user?.id.toLowerCase(),
  );
  const timeoutActionsFor = (member: ServerMember) =>
    memberTimeoutActions({
      actorId: user?.id,
      targetUserId: member.userId,
      ownerId: server.ownerId,
      canModerate,
      actorRole: topRoleOf(actorMember),
      targetRole: topRoleOf(member),
      timedOutUntil: member.timedOutUntil,
    });
  const selectedTimeout = selected ? timeoutActionsFor(selected) : null;

  return (
    <View style={styles.shell}>
      <ServerRail activeServerId={server.id} />
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
          <Pressable
            accessibilityLabel="Volver al servidor"
            onPress={() => go({ name: "server", server, key: Date.now() })}
            style={styles.headerText}
          >
            <Text numberOfLines={1} style={styles.headerTitle}>
              Miembros de {server.name}
            </Text>
            <Text numberOfLines={1} style={styles.headerSubtitle}>
              {members.length} conectados
            </Text>
          </Pressable>
          {canModerate && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ver reportes del servidor"
              onPress={() => go({ name: "reports", server })}
              style={styles.headerAction}
            >
              <Text style={styles.headerActionText}>Reportes</Text>
            </Pressable>
          )}
          {canModerate && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ver miembros vetados"
              onPress={() => go({ name: "bans", server })}
              style={styles.headerAction}
            >
              <Text style={styles.headerActionText}>Vetados</Text>
            </Pressable>
          )}
          {canModerate && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ver palabras prohibidas del servidor"
              onPress={() => go({ name: "word-filter", server })}
              style={styles.headerAction}
            >
              <Text style={styles.headerActionText}>Filtro</Text>
            </Pressable>
          )}
          <ChevronDownIcon size={16} />
        </View>

        {canModerate && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ver registro de auditoría del servidor"
            onPress={() => go({ name: "audit-log", server })}
            style={[
              styles.headerAction,
              { alignSelf: "flex-start", margin: 12 },
            ]}
          >
            <Text style={styles.headerActionText}>Registro de auditoría</Text>
          </Pressable>
        )}
        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => setReloadKey((current) => current + 1)}>
              <Text style={styles.retry}>Reintentar</Text>
            </Pressable>
          </View>
        )}
        {premiumBadges.error && (
          <Pressable accessibilityRole="button" onPress={premiumBadges.retry}>
            <Text style={styles.errorText}>
              No pudimos verificar las insignias Premium. Reintentar
            </Text>
          </Pressable>
        )}

        <FlatList
          contentContainerStyle={[
            styles.list,
            { paddingBottom: insets.bottom + spacing.lg },
          ]}
          data={items}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={
            isLoading ? (
              <LoadingStatus label="Cargando miembros..." />
            ) : (
              <Text style={styles.empty}>
                Este servidor no tiene miembros para mostrar.
              </Text>
            )
          }
          ListFooterComponent={
            nextCursor ? (
              <Pressable
                disabled={isLoadingMore}
                onPress={() => void load(nextCursor)}
                style={styles.loadMore}
              >
                {isLoadingMore ? (
                  <ActivityIndicator color={colors.accent} size="small" />
                ) : (
                  <Text style={styles.loadMoreText}>Cargar más</Text>
                )}
              </Pressable>
            ) : null
          }
          renderItem={({ item }) => {
            if (item.kind === "section") {
              return (
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionLabel, { color: item.color }]}>
                    {item.label}
                  </Text>
                  <Text style={styles.sectionCount}>— {item.count}</Text>
                </View>
              );
            }
            const member = item.member;
            const memberIsOwner =
              member.userId.toLowerCase() === server.ownerId.toLowerCase();
            const isCurrentUser =
              member.userId.toLowerCase() === user?.id.toLowerCase();
            const actionable = Boolean(user);
            const profile = profiles[member.userId];
            const displayName = isCurrentUser
              ? "Vos"
              : (profile?.name ?? member.userId.slice(0, 8));
            const customStatus = formatCustomStatus(profile);
            const timeoutLabel =
              member.timedOutUntil && timeoutActionsFor(member).isTimedOut
                ? memberTimeoutLabel(member.timedOutUntil)
                : null;

            return (
              <Pressable
                accessibilityRole={actionable ? "button" : undefined}
                accessibilityLabel={`Acciones para ${profile?.name ?? displayName}`}
                accessibilityHint={
                  actionable
                    ? isCurrentUser
                      ? "Tocá o mantené presionado para consultar o gestionar tus roles"
                      : "Tocá o mantené presionado para ver acciones y roles del miembro"
                    : undefined
                }
                disabled={!actionable}
                onPress={() => openMemberActions(member)}
                onLongPress={() => openMemberActions(member)}
                style={({ pressed }) => [
                  styles.memberRow,
                  actionable && styles.memberRowActionable,
                  pressed && styles.pressed,
                ]}
              >
                <Avatar
                  name={profile?.name ?? member.userId}
                  uri={profile?.avatar_url}
                  size={36}
                  status={toAvatarStatus(presence[member.userId])}
                />
                <View style={styles.memberInfo}>
                  <View style={styles.memberNameRow}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.memberName,
                        isCurrentUser && styles.memberNameMe,
                      ]}
                    >
                      {isCurrentUser && profile ? profile.name : displayName}
                    </Text>
                    <PremiumBadge
                      premium={
                        premiumBadges.badges.get(
                          member.userId.toLowerCase(),
                        ) === true
                      }
                    />
                    {memberIsOwner ? (
                      <Text style={styles.ownerBadge}>Propietario</Text>
                    ) : null}
                    {timeoutLabel ? (
                      <View
                        accessibilityLabel={timeoutLabel}
                        testID="member-timeout-badge"
                      >
                        <MicOffIcon color="#f5c46b" size={14} />
                      </View>
                    ) : null}
                  </View>
                  {timeoutLabel ? (
                    <Text numberOfLines={1} style={styles.memberTimeout}>
                      {timeoutLabel}
                    </Text>
                  ) : customStatus ? (
                    <Text numberOfLines={1} style={styles.memberStatus}>
                      {customStatus}
                    </Text>
                  ) : (
                    <Text numberOfLines={1} style={styles.memberMeta}>
                      {isCurrentUser ? "Vos" : "Miembro"}
                    </Text>
                  )}
                </View>
              </Pressable>
            );
          }}
        />
        {selected && user && (
          <ActionSheet
            title={`Acciones para ${selectedName}`}
            visible
            onClose={() => setSelection(null)}
          >
            {!selectedIsCurrentUser && (
              <>
                <Pressable
                  accessibilityRole="button"
                  style={styles.menuAction}
                  onPress={() => {
                    setSelection(null);
                    go({
                      name: "public-profile",
                      userId: selected.userId.toLowerCase(),
                      back: { name: "members", server },
                    });
                  }}
                >
                  <Text style={styles.menuText}>Ver perfil</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={styles.menuAction}
                  onPress={() => {
                    setSelection(null);
                    go({
                      name: "direct-message",
                      recipientId: selected.userId.toLowerCase(),
                    });
                  }}
                >
                  <Text style={styles.menuText}>Mandar MD</Text>
                </Pressable>
                <FriendActions
                  itemStyle={styles.menuAction}
                  itemTextStyle={styles.menuText}
                  onSelect={() => setSelection(null)}
                  userId={selected.userId}
                  userName={selectedName}
                  variant="menu"
                />
                {isOwner && (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.menuAction}
                    onPress={() => {
                      setSelection(null);
                      askTransfer(selected);
                    }}
                  >
                    <Text style={styles.menuText}>Transferir propiedad</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  style={styles.menuAction}
                  onPress={() => {
                    setSelection(null);
                    setReporting(selected);
                  }}
                >
                  <Text style={styles.menuText}>Reportar</Text>
                </Pressable>
                {/* Estas acciones nunca son sobre uno mismo; al owner no lo veta nadie. */}
                {selectedTimeout?.canTimeout && (
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.menuAction, styles.menuActionDanger]}
                    onPress={() => {
                      setSelection(null);
                      setTimingOut(selected);
                    }}
                  >
                    <Text style={[styles.menuText, styles.menuTextDanger]}>
                      {selectedTimeout.menuLabel}
                    </Text>
                  </Pressable>
                )}
                {selectedTimeout?.canLiftTimeout && (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.menuAction}
                    onPress={() => {
                      setSelection(null);
                      setLiftingTimeout(selected);
                    }}
                  >
                    <Text style={styles.menuText}>Quitar aislamiento</Text>
                  </Pressable>
                )}
                {canModerate &&
                  selected.userId.toLowerCase() !==
                    server.ownerId.toLowerCase() && (
                    <Pressable
                      accessibilityRole="button"
                      style={[styles.menuAction, styles.menuActionDanger]}
                      onPress={() => {
                        setSelection(null);
                        setKicking(selected);
                      }}
                    >
                      <Text style={[styles.menuText, styles.menuTextDanger]}>
                        Expulsar del servidor
                      </Text>
                    </Pressable>
                  )}
                {canModerate &&
                  selected.userId.toLowerCase() !==
                    server.ownerId.toLowerCase() && (
                    <Pressable
                      accessibilityRole="button"
                      style={[styles.menuAction, styles.menuActionDanger]}
                      onPress={() => {
                        setSelection(null);
                        setBanning(selected);
                      }}
                    >
                      <Text style={[styles.menuText, styles.menuTextDanger]}>
                        Vetar
                      </Text>
                    </Pressable>
                  )}
                <DirectBlockControl
                  userId={selected.userId}
                  actorId={user.id}
                  userName={selectedName}
                  hideUnknown
                />
              </>
            )}
            <MemberRolesPanel
              actorId={user.id}
              membershipId={selected.membershipId}
              serverId={server.id}
            />
            <Pressable
              accessibilityRole="button"
              style={styles.menuAction}
              onPress={() => setSelection(null)}
            >
              <Text style={styles.menuText}>Cancelar</Text>
            </Pressable>
          </ActionSheet>
        )}
        {reporting && (
          <ReportSheet
            server={server}
            target={{ targetType: "USER", userId: reporting.userId }}
            targetName={
              profiles[reporting.userId]?.name ?? reporting.userId.slice(0, 8)
            }
            onClose={() => setReporting(null)}
          />
        )}
        {kicking && canModerate && user && (
          <KickMemberSheet
            key={`${server.id}:${user.id}:${kicking.membershipId}`}
            server={server}
            member={kicking}
            memberName={
              profiles[kicking.userId]?.name ?? kicking.userId.slice(0, 8)
            }
            onClose={() => setKicking(null)}
            onKicked={() => {
              setKicking(null);
              setMembers((current) =>
                current.filter(
                  (member) => member.membershipId !== kicking.membershipId,
                ),
              );
              void load();
            }}
          />
        )}
        {timingOut && canModerate && user && (
          <TimeoutMemberSheet
            key={`${server.id}:${user.id}:${timingOut.membershipId}`}
            member={timingOut}
            memberName={
              profiles[timingOut.userId]?.name ?? timingOut.userId.slice(0, 8)
            }
            server={server}
            onClose={() => setTimingOut(null)}
            onTimedOut={(result) => {
              const name =
                profiles[timingOut.userId]?.name ??
                timingOut.userId.slice(0, 8);
              setTimingOut(null);
              Alert.alert(
                "Miembro aislado",
                `${name} quedó aislado ${timeoutUntilPhrase(result.until)}.`,
              );
              void load();
            }}
          />
        )}
        {liftingTimeout && canModerate && user && (
          <LiftMemberTimeoutSheet
            key={`${server.id}:${user.id}:${liftingTimeout.membershipId}`}
            member={liftingTimeout}
            memberName={
              profiles[liftingTimeout.userId]?.name ??
              liftingTimeout.userId.slice(0, 8)
            }
            server={server}
            onClose={() => setLiftingTimeout(null)}
            onLifted={() => {
              const name =
                profiles[liftingTimeout.userId]?.name ??
                liftingTimeout.userId.slice(0, 8);
              setLiftingTimeout(null);
              Alert.alert(
                "Aislamiento quitado",
                `${name} ya puede volver a escribir y hablar.`,
              );
              void load();
            }}
          />
        )}
        {banning && canModerate && (
          <BanMemberSheet
            member={banning}
            memberName={
              profiles[banning.userId]?.name ?? banning.userId.slice(0, 8)
            }
            server={server}
            onClose={() => setBanning(null)}
            onBanned={() => {
              const banned = banning;
              setBanning(null);
              setMembers((current) =>
                current.filter(
                  (member) => member.membershipId !== banned.membershipId,
                ),
              );
              void load();
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  menuAction: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  menuText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  shell: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.panel,
  },
  menuActionDanger: {
    borderWidth: 1,
    borderColor: "#58383d",
    backgroundColor: "#24191d",
  },
  menuTextDanger: {
    color: "#f08d91",
  },
  headerAction: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.panelElevated,
  },
  headerActionText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  container: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: colors.panelSunken,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "600",
  },
  headerSubtitle: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 12,
  },
  list: {
    paddingHorizontal: 10,
    paddingTop: 8,
    gap: 2,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 34,
    paddingHorizontal: 6,
  },
  sectionLabel: {
    color: colors.accentSoft,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.6,
  },
  sectionCount: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
  },
  memberRow: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  memberRowActionable: {},
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  memberInfo: {
    flex: 1,
  },
  memberNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  memberName: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
  },
  memberNameMe: {
    color: colors.accentSoft,
  },
  memberMeta: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  memberTimeout: {
    color: "#f5c46b",
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  memberStatus: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  ownerBadge: {
    color: colors.accentSoft,
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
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
  loadMore: {
    marginTop: spacing.md,
    alignItems: "center",
    paddingVertical: spacing.md,
  },
  loadMoreText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: "700",
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginTop: spacing.xl,
  },
});
