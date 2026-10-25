import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  getUserErrorMessage,
  ownershipTransfersApi,
  serversApi,
  useAuth,
  useMembershipEvents,
  useServerPermissions,
  useUserProfiles,
} from "@discordia/core";
import type { ServerMember, ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "../components/ActionSheet";
import { BanMemberSheet } from "../components/BanMemberSheet";
import { DirectBlockControl } from "../components/DirectBlockControl";
import { MemberRolesPanel } from "../components/roles/MemberRolesPanel";

interface MembersScreenProps {
  server: ServerSummary;
}

function friendInitial(
  profileName: string | undefined,
  fallback: string,
): string {
  if (!profileName) return fallback.charAt(0).toUpperCase();
  const trimmed = profileName.trim();
  if (!trimmed) return fallback.charAt(0).toUpperCase();
  const words = trimmed.split(/\s+/).slice(0, 2);
  return words
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
}

export function MembersScreen({ server }: MembersScreenProps) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [members, setMembers] = useState<ServerMember[]>([]);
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
  const controllerRef = useRef<AbortController | null>(null);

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
    void load();
    return () => controllerRef.current?.abort();
  }, [load, reloadKey]);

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
  });

  const memberIds = members.map((member) => member.userId);
  const profiles = useUserProfiles(memberIds);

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

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          onPress={() => go({ name: "server", server, key: Date.now() })}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Miembros de {server.name}
        </Text>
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
      </View>

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setReloadKey((current) => current + 1)}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        data={members}
        keyExtractor={(member) => member.membershipId}
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando miembros...</Text>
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
          const memberIsOwner =
            item.userId.toLowerCase() === server.ownerId.toLowerCase();
          const isCurrentUser =
            item.userId.toLowerCase() === user?.id.toLowerCase();
          const actionable = Boolean(user);
          const profile = profiles[item.userId];
          const displayName = isCurrentUser
            ? "Vos"
            : (profile?.name ?? item.userId.slice(0, 8));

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
              onPress={() => openMemberActions(item)}
              onLongPress={() => openMemberActions(item)}
              style={({ pressed }) => [
                styles.memberRow,
                actionable && styles.memberRowActionable,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {friendInitial(profile?.name, item.userId)}
                </Text>
              </View>
              <View style={styles.memberInfo}>
                <Text
                  style={[
                    styles.memberName,
                    isCurrentUser && styles.memberNameMe,
                  ]}
                >
                  {isCurrentUser && profile ? profile.name : displayName}
                </Text>
                <Text style={styles.memberMeta}>
                  {isCurrentUser
                    ? "Vos"
                    : `ID ${item.userId.slice(0, 8)}${memberIsOwner ? " · Propietario" : ""}`}
                </Text>
              </View>
              {memberIsOwner && (
                <Text style={styles.ownerBadge}>Propietario</Text>
              )}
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
                    name: "direct-message",
                    recipientId: selected.userId.toLowerCase(),
                  });
                }}
              >
                <Text style={styles.menuText}>Mandar MD</Text>
              </Pressable>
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
              {/* Estas acciones nunca son sobre uno mismo; al owner no lo veta nadie. */}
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
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  list: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  memberRowActionable: {
    borderColor: colors.borderStrong,
  },
  pressed: {
    backgroundColor: colors.panelElevated,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.avatar,
  },
  avatarText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: "800",
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  memberNameMe: {
    color: colors.accent,
  },
  memberMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  ownerBadge: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "800",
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
