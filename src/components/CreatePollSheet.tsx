import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  buildPollInput,
  DEFAULT_POLL_DURATION,
  POLL_ANSWER_MAX,
  POLL_DURATIONS_HOURS,
  POLL_MAX_ANSWERS,
  POLL_MIN_ANSWERS,
  POLL_QUESTION_MAX,
  pollDurationLabel,
  pollErrorMessage,
} from '@discordia/core';
import type { CreatePollInput, PollDurationHours } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { EmojiPicker } from './EmojiPicker';

interface DraftAnswer {
  key: number;
  text: string;
  emoji: string | null;
}

let nextKey = 0;
const emptyAnswer = (): DraftAnswer => ({ key: nextKey++, text: '', emoji: null });
const freshAnswers = () => Array.from({ length: POLL_MIN_ANSWERS }, emptyAnswer);

interface CreatePollSheetProps {
  visible: boolean;
  recentEmojis: string[];
  onClose: () => void;
  onCreate: (input: CreatePollInput) => Promise<void>;
}

/** "Crear encuesta" como en Discord: pregunta, 2 a 10 respuestas, duración y selección múltiple. */
export function CreatePollSheet({ visible, recentEmojis, onClose, onCreate }: CreatePollSheetProps) {
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<DraftAnswer[]>(freshAnswers);
  const [durationHours, setDurationHours] = useState<PollDurationHours>(DEFAULT_POLL_DURATION);
  const [allowMultiselect, setAllowMultiselect] = useState(false);
  const [emojiFor, setEmojiFor] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cada apertura arranca un formulario nuevo.
  useEffect(() => {
    if (!visible) return;
    setQuestion('');
    setAnswers(freshAnswers());
    setDurationHours(DEFAULT_POLL_DURATION);
    setAllowMultiselect(false);
    setError(null);
    setSubmitting(false);
  }, [visible]);

  const built = buildPollInput({ question, answers, allowMultiselect, durationHours });
  const updateAnswer = (key: number, patch: Partial<DraftAnswer>) =>
    setAnswers((current) =>
      current.map((answer) => (answer.key === key ? { ...answer, ...patch } : answer)),
    );

  const close = () => {
    if (!submitting) onClose();
  };

  const submit = async () => {
    if (!built.input) {
      setError(built.error);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(built.input);
      setSubmitting(false);
      onClose();
    } catch (caught) {
      setError(pollErrorMessage(caught, 'No se pudo crear la encuesta.'));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={close}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable accessibilityLabel="Cancelar" onPress={close} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              Crear encuesta
            </Text>
            <Pressable accessibilityLabel="Cerrar" accessibilityRole="button" onPress={close}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>PREGUNTA</Text>
            <TextInput
              accessibilityLabel="Pregunta"
              autoFocus
              editable={!submitting}
              maxLength={POLL_QUESTION_MAX}
              onChangeText={setQuestion}
              placeholder="¿Qué querés preguntar?"
              placeholderTextColor={colors.textTertiary}
              style={styles.input}
              value={question}
            />
            <Text style={styles.counter}>
              {question.length}/{POLL_QUESTION_MAX}
            </Text>

            <Text style={styles.label}>RESPUESTAS</Text>
            {answers.map((answer, index) => (
              <View key={answer.key} style={styles.answerRow}>
                <Pressable
                  accessibilityLabel={
                    answer.emoji
                      ? `Quitar emoji de la respuesta ${index + 1}`
                      : `Agregar emoji a la respuesta ${index + 1}`
                  }
                  accessibilityRole="button"
                  onPress={() =>
                    answer.emoji
                      ? updateAnswer(answer.key, { emoji: null })
                      : setEmojiFor(answer.key)
                  }
                  style={styles.emojiButton}
                >
                  <Text style={styles.emoji}>{answer.emoji ?? '☺'}</Text>
                </Pressable>
                <TextInput
                  accessibilityLabel={`Respuesta ${index + 1}`}
                  editable={!submitting}
                  maxLength={POLL_ANSWER_MAX}
                  onChangeText={(text) => updateAnswer(answer.key, { text })}
                  placeholder="Escribí una respuesta"
                  placeholderTextColor={colors.textTertiary}
                  style={[styles.input, styles.answerInput]}
                  value={answer.text}
                />
                {answers.length > POLL_MIN_ANSWERS && (
                  <Pressable
                    accessibilityLabel={`Quitar la respuesta ${index + 1}`}
                    accessibilityRole="button"
                    onPress={() =>
                      setAnswers((current) => current.filter((item) => item.key !== answer.key))
                    }
                    style={styles.removeButton}
                  >
                    <Text style={styles.close}>✕</Text>
                  </Pressable>
                )}
              </View>
            ))}
            {answers.length < POLL_MAX_ANSWERS && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setAnswers((current) => [...current, emptyAnswer()])}
                style={styles.addAnswer}
              >
                <Text style={styles.addAnswerText}>＋ Agregar otra respuesta</Text>
              </Pressable>
            )}

            <Text style={styles.label}>DURACIÓN</Text>
            <View style={styles.durations}>
              {POLL_DURATIONS_HOURS.map((hours) => (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: hours === durationHours }}
                  key={hours}
                  onPress={() => setDurationHours(hours)}
                  style={[styles.chip, hours === durationHours && styles.chipOn]}
                >
                  <Text style={[styles.chipText, hours === durationHours && styles.chipTextOn]}>
                    {pollDurationLabel(hours)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Permitir varias respuestas</Text>
              <Switch
                accessibilityLabel="Permitir varias respuestas"
                onValueChange={setAllowMultiselect}
                thumbColor={colors.textStrong}
                trackColor={{ false: colors.borderStrong, true: colors.accent }}
                value={allowMultiselect}
              />
            </View>

            {error && (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={close} style={styles.button}>
              <Text style={styles.cancel}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !built.input || submitting }}
              disabled={!built.input || submitting}
              onPress={() => void submit()}
              style={[styles.button, styles.primary, (!built.input || submitting) && styles.disabled]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.textStrong} size="small" />
              ) : (
                <Text style={styles.publish}>Publicar</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      <EmojiPicker
        onClose={() => setEmojiFor(null)}
        onSelect={(emoji) => {
          if (emojiFor !== null) updateAnswer(emojiFor, { emoji });
          setEmojiFor(null);
        }}
        recentEmojis={recentEmojis}
        visible={emojiFor !== null}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.6)', flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '92%',
  },
  header: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.lg,
  },
  title: { color: colors.textStrong, fontSize: 18, fontWeight: '700' },
  close: { color: colors.textSecondary, fontSize: 16, padding: spacing.xs },
  body: { gap: spacing.sm, padding: spacing.lg },
  label: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginTop: spacing.sm },
  input: {
    backgroundColor: colors.input,
    borderColor: colors.border,
    borderRadius: radius.md,
    borderWidth: 1,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  counter: { alignSelf: 'flex-end', color: colors.textTertiary, fontSize: 11 },
  answerRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  answerInput: { flex: 1 },
  emojiButton: {
    alignItems: 'center',
    backgroundColor: colors.input,
    borderRadius: radius.md,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  emoji: { color: colors.textSecondary, fontSize: 18 },
  removeButton: { padding: spacing.xs },
  addAnswer: { alignSelf: 'flex-start', paddingVertical: spacing.xs },
  addAnswerText: { color: colors.accentHover, fontSize: 14, fontWeight: '600' },
  durations: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderColor: colors.border,
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  chipOn: { backgroundColor: 'rgba(124, 92, 252, 0.15)', borderColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 13 },
  chipTextOn: { color: colors.textStrong, fontWeight: '600' },
  switchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  switchLabel: { color: colors.text, fontSize: 14 },
  error: { color: colors.danger, fontSize: 13 },
  actions: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  button: {
    alignItems: 'center',
    borderRadius: radius.md,
    justifyContent: 'center',
    minWidth: 96,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
  cancel: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  publish: { color: colors.textStrong, fontSize: 14, fontWeight: '700' },
});
