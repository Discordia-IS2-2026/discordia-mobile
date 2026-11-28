import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  BOOST_LEVEL_NAMES,
  boostBenefitLines,
  boostCountLabel,
  boostErrorMessage,
  boostProgress,
  boostSuccessMessage,
  boostsApi,
  canAffordBoost,
  getUserErrorMessage,
  insufficientPointsFrom,
  insufficientPointsMessage,
  nextLevelLabel,
  pointsLabel,
  unlockedBenefitLines,
  withdrawSuccessMessage,
} from "@discordia/core";
import type {
  BoostMutation,
  BoostQuote,
  ServerBoosts,
  ServerSummary,
} from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { LoadingStatus } from "../components/LoadingStatus";

export interface ServerBoostsApi {
  get: (serverId: string, signal?: AbortSignal) => Promise<ServerBoosts>;
  quote: (signal?: AbortSignal) => Promise<BoostQuote>;
  boost: (serverId: string) => Promise<BoostMutation>;
  withdraw: (serverId: string, boostId: string) => Promise<BoostMutation>;
}

interface ServerBoostsScreenProps {
  server: ServerSummary;
  api?: ServerBoostsApi;
}

type Pending = { kind: "boost" } | { kind: "withdraw"; boostId: string } | null;

/**
 * Boosts del servidor (equivale al diálogo de web): nivel, beneficios, boostear
 * gastando puntos y retirar los boosts propios (sin reembolso). Cualquier miembro.
 */
