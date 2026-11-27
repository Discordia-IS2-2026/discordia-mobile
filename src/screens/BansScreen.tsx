import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ApiError, serversApi, useUserProfiles } from "@discordia/core";
import type { ServerBan, ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getBanErrorMessage, revokeBanErrorsByStatus } from "../bans";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { LoadingStatus } from "../components/LoadingStatus";

interface BansScreenProps {
  server: ServerSummary;
}

const dateFormatter = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium" });

function mergeBans(current: ServerBan[], incoming: ServerBan[]): ServerBan[] {
  const ids = new Set(current.map((ban) => ban.id));
  return [...current, ...incoming.filter((ban) => !ids.has(ban.id))];
}

/** Vetos activos del servidor (equivale a BansModal de web). Solo la abre el owner. */
export function BansScreen({ server }: BansScreenProps) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [bans, setBans] = useState<ServerBan[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const profiles = useUserProfiles(
    bans.flatMap((ban) => [ban.userId, ban.bannedBy]),
  );
  const displayName = (userId: string) =>
    profiles[userId]?.name ?? userId.slice(0, 8);

  const load = useCallback(
    async (cursor?: string) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      if (cursor) setIsLoadingMore(true);
      else setIsLoading(true);
      setError(null);
      try {
        const page = await serversApi.listBans(
          server.id,
          cursor,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setBans((current) =>
          cursor ? mergeBans(current, page.data) : page.data,
        );
        setNextCursor(page.nextCursor);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setError(
          getBanErrorMessage(
            caught,
            cursor
              ? "No se pudieron cargar más vetos."
              : "No se pudieron cargar los vetos.",
          ),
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
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const revoke = async (ban: ServerBan) => {
    if (revokingId) return;
    setRevokingId(ban.id);
    const name = displayName(ban.userId);
    const removeFromList = () =>
      setBans((current) => current.filter((item) => item.id !== ban.id));
    try {
      await serversApi.revokeBan(server.id, ban.userId);
      removeFromList();
      setNotice(
        `Se levantó el veto de ${name}. Puede volver a unirse con una invitación válida.`,
      );
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        // Ya lo había levantado alguien más: la lista estaba desactualizada.
        removeFromList();
        setNotice(`${name} ya no estaba vetado.`);
      } else {
        Alert.alert(
          "Error",
          getBanErrorMessage(
            caught,
            "No se pudo levantar el veto.",
            revokeBanErrorsByStatus,
          ),
        );
      }
    } finally {
      setRevokingId(null);
    }
  };

  const confirmRevoke = (ban: ServerBan) => {
    Alert.alert(
      "Levantar veto",
      `${displayName(ban.userId)} va a poder volver a unirse a "${server.name}" con una invitación válida. No se lo agrega automáticamente.`,
      [
        { text: "Volver", style: "cancel" },
        {
          text: "Levantar veto",
          style: "destructive",
          onPress: () => void revoke(ban),
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a miembros"
          onPress={() => go({ name: "members", server })}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Vetos de {server.name}
        </Text>
      </View>

      <Text style={styles.hint}>
        Los usuarios vetados no pueden volver a unirse con ninguna invitación.
      </Text>

      {notice && (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        data={bans}
        keyExtractor={(ban) => ban.id}
        ListEmptyComponent={
          isLoading ? (
            <LoadingStatus label="Cargando vetos..." />
          ) : error ? null : (
            <Text style={styles.empty}>No hay usuarios vetados.</Text>
          )
        }
        ListFooterComponent={
          nextCursor ? (
            <Pressable
              accessibilityRole="button"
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
        renderItem={({ item }) => (
          <View style={styles.banRow}>
            <View style={styles.banHeading}>
              <Text style={styles.banName}>{displayName(item.userId)}</Text>
              <Text style={styles.banDate}>
                {dateFormatter.format(new Date(item.createdAt))}
              </Text>
            </View>
            <Text style={styles.banMeta}>
              Vetado por {displayName(item.bannedBy)}
            </Text>
            <Text style={styles.banReason}>
              {item.reason ? `Motivo: ${item.reason}` : "Sin motivo"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Levantar veto de ${displayName(item.userId)}`}
              disabled={revokingId !== null}
              onPress={() => confirmRevoke(item)}
              style={styles.revokeButton}
            >
              <Text style={styles.revokeText}>
                {revokingId === item.id ? "Levantando..." : "Levantar veto"}
              </Text>
            </Pressable>
          </View>
        )}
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
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  notice: {
    color: colors.text,
    fontSize: 13,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  list: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  banRow: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.panel,
  },
  banHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  banName: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  banDate: {
    color: colors.textMuted,
    fontSize: 12,
  },
  banMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  banReason: {
    color: colors.text,
    fontSize: 13,
  },
  revokeButton: {
    marginTop: spacing.sm,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#58383d",
    backgroundColor: "#24191d",
  },
  revokeText: {
    color: "#f08d91",
    fontWeight: "700",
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
