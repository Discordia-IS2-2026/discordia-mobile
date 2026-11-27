import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getUserErrorMessage,
  serverActivityCsv,
  serverActivityCsvFilename,
  serversApi,
} from '@discordia/core';
import type { ServerActivityMetrics, ServerActivityPeriod } from '@discordia/core';
import { colors, radius, spacing } from '../theme';
import { ServerMemberGrowthChart } from './ServerMemberGrowthChart';
import { DailyMetricsChart } from './DailyMetricsChart';
import { LoadingStatus } from './LoadingStatus';

const PERIODS: { value: ServerActivityPeriod; label: string }[] = [
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
];

export function ServerActivityMetricsPanel({
  serverId,
  serverName,
}: {
  serverId: string;
  serverName: string;
}) {
  const [period, setPeriod] = useState<ServerActivityPeriod>('7d');
  const [metrics, setMetrics] = useState<ServerActivityMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setMetrics(null);
    setError(null);
    setExportError(null);
    serversApi
      .getActivityMetrics(serverId, period, controller.signal)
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

  const exportCsv = async (selectedPeriod: ServerActivityPeriod) => {
    setExporting(true);
    setExportError(null);
    try {
      const [{ File, Paths }, Sharing] = await Promise.all([
        import('expo-file-system'),
        import('expo-sharing'),
      ]);
      const result = await serversApi.getActivityMetrics(serverId, selectedPeriod);
      if (result.serverId !== serverId || result.period !== selectedPeriod)
        throw new Error('Las métricas recibidas no coinciden con el período seleccionado.');
      let csv: string;
      try {
        csv = serverActivityCsv(result, serverName);
      } catch {
        setExportError(
          'No está disponible el detalle diario completo, incluidos los miembros activos.',
        );
        return;
      }
      if (!(await Sharing.isAvailableAsync()))
        throw new Error('Este dispositivo no permite compartir archivos.');
      const file = new File(Paths.cache, serverActivityCsvFilename(result, serverName));
      await file.write(`\uFEFF${csv}`);
      await Sharing.shareAsync(file.uri, {
        dialogTitle: 'Guardar o compartir métricas',
        mimeType: 'text/csv',
        UTI: 'public.comma-separated-values-text',
      });
    } catch (caught: unknown) {
      setExportError(getUserErrorMessage(caught, 'No pudimos exportar las métricas.'));
    } finally {
      setExporting(false);
    }
  };

  const confirmCsvExport = () => {
    const selectedPeriod = period;
    const label = PERIODS.find((item) => item.value === selectedPeriod)?.label;
    Alert.alert('Exportar métricas', `¿Exportar las métricas de ${label}?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Exportar', onPress: () => void exportCsv(selectedPeriod) },
    ]);
  };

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
      <Pressable
        accessibilityLabel="Exportar métricas a CSV"
        accessibilityRole="button"
        accessibilityState={{ disabled: loading || !metrics || exporting, busy: exporting }}
        disabled={loading || !metrics || exporting}
        onPress={confirmCsvExport}
        style={[
          styles.exportButton,
          (loading || !metrics || exporting) && styles.exportButtonDisabled,
        ]}
      >
        {exporting && <ActivityIndicator accessibilityLabel="Generando CSV…" color={colors.text} size="small" />}
        <Text style={styles.exportButtonText}>{exporting ? 'Generando CSV…' : 'Exportar CSV'}</Text>
      </Pressable>
      {exportError && (
        <Text accessibilityRole="alert" style={styles.error}>
          {exportError}
        </Text>
      )}
      {loading && <LoadingStatus label="Cargando métricas..." />}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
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
      {metrics &&
        !loading &&
        (metrics.daily ? (
          <>
            <DailyMetricsChart
              key={`messages-${serverId}-${period}`}
              title="Mensajes por día"
              unit="Mensajes"
              points={metrics.daily.map(({ date, messagesSent }) => ({
                date,
                members: messagesSent,
              }))}
            />
            <DailyMetricsChart
              key={`joins-${serverId}-${period}`}
              title="Nuevos miembros por día"
              unit="Nuevos miembros"
              points={metrics.daily.map(({ date, newMembers }) => ({
                date,
                members: newMembers,
              }))}
            />
          </>
        ) : (
          <Text style={styles.hint}>El desglose diario no está disponible.</Text>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { marginTop: spacing.lg },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  periods: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginVertical: spacing.md,
  },
  periodButton: {
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectedPeriod: { borderColor: colors.accent },
  periodText: { color: colors.text },
  exportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    borderColor: colors.accent,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  exportButtonDisabled: { opacity: 0.5 },
  exportButtonText: { color: colors.text, fontWeight: '600' },
  hint: { color: colors.textMuted },
  error: { color: colors.danger },
  values: { gap: spacing.sm },
  value: { color: colors.text },
});
