import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  isPollEnded,
  myPollVotes,
  pollErrorMessage,
  pollPercentages,
  pollTimeLeftLabel,
  pollVoterCount,
  pollVotesLabel,
  pollWinners,
} from '@discordia/core';
import type { Poll } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

/** Re-renderiza cada 30 s para el "Quedan…" y para cerrar la encuesta al vencer. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

interface PollCardProps {
  poll: Poll;
  currentUserId: string | null;
  isAuthor: boolean;
  /** Reemplaza el voto propio; [] lo quita. Sin esto no se vota. */
  onVote?: (answerIds: number[]) => Promise<void>;
  onEnd?: () => Promise<void>;
  /** Ver quién votó cada respuesta. */
  onShowVoters?: () => void;
  /** Motivo por el que no se puede votar (aislamiento temporal). */
  disabledReason?: string | null;
}

/**
 * Encuesta como en Discord (misma lógica que la web): se eligen respuestas y
 * se confirma con "Votar"; después se ven los porcentajes y, al terminar, la ganadora.
 */
export function PollCard({
  poll,
  currentUserId,
  isAuthor,
  onVote,
  onEnd,
  onShowVoters,
  disabledReason = null,
}: PollCardProps) {
  const now = useNow(!poll.endedAt);
  const ended = isPollEnded(poll, now);
  const myVotes = myPollVotes(poll, currentUserId);
  const hasVoted = myVotes.length > 0;
  const [selected, setSelected] = useState<number[]>([]);
  const [peeking, setPeeking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canVote = Boolean(onVote) && !ended && !disabledReason;
  const showResults = ended || hasVoted || peeking || !canVote;
  const percentages = pollPercentages(poll);
  const winners = ended ? pollWinners(poll) : [];
  const voters = pollVoterCount(poll);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setSelected([]);
      setPeeking(false);
    } catch (caught) {
      setError(pollErrorMessage(caught, fallback));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (answerId: number) =>
    setSelected((current) =>
      poll.allowMultiselect
        ? current.includes(answerId)
          ? current.filter((id) => id !== answerId)
          : [...current, answerId]
        : current.includes(answerId)
          ? []
          : [answerId],
    );

  const confirmEnd = () =>
    Alert.alert(
      '¿Finalizar la encuesta?',
      'Nadie más va a poder votar y se van a mostrar los resultados finales.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Finalizar',
          style: 'destructive',
          onPress: () => void run(() => onEnd!(), 'No se pudo finalizar la encuesta.'),
        },
      ],
    );

  const subtitle = ended
    ? 'Resultados finales'
    : showResults
      ? hasVoted
        ? 'Ya votaste'
        : 'Resultados'
      : poll.allowMultiselect
        ? 'Elegí una o más respuestas'
        : 'Elegí una respuesta';
  const status = ended ? 'Encuesta finalizada' : pollTimeLeftLabel(poll, now);

  return (
    <View style={styles.card} testID="poll-card">
      <Text style={styles.question}>{poll.question}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>

      <View style={styles.answers}>
        {poll.answers.map((answer) => {
          const mine = myVotes.includes(answer.answerId);
          const isSelected = selected.includes(answer.answerId);
          const winner = winners.includes(answer.answerId);
          const percentage = percentages[answer.answerId] ?? 0;

          if (!showResults) {
            return (
              <Pressable
                accessibilityLabel={answer.text}
                accessibilityRole={poll.allowMultiselect ? 'checkbox' : 'radio'}
                accessibilityState={{ checked: isSelected, disabled: busy }}
                disabled={busy}
                key={answer.answerId}
                onPress={() => toggle(answer.answerId)}
                style={[styles.answer, isSelected && styles.answerSelected]}
              >
                {answer.emoji && <Text style={styles.emoji}>{answer.emoji}</Text>}
                <Text numberOfLines={2} style={styles.answerText}>
                  {answer.text}
                </Text>
                <View
                  style={[
                    styles.check,
                    poll.allowMultiselect ? styles.checkSquare : styles.checkRound,
                    isSelected && styles.checkOn,
                  ]}
                >
                  {isSelected && <Text style={styles.checkMark}>✓</Text>}
                </View>
              </Pressable>
            );
          }

          return (
            <View
              accessibilityLabel={`${answer.text}: ${answer.voterIds.length} votos, ${percentage}%${mine ? ', tu voto' : ''}${winner ? ', ganadora' : ''}`}
              key={answer.answerId}
              style={[
                styles.answer,
                winner ? styles.answerWinner : mine ? styles.answerMine : null,
              ]}
            >
              <View
                style={[
                  styles.bar,
                  { width: `${percentage}%` },
                  winner ? styles.barWinner : mine ? styles.barMine : null,
                ]}
              />
              {answer.emoji && <Text style={styles.emoji}>{answer.emoji}</Text>}
              <Text numberOfLines={2} style={styles.answerText}>
                {answer.text}
              </Text>
              {winner && <Text style={styles.winnerTag}>Ganadora</Text>}
              {mine && <Text style={styles.mineTag}>✓ Tu voto</Text>}
              <Text style={styles.count}>
                {answer.voterIds.length} · {percentage}%
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          disabled={voters === 0 || !onShowVoters}
          onPress={onShowVoters}
        >
          <Text style={styles.votes}>{pollVotesLabel(voters)}</Text>
        </Pressable>
        {status ? <Text style={styles.status}>· {status}</Text> : null}
      </View>

      <View style={styles.actions}>
        {canVote && !hasVoted && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setPeeking((current) => !current)}
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>{peeking ? 'Volver a votar' : 'Ver resultados'}</Text>
          </Pressable>
        )}
        {canVote && hasVoted && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(() => onVote!([]), 'No se pudo quitar el voto.')}
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Quitar voto</Text>
          </Pressable>
        )}
        {isAuthor && onEnd && !ended && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={confirmEnd}
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Finalizar</Text>
          </Pressable>
        )}
        {canVote && !showResults && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.length === 0 || busy }}
            disabled={selected.length === 0 || busy}
            onPress={() => void run(() => onVote!(selected), 'No se pudo votar.')}
            style={[styles.primary, (selected.length === 0 || busy) && styles.disabled]}
          >
            {busy ? (
              <ActivityIndicator color={colors.textStrong} size="small" />
            ) : (
              <Text style={styles.primaryText}>Votar</Text>
            )}
          </Pressable>
        )}
      </View>

      {disabledReason && !ended && <Text style={styles.hint}>{disabledReason}</Text>}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.panelElevated,
    borderColor: colors.border,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: spacing.xs,
    marginTop: spacing.xs,
    padding: spacing.md,
  },
  question: { color: colors.textStrong, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  subtitle: { color: colors.textMuted, fontSize: 12 },
  answers: { gap: spacing.sm, marginTop: spacing.sm },
  answer: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 44,
    overflow: 'hidden',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  answerSelected: { backgroundColor: 'rgba(124, 92, 252, 0.12)', borderColor: colors.accent },
  answerMine: { borderColor: colors.accent },
  answerWinner: { borderColor: colors.green },
  bar: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    top: 0,
  },
  barMine: { backgroundColor: 'rgba(124, 92, 252, 0.22)' },
  barWinner: { backgroundColor: 'rgba(34, 197, 94, 0.2)' },
  emoji: { fontSize: 18 },
  answerText: { color: colors.text, flex: 1, fontSize: 14, fontWeight: '600' },
  check: {
    alignItems: 'center',
    borderColor: colors.textTertiary,
    borderWidth: 2,
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  checkRound: { borderRadius: 10 },
  checkSquare: { borderRadius: 5 },
  checkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkMark: { color: colors.textStrong, fontSize: 11, fontWeight: '800' },
  winnerTag: { color: colors.green, fontSize: 11, fontWeight: '700' },
  mineTag: { color: colors.accentHover, fontSize: 11, fontWeight: '700' },
  count: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'], fontWeight: '700' },
  footer: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  votes: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  status: { color: colors.textMuted, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' },
  secondary: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  secondaryText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  primary: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    minWidth: 80,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primaryText: { color: colors.textStrong, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  hint: { color: colors.textTertiary, fontSize: 12 },
  error: { color: colors.danger, fontSize: 12 },
});
