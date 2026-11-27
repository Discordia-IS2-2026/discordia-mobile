import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  getReviewErrorMessage,
  useServerReports,
  useUserProfiles,
} from "@discordia/core";
import type {
  ReportClosingStatus,
  ReportStatus,
  ServerReport,
  ServerSummary,
} from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BanMemberSheet } from "../components/BanMemberSheet";
import {
  MessageAttachments,
  sentAttachments,
} from "../components/MessageAttachments";
import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { LoadingStatus } from "../components/LoadingStatus";
import { useChannelNames } from "../useChannelNames";

interface ReportsScreenProps {
  server: ServerSummary;
}

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
});

const STATUS_TABS: { status: ReportStatus; label: string }[] = [
  { status: "PENDING", label: "Pendientes" },
  { status: "RESOLVED", label: "Resueltos" },
  { status: "DISMISSED", label: "Descartados" },
];

/**
 * Reportes del servidor (equivale a ReportsModal de web). Solo la abren los
 * moderadores (owner o ADMINISTRATOR), desde Miembros o desde el aviso en vivo.
 */
export function ReportsScreen({ server }: ReportsScreenProps) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<ReportStatus>("PENDING");
  const [notice, setNotice] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  // Reporte cuyo usuario se está vetando: al confirmar el veto se resuelve.
  const [banningReport, setBanningReport] = useState<ServerReport | null>(null);
  const {
    reports,
    hasMore,
    isLoading,
    isLoadingMore,
    error,
    reload,
    loadMore,
    resolve,
  } = useServerReports(server.id, status);
  const channelName = useChannelNames(
    reports.flatMap((report) =>
      report.channelId
        ? [{ serverId: server.id, channelId: report.channelId }]
        : [],
    ),
  );
  const profiles = useUserProfiles(
    reports.flatMap((report) => [
      report.reporterId,
      report.targetUserId,
      ...(report.resolvedBy ? [report.resolvedBy] : []),
    ]),
  );
  const displayName = (userId: string) =>
    profiles[userId]?.name ?? userId.slice(0, 8);

  const targetLabel = (report: ServerReport) => {
    if (report.targetType === "USER") {
      return `Usuario ${displayName(report.targetUserId)}`;
    }
    const channel = report.channelId
      ? channelName(report.channelId)
      : undefined;
    return `Mensaje de ${displayName(report.targetUserId)}${channel ? ` en #${channel}` : ""}`;
  };

  const close = async (
    report: ServerReport,
    closing: ReportClosingStatus,
    bannedName?: string,
  ) => {
    if (closingId) return;
    setClosingId(report.id);
    setNotice(null);
    try {
      const outcome = await resolve(report.id, closing);
      const banned = bannedName ? `Vetaste a ${bannedName}. ` : "";
      setNotice(
        outcome === "already-closed"
          ? `${banned}Otro moderador ya había cerrado ese reporte.`
          : bannedName
            ? `${banned}El reporte quedó resuelto.`
            : closing === "RESOLVED"
              ? "Reporte marcado como resuelto."
              : "Reporte descartado.",
      );
    } catch (caught) {
      Alert.alert("Error", getReviewErrorMessage(caught));
    } finally {
      setClosingId(null);
    }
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
          Reportes de {server.name}
        </Text>
      </View>

      <View accessibilityRole="tablist" style={styles.tabs}>
        {STATUS_TABS.map((tab) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: status === tab.status }}
            key={tab.status}
            onPress={() => {
              setStatus(tab.status);
              setNotice(null);
            }}
            style={[styles.tab, status === tab.status && styles.tabActive]}
          >
            <Text
              style={[
                styles.tabText,
                status === tab.status && styles.tabTextActive,
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {notice && (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => void reload()}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        data={reports}
        keyExtractor={(report) => report.id}
        ListEmptyComponent={
          isLoading ? (
            <LoadingStatus label="Cargando reportes..." />
          ) : error ? null : (
            <Text style={styles.empty}>
              {status === "PENDING"
                ? "No hay reportes pendientes."
                : "No hay reportes."}
            </Text>
          )
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              accessibilityRole="button"
              disabled={isLoadingMore}
              onPress={() => void loadMore()}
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
          <View style={styles.reportRow}>
            <View style={styles.reportHeading}>
              <Text style={styles.reportTarget}>{targetLabel(item)}</Text>
              <Text style={styles.reportDate}>
                {dateFormatter.format(new Date(item.createdAt))}
              </Text>
            </View>
            {item.targetType === "MESSAGE" && (
              <ReportedMessage
                attachments={item.messageAttachments ?? []}
                content={item.messageContent ?? ""}
              />
            )}
            <Text style={styles.reportMeta}>
              Reportado por {displayName(item.reporterId)}
            </Text>
            <Text style={styles.reportReason}>Motivo: {item.reason}</Text>
            {item.resolvedBy && item.resolvedAt && (
              <Text style={styles.reportMeta}>
                {item.status === "RESOLVED" ? "Resuelto" : "Descartado"} por{" "}
                {displayName(item.resolvedBy)} ·{" "}
                {dateFormatter.format(new Date(item.resolvedAt))}
              </Text>
            )}
            {item.status === "PENDING" && (
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Descartar reporte: ${targetLabel(item)}`}
                  disabled={closingId !== null}
                  onPress={() => void close(item, "DISMISSED")}
                  style={[styles.actionButton, styles.dismissButton]}
                >
                  <Text style={styles.dismissText}>Descartar</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Marcar como resuelto: ${targetLabel(item)}`}
                  disabled={closingId !== null}
                  onPress={() => void close(item, "RESOLVED")}
                  style={[styles.actionButton, styles.resolveButton]}
                >
                  <Text style={styles.resolveText}>
                    {closingId === item.id ? "Guardando..." : "Resuelto"}
                  </Text>
                </Pressable>
              </View>
            )}
            {/* Al owner no lo veta nadie; la jerarquía de roles la valida servers. */}
            {item.status === "PENDING" &&
              item.targetUserId !== server.ownerId && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Vetar y resolver: ${targetLabel(item)}`}
                  disabled={closingId !== null}
                  onPress={() => {
                    setNotice(null);
                    setBanningReport(item);
                  }}
                  style={[styles.actionButton, styles.banButton]}
                >
                  <Text style={styles.banText}>Vetar y resolver</Text>
                </Pressable>
              )}
          </View>
        )}
      />
      {banningReport && (
        <BanMemberSheet
          initialReason={banningReport.reason}
          member={{ userId: banningReport.targetUserId }}
          memberName={displayName(banningReport.targetUserId)}
          server={server}
          onClose={() => setBanningReport(null)}
          onBanned={() => {
            const report = banningReport;
            setBanningReport(null);
            void close(report, "RESOLVED", displayName(report.targetUserId));
          }}
        />
      )}
    </View>
  );
}

/**
 * Copia de lo reportado: texto y adjuntos (imágenes, videos, archivos y GIFs).
 * Un reporte viejo de un mensaje sin texto lo dice en vez de quedar vacío.
 */
function ReportedMessage({
  content,
  attachments,
}: {
  content: string;
  attachments: NonNullable<ServerReport["messageAttachments"]>;
}) {
  const hasText = content.trim().length > 0;
  return (
    <View style={styles.reportQuote}>
      {hasText && <Text style={styles.reportContentText}>{content}</Text>}
      {attachments.length > 0 ? (
        <MessageAttachments attachments={sentAttachments(attachments)} />
      ) : (
        !hasText && (
          <Text style={styles.reportContentMissing}>
            Mensaje sin texto (adjunto no disponible).
          </Text>
        )
      )}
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
  tabs: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabActive: {
    borderBottomColor: colors.accent,
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "700",
  },
  tabTextActive: {
    color: colors.text,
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
  reportRow: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.panel,
  },
  reportHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  reportTarget: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  reportDate: {
    color: colors.textMuted,
    fontSize: 12,
  },
  reportQuote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    paddingLeft: spacing.sm,
  },
  reportContentText: {
    color: colors.text,
    fontSize: 13,
  },
  reportContentMissing: {
    color: colors.textMuted,
    fontSize: 13,
    fontStyle: "italic",
  },
  reportMeta: {
    color: colors.textMuted,
    fontSize: 12,
  },
  reportReason: {
    color: colors.text,
    fontSize: 13,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  dismissButton: {
    backgroundColor: colors.panelElevated,
  },
  dismissText: {
    color: colors.text,
    fontWeight: "700",
  },
  resolveButton: {
    backgroundColor: colors.accent,
  },
  banButton: {
    flex: 0,
    borderWidth: 1,
    borderColor: "#58383d",
    backgroundColor: "#24191d",
  },
  banText: {
    color: "#f08d91",
    fontWeight: "700",
  },
  resolveText: {
    color: "#ffffff",
    fontWeight: "800",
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