export function ServerBoostsScreen({
  server,
  api = boostsApi,
}: ServerBoostsScreenProps) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [boosts, setBoosts] = useState<ServerBoosts | null>(null);
  const [quote, setQuote] = useState<BoostQuote | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoadError(null);
    try {
      const [summary, price] = await Promise.all([
        api.get(server.id, controller.signal),
        api.quote(controller.signal).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      setBoosts(summary);
      setQuote(price);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setLoadError(
        getUserErrorMessage(caught, "No pudimos cargar los boosts del servidor."),
      );
    }
  }, [api, server.id]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const run = async (action: NonNullable<Pending>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result =
        action.kind === "boost"
          ? await api.boost(server.id)
          : await api.withdraw(server.id, action.boostId);
      setBoosts(result);
      setNotice(
        action.kind === "boost"
          ? boostSuccessMessage(result)
          : withdrawSuccessMessage(result),
      );
      setQuote(await api.quote().catch(() => quote));
    } catch (caught) {
      const missing = insufficientPointsFrom(caught);
      if (missing !== null && quote)
        setQuote({ ...quote, missingPoints: String(missing) });
      setError(
        boostErrorMessage(
          caught,
          action.kind === "boost"
            ? "No pudimos boostear el servidor."
            : "No pudimos retirar el boost.",
        ),
      );
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const affordable = canAffordBoost(quote);
  const progress = boosts ? boostProgress(boosts) : 0;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver al servidor"
          onPress={() => go({ name: "server", server })}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Boosts de {server.name}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
      >
        <Text style={styles.hint}>
          Gastá puntos para que el servidor suba de nivel y todos los miembros
          disfruten sus beneficios.
        </Text>

        {loadError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()}>
              <Text style={styles.link}>Reintentar</Text>
            </Pressable>
          </View>
        ) : !boosts ? (
          <LoadingStatus label="Cargando boosts..." />
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.levelName}>
                  {BOOST_LEVEL_NAMES[boosts.level]}
                </Text>
                <Text style={styles.muted}>
                  {boostCountLabel(boosts.boostCount)}
                </Text>
              </View>
              <View
                accessibilityLabel="Progreso hacia el próximo nivel"
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: 100,
                  now: Math.round(progress * 100),
                }}
                style={styles.track}
              >
                <View
                  style={[styles.fill, { width: `${progress * 100}%` }]}
                />
              </View>
              <Text style={styles.muted}>{nextLevelLabel(boosts)}</Text>
            </View>

            <View accessibilityLabel="Beneficios desbloqueados" style={styles.mine}>
              <Text style={styles.levelTitle}>Beneficios desbloqueados</Text>
              {unlockedBenefitLines(boosts).length > 0 ? (
                unlockedBenefitLines(boosts).map((line) => (
                  <Text key={line} style={styles.text}>
                    • {line}
                  </Text>
                ))
              ) : (
                <Text style={styles.muted}>
                  Todavía ninguno: el servidor desbloquea el nivel 1 con{" "}
                  {boostCountLabel(boosts.levels[0]?.requiredBoosts ?? 5)}.
                </Text>
              )}
            </View>

            {boosts.levels.map((level) => {
              const unlocked = boosts.level >= level.level;
              return (
                <View
                  key={level.level}
                  style={[styles.levelCard, unlocked && styles.levelUnlocked]}
                >
                  <View style={styles.row}>
                    <Text style={styles.levelTitle}>
                      {BOOST_LEVEL_NAMES[level.level]}
                    </Text>
                    <Text style={styles.muted}>
                      {unlocked
                        ? "Desbloqueado"
                        : boostCountLabel(level.requiredBoosts)}
                    </Text>
                  </View>
                  {boostBenefitLines(
                    level.level,
                    level.benefits.emojiCapacity,
                  ).map((line) => (
                    <Text key={line} style={styles.muted}>
                      • {line}
                    </Text>
                  ))}
                </View>
              );
            })}

            {quote ? (
              <Text style={styles.hint}>
                Cada boost cuesta {pointsLabel(quote.pricePoints)}. Tu saldo:{" "}
                {pointsLabel(quote.balance)}.
              </Text>
            ) : (
              <Text style={styles.hint}>
                No pudimos consultar tu saldo de puntos.
              </Text>
            )}
            {quote && !affordable && (
              <Text accessibilityRole="alert" style={styles.warning}>
                {insufficientPointsMessage(quote.missingPoints)}
              </Text>
            )}

            {confirming?.kind === "boost" ? (
              <View style={styles.card}>
                <Text style={styles.text}>
                  ¿Gastar {quote ? pointsLabel(quote.pricePoints) : "puntos"} para
                  boostear {server.name}? Si después retirás el boost, los puntos no
                  se devuelven.
                </Text>
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => setConfirming(null)}
                    style={styles.secondaryButton}
                  >
                    <Text style={styles.secondaryButtonText}>Cancelar</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void run({ kind: "boost" })}
                    style={[styles.primaryButton, busy && styles.disabled]}
                  >
                    <Text style={styles.primaryButtonText}>
                      {busy ? "Boosteando..." : "Confirmar boost"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || !affordable }}
                disabled={busy || !affordable}
                onPress={() => setConfirming({ kind: "boost" })}
                style={[
                  styles.primaryButton,
                  (busy || !affordable) && styles.disabled,
                ]}
              >
                <Text style={styles.primaryButtonText}>Boostear servidor</Text>
              </Pressable>
            )}

            {boosts.myBoosts.length > 0 && (
              <View style={styles.mine}>
                <Text style={styles.levelTitle}>
                  Tus boosts en este servidor ({boosts.myBoosts.length})
                </Text>
                {boosts.myBoosts.map((boost) => (
                  <View key={boost.id} style={styles.mineRow}>
                    <Text style={styles.muted}>
                      {new Date(boost.boostedAt).toLocaleDateString("es-AR")} ·{" "}
                      {pointsLabel(boost.pricePoints)}
                    </Text>
                    {confirming?.kind === "withdraw" &&
                    confirming.boostId === boost.id ? (
                      <View style={styles.actions}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy}
                          onPress={() => setConfirming(null)}
                          style={styles.smallButton}
                        >
                          <Text style={styles.secondaryButtonText}>No</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy}
                          onPress={() => void run(confirming)}
                          style={[styles.smallButton, styles.dangerButton]}
                        >
                          <Text style={styles.primaryButtonText}>
                            Retirar sin reembolso
                          </Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() =>
                          setConfirming({ kind: "withdraw", boostId: boost.id })
                        }
                        style={styles.smallButton}
                      >
                        <Text style={styles.dangerText}>Retirar</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            )}

            {notice && <Text style={styles.notice}>{notice}</Text>}
            {error && (
              <Text accessibilityRole="alert" style={styles.errorBoxText}>
                {error}
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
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
  backText: { color: colors.text, fontSize: 20, lineHeight: 22 },
  headerTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "800" },
  content: { padding: spacing.lg, gap: spacing.md },
  hint: { color: colors.textMuted, fontSize: 13 },
  text: { color: colors.text, fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 13 },
  card: {
    gap: spacing.sm,
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  levelName: { color: colors.text, fontSize: 16, fontWeight: "800" },
  levelTitle: { color: colors.text, fontSize: 14, fontWeight: "700" },
  track: {
    height: 8,
    overflow: "hidden",
    borderRadius: radius.full,
    backgroundColor: colors.border,
  },
  fill: { height: "100%", borderRadius: radius.full, backgroundColor: colors.accent },
  levelCard: {
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  levelUnlocked: { borderColor: colors.accent, backgroundColor: colors.panelSunken },
  warning: {
    color: colors.warning,
    fontSize: 13,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
  primaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.accent,
  },
  primaryButtonText: { color: colors.textStrong, fontWeight: "700" },
  secondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.panel,
  },
  secondaryButtonText: { color: colors.text, fontWeight: "700" },
  smallButton: {
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  dangerButton: { backgroundColor: colors.danger },
  dangerText: { color: colors.danger, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  mine: { gap: spacing.sm },
  mineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.panel,
  },
  notice: {
    color: colors.text,
    fontSize: 13,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  errorText: { color: colors.textMuted, fontSize: 13 },
  errorBoxText: {
    color: colors.danger,
    fontSize: 13,
  },
  link: { color: colors.accent, fontSize: 13, fontWeight: "700" },
});
