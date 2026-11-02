import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { getUserErrorMessage, memberGrowthCoordinates, serversApi } from '@discordia/core';
import type { MemberGrowth, ServerActivityPeriod } from '@discordia/core';
import { colors, radius, spacing } from '../theme';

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

  const points = growth?.points ?? [];
  const coordinates = memberGrowthCoordinates(points, 320, 170);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Evolución de miembros</Text>
      {loading && <Text style={styles.hint}>Cargando evolución de miembros...</Text>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {growth && !loading && (
        <>
          <View accessible accessibilityLabel={`Gráfico de evolución diaria de miembros: ${points.length} días`}>
            <Svg height={170} width="100%" viewBox="0 0 320 170">
              <Line x1={16} y1={154} x2={304} y2={154} stroke={colors.borderStrong} />
              <Polyline
                points={coordinates.map(({ x, y }) => `${x},${y}`).join(' ')}
                fill="none"
                stroke={colors.accent}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {coordinates.map(({ x, y }, index) => (
                <Circle key={points[index]!.date} cx={x} cy={y} r={3} fill={colors.accent} />
              ))}
            </Svg>
          </View>
          <View style={styles.ends}>
            <Text style={styles.hint}>{points[0]?.date}</Text>
            <Text style={styles.hint}>{points.at(-1)?.date}</Text>
          </View>
          <Text style={styles.hint}>Miembros por día (UTC)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="Cantidad de miembros por día">
            {points.map(({ date, members }) => (
              <View key={date} style={styles.day} accessible accessibilityLabel={`${date}: ${members} miembros`}>
                <Text style={styles.hint}>{date.slice(5)}</Text>
                <Text style={styles.count}>{members}</Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: spacing.lg },
  title: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: spacing.sm },
  hint: { color: colors.textMuted },
  error: { color: colors.danger },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  day: { padding: spacing.sm, marginRight: spacing.sm, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radius.md, alignItems: 'center' },
  count: { color: colors.text, fontWeight: '700' },
});
