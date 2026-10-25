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
  useUserProfiles,
} from "@discordia/core";
import type { ServerMember, ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "../components/Avatar";
import { ServerRail } from "../components/ServerRail";
import { ChevronDownIcon } from "../components/icons";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { ActionSheet } from "../components/ActionSheet";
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
    void load();
    return () => controllerRef.current?.abort();
  }, [load, reloadKey]);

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
    <View style={styles.shell}>
      <ServerRail activeServerId={server.id} />
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <Pressable
            accessibilityLabel="Volver al servidor"
            onPress={() => go({ name: "server", server, key: Date.now() })}
            style={styles.headerText}
          >
            <Text style={styles.headerTitle}>Miembros</Text>
            <Text numberOfLines={1} style={styles.headerSubtitle}>
              {members.length} en {server.name}
            </Text>
          </Pressable>
          <ChevronDownIcon size={16} />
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
        ListHeaderComponent={
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>MIEMBROS</Text>
            <Text style={styles.sectionCount}>{members.length}</Text>
          </View>
        }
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
              <Avatar
                name={profile?.name ?? item.userId}
                uri={profile?.avatar_url}
                size={36}
              />
              <View style={styles.memberInfo}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.memberName,
                    isCurrentUser && styles.memberNameMe,
                  ]}
                >
                  {isCurrentUser && profile ? profile.name : displayName}
                </Text>
                <Text numberOfLines={1} style={styles.memberMeta}>
                  {memberIsOwner
                    ? "Propietario"
                    : isCurrentUser
                      ? "Vos"
                      : "Miembro"}
                </Text>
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
  container: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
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
    gap: 6,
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
  memberName: {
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
