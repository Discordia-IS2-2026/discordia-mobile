import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useUserProfiles } from '@discordia/core';
import type { Poll } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { Avatar } from './Avatar';

interface PollVotersSheetProps {
  poll: Poll | null;
  onClose: () => void;
}

/** "Quién votó qué": una pestaña por respuesta, como en Discord. */
export function PollVotersSheet({ poll, onClose }: PollVotersSheetProps) {
  const [answerId, setAnswerId] = useState(1);
  useEffect(() => {
    if (poll) setAnswerId(poll.answers.find((answer) => answer.voterIds.length > 0)?.answerId ?? 1);
    // Solo al abrir: los votos en vivo no cambian la pestaña elegida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll?.question]);
  const voterIds = useMemo(
    () => [...new Set(poll?.answers.flatMap((answer) => answer.voterIds) ?? [])],
    [poll],
  );
  const profiles = useUserProfiles(voterIds);
  const current = poll?.answers.find((answer) => answer.answerId === answerId) ?? poll?.answers[0];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={poll !== null}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Cerrar" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.header}>
            <Text numberOfLines={2} style={styles.title}>
              {poll?.question}
            </Text>
            <Pressable accessibilityLabel="Cerrar" accessibilityRole="button" onPress={onClose}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.tabs} horizontal showsHorizontalScrollIndicator={false}>
            {poll?.answers.map((answer) => (
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: answer.answerId === current?.answerId }}
                key={answer.answerId}
                onPress={() => setAnswerId(answer.answerId)}
                style={[styles.tab, answer.answerId === current?.answerId && styles.tabOn]}
              >
                <Text numberOfLines={1} style={styles.tabText}>
                  {answer.emoji ? `${answer.emoji} ` : ''}
                  {answer.text} · {answer.voterIds.length}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <ScrollView contentContainerStyle={styles.list}>
            {current && current.voterIds.length === 0 && (
              <Text style={styles.empty}>Nadie votó esta respuesta.</Text>
            )}
            {current?.voterIds.map((voterId) => {
              const name = profiles[voterId]?.name?.trim() || 'Usuario desconocido';
              return (
                <View key={voterId} style={styles.voter}>
                  <Avatar
                    id={voterId}
                    name={name}
                    size={32}
                    uri={profiles[voterId]?.avatar_url ?? null}
                  />
                  <Text numberOfLines={1} style={styles.voterName}>
                    {name}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.6)', flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '75%',
    minHeight: 320,
    paddingBottom: spacing.xl,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    padding: spacing.lg,
  },
  title: { color: colors.textStrong, flex: 1, fontSize: 16, fontWeight: '700' },
  close: { color: colors.textSecondary, fontSize: 16, padding: spacing.xs },
  tabs: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  tab: {
    borderColor: colors.border,
    borderRadius: radius.full,
    borderWidth: 1,
    maxWidth: 220,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  tabOn: { backgroundColor: 'rgba(124, 92, 252, 0.15)', borderColor: colors.accent },
  tabText: { color: colors.text, fontSize: 13 },
  list: { gap: spacing.sm, padding: spacing.lg },
  empty: { color: colors.textTertiary, fontSize: 14, textAlign: 'center' },
  voter: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  voterName: { color: colors.text, flex: 1, fontSize: 14, fontWeight: '600' },
});
