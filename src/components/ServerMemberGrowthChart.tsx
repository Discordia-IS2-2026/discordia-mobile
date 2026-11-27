import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { DailyMetricsChart } from './DailyMetricsChart';
import { getUserErrorMessage, serversApi } from '@discordia/core';
import type { MemberGrowth, ServerActivityPeriod } from '@discordia/core';
import { colors } from '../theme';
import { LoadingStatus } from './LoadingStatus';

export function ServerMemberGrowthChart({ serverId, period }: { serverId: string; period: ServerActivityPeriod }) {
  const [growth, setGrowth] = useState<MemberGrowth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setGrowth(null);
    setLoading(true);
    setError(null);
    serversApi.getMemberGrowth(serverId, period, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setGrowth(result); })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(getUserErrorMessage(caught, 'No pudimos cargar la evolución de miembros.'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [serverId, period]);

  return <>
    {loading && <LoadingStatus label="Cargando evolución de miembros..." />}
    {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
    {growth && !loading && <DailyMetricsChart key={`${serverId}-${period}`} title="Evolución de miembros" unit="Miembros" points={growth.points} />}
  </>;
}
