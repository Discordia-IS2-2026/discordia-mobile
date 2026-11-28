import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import {
  auditActionLabel,
  useAuth,
  useServerPermissions,
  refreshServerPermissions,
  useServerAuditLog,
  useUserProfiles,
} from "@discordia/core";
import type { ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoadingStatus } from "../components/LoadingStatus";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";

const dates = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function AuditLogScreen({ server }: { server: ServerSummary }) {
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
  const log = useServerAuditLog(server.id, {}, canModerate);
  const profiles = useUserProfiles(
    canModerate && !log.accessDenied
      ? log.entries.flatMap((entry) => [
          entry.userId,
          ...(entry.actorId ? [entry.actorId] : []),
        ])
      : [],
  );
  const nameOf = (id: string | null) =>
    id ? (profiles[id]?.name ?? `Usuario ${id}`) : "No registrado";

  if (!canModerate || log.accessDenied)
    return (
      <View style={[styles.shell, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver a miembros"
            onPress={() => go({ name: "members", server })}
          >
            <Text style={styles.link}>‹ Volver</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            Registro de auditoría
          </Text>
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
    <View style={[styles.shell, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a miembros"
          onPress={() => go({ name: "members", server })}
        >
          <Text style={styles.link}>‹ Volver</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>
          Registro de auditoría
        </Text>
        <Text style={styles.secondary}>{server.name}</Text>
        <Text style={styles.secondary}>
          Baneos, expulsiones y aislamientos, incluidos sus levantamientos. Más
          recientes primero.
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={log.isLoading || log.isLoadingMore}
          onPress={() => void log.reload()}
        >
          <Text style={styles.link}>Actualizar</Text>
        </Pressable>
      </View>
      {log.error && (
        <View style={styles.header}>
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
      <FlatList
        data={log.entries}
        keyExtractor={(entry) => entry.id}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        ListEmptyComponent={
          log.isLoading ? (
            <LoadingStatus label="Cargando registro de auditoría..." />
          ) : !log.error ? (
            <Text style={styles.secondary}>
              No hay acciones de moderación registradas.
            </Text>
          ) : null
        }
        ListFooterComponent={
          log.hasMore ? (
            <Pressable
              accessibilityRole="button"
              disabled={log.isLoadingMore}
              onPress={() => void log.loadMore()}
              style={styles.header}
            >
              <Text style={styles.link}>
                {log.isLoadingMore ? "Cargando..." : "Cargar más"}
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.action}>{auditActionLabel(item.action)}</Text>
            <Text style={styles.text}>Responsable: {nameOf(item.actorId)}</Text>
            <Text style={styles.text}>
              Usuario afectado: {nameOf(item.userId)}
            </Text>
            <Text style={styles.secondary}>
              Fecha y hora: {dates.format(new Date(item.occurredAt))}
            </Text>
            <Text style={styles.text}>
              Motivo: {item.reason || "Sin motivo registrado"}
            </Text>
            {item.until && (
              <Text style={styles.secondary}>
                Hasta {dates.format(new Date(item.until))}
              </Text>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.text, fontSize: 22, fontWeight: "700" },
  secondary: { color: colors.textSecondary, fontSize: 13 },
  text: { color: colors.text, fontSize: 14 },
  link: {
    color: colors.accent,
    fontWeight: "600",
    paddingVertical: spacing.sm,
  },
  error: { color: colors.danger },
  list: { paddingHorizontal: spacing.lg },
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  action: { color: colors.text, fontSize: 16, fontWeight: "700" },
});
