import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getUserErrorMessage, serversApi } from '@discordia/core';
import type { ServerActivityMetrics, ServerActivityPeriod } from '@discordia/core';
import { colors, radius, spacing } from '../theme';
import { ServerMemberGrowthChart } from './ServerMemberGrowthChart';

const PERIODS: { value: ServerActivityPeriod; label: string }[] = [
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
];

export function ServerActivityMetricsPanel({ serverId }: { serverId: string }) {
  const [period, setPeriod] = useState<ServerActivityPeriod>('7d');
  const [metrics, setMetrics] = useState<ServerActivityMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setMetrics(null);
    setError(null);
    serversApi.getActivityMetrics(serverId, period, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setMetrics(result);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(getUserErrorMessage(caught, 'No pudimos cargar las métricas.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [serverId, period]);

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Actividad del servidor</Text>
      <View style={styles.periods}>
        {PERIODS.map(({ value, label }) => (
          <Pressable
            accessibilityLabel={`Ver actividad de los últimos ${label}`}
            accessibilityRole="button"
            accessibilityState={{ selected: period === value }}
            key={value}
            onPress={() => setPeriod(value)}
            style={[styles.periodButton, period === value && styles.selectedPeriod]}
          >
            <Text style={styles.periodText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {loading && <Text style={styles.hint}>Cargando métricas...</Text>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {metrics && !loading && !metrics.hasActivity && (
        <Text style={styles.hint}>No hubo actividad en este período.</Text>
      )}
      {metrics && !loading && metrics.hasActivity && (
        <View style={styles.values}>
          <Text style={styles.value}>Miembros activos: {metrics.activeMembers}</Text>
          <Text style={styles.value}>Mensajes enviados: {metrics.messagesSent}</Text>
          <Text style={styles.value}>Nuevos miembros: {metrics.newMembers}</Text>
        </View>
      )}
      <ServerMemberGrowthChart serverId={serverId} period={period} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { marginTop: spacing.lg },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  periods: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.md },
  periodButton: {
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectedPeriod: { borderColor: colors.accent },
  periodText: { color: colors.text },
  hint: { color: colors.textMuted },
  error: { color: colors.danger },
  values: { gap: spacing.sm },
  value: { color: colors.text },
});
