import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import type { MemberGrowthPoint } from '@discordia/core';
import { colors, radius, spacing } from '../theme';

export function DailyMetricsChart({ title, unit, points }: {
  title: string; unit: string; points: MemberGrowthPoint[];
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [width, setWidth] = useState(1);
  const max = Math.max(1, ...points.map((point) => point.members));
  const coordinates = points.map((point, index) => ({
    x: 48 + index / Math.max(1, points.length - 1) * 296,
    y: 170 - point.members / max * 138,
  }));
  const ticks = [...new Set(Array.from({ length: 5 }, (_, index) => Math.round(max * index / 4)))];
  const active = selected === null ? null : points[selected];
  const position = selected === null ? null : coordinates[selected];
  const dateLabel = (date: string) => date.split('-').reverse().join('/');

  return <View style={styles.card}>
    <Text style={styles.title}>{title}</Text>
    <View accessibilityLabel={`Gráfico: ${title}`} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onTouchStart={(event) => {
        if (points.length) setSelected(Math.max(0, Math.min(points.length - 1,
          Math.round((event.nativeEvent.locationX / width * 360 - 48) / 296 * (points.length - 1)))));
      }}>
      <Svg width="100%" height={210} viewBox="0 0 360 210">
        <SvgText x={48} y={18} fill={colors.textSecondary} fontSize={11}>{unit}</SvgText>
        {ticks.map((value) => {
          const y = 170 - value / max * 138;
          return <Line key={`grid-${value}`} x1={48} x2={344} y1={y} y2={y} stroke={colors.border} />;
        })}
        {ticks.map((value) => <SvgText key={value} x={40} y={174 - value / max * 138} textAnchor="end" fill={colors.textSecondary} fontSize={11}>{value}</SvgText>)}
        <Line x1={48} y1={32} x2={48} y2={170} stroke={colors.textMuted} />
        <Line x1={48} y1={170} x2={344} y2={170} stroke={colors.textMuted} />
        <Polyline points={coordinates.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke={colors.accent} strokeWidth={2.5} />
        {position && <>
          <Line x1={position.x} x2={position.x} y1={32} y2={170} stroke={colors.textSecondary} strokeDasharray="4 4" />
          <Line x1={48} x2={344} y1={position.y} y2={position.y} stroke={colors.textSecondary} strokeDasharray="4 4" />
        </>}
        {coordinates.map(({ x, y }, index) => <Circle key={points[index]!.date} cx={x} cy={y} r={selected === index ? 5 : 3} fill={colors.accent} onPress={() => setSelected(index)} />)}
        <SvgText x={48} y={188} fill={colors.textSecondary} fontSize={10}>{points[0] && dateLabel(points[0].date)}</SvgText>
        {points.length > 1 && <SvgText x={344} y={188} textAnchor="end" fill={colors.textSecondary} fontSize={10}>{dateLabel(points[points.length - 1]!.date)}</SvgText>}
        <SvgText x={196} y={205} textAnchor="middle" fill={colors.textSecondary} fontSize={11}>Fecha</SvgText>
      </Svg>
    </View>
    {active && <Text accessibilityLiveRegion="polite" style={styles.selection}>{dateLabel(active.date)} · {unit}: {active.members}</Text>}
    <Text style={styles.hint}>Tocá el gráfico o elegí un día para ver su valor.</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator>
      {points.map((point, index) => <Pressable key={point.date} accessibilityRole="button"
        accessibilityLabel={`${title}: ${dateLabel(point.date)}, ${point.members}`} accessibilityState={{ selected: selected === index }}
        onPress={() => setSelected(index)} style={[styles.day, selected === index && styles.selected]}>
        <Text style={styles.hint}>{point.date.slice(5).split('-').reverse().join('/')}</Text>
        <Text style={styles.title}>{point.members}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.background, gap: spacing.sm, marginTop: spacing.lg },
  title: { color: colors.text, fontWeight: '600', fontSize: 14 },
  hint: { color: colors.textSecondary, fontSize: 12 },
  selection: { color: colors.accentHover, fontSize: 13 },
  day: { minWidth: 52, minHeight: 44, padding: spacing.sm, marginRight: spacing.sm, borderWidth: 1, borderRadius: radius.sm, borderColor: colors.border, alignItems: 'center' },
  selected: { borderColor: colors.accent },
});
