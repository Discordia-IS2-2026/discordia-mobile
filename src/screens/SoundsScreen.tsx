import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CALL_RING_SECONDS,
  CALL_RINGTONES,
  MESSAGE_SOUNDS,
  clampRingtoneStart,
  formatSoundTime,
  getUserErrorMessage,
  maxRingtoneStart,
  resolveCallRingtone,
  resolveMessageSound,
  useSoundPreferences,
} from '@discordia/core';
import type { SoundKind, SoundOption, SoundPreferences } from '@discordia/core';

import { useNav } from '../navigation';
import { previewSound } from '../sounds/soundPlayer';
import { colors, radius, spacing } from '../theme';

type Playing = { kind: SoundKind; id: string } | null;

/** Tono de llamada (y desde qué segundo suena) y sonido de mensaje, guardados en la cuenta. */
export function SoundsScreen() {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { preferences, save } = useSoundPreferences();

  const [ringtone, setRingtone] = useState<SoundOption>(resolveCallRingtone(preferences).sound);
  const [start, setStart] = useState(resolveCallRingtone(preferences).startSeconds);
  const [messageSound, setMessageSound] = useState<SoundOption>(resolveMessageSound(preferences));
  const [playing, setPlaying] = useState<Playing>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const stopRef = useRef<(() => void) | null>(null);

  // El perfil puede llegar después del primer render: tomar lo guardado.
  const savedKey = `${preferences.call_ringtone}:${preferences.call_ringtone_start}:${preferences.message_sound}`;
  useEffect(() => {
    const current = resolveCallRingtone(preferences);
    setRingtone(current.sound);
    setStart(current.startSeconds);
    setMessageSound(resolveMessageSound(preferences));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  // Salir de la pantalla corta la vista previa.
  useEffect(() => () => stopRef.current?.(), []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      go({ name: 'profile' });
      return true;
    });
    return () => subscription.remove();
  }, [go]);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(null);
  };
  const play = (kind: SoundKind, sound: SoundOption, startSeconds = 0) => {
    stopRef.current = previewSound(kind, sound, {
      startSeconds,
      onEnd: () => setPlaying((current) => (current?.id === sound.id ? null : current)),
    });
    setPlaying({ kind, id: sound.id });
  };
  const isPlaying = (kind: SoundKind, id: string) => playing?.kind === kind && playing.id === id;

  const maxStart = maxRingtoneStart(ringtone);
  const currentStart = clampRingtoneStart(ringtone, start);
  const moveStart = (seconds: number) => {
    const next = clampRingtoneStart(ringtone, seconds);
    setStart(next);
    setNotice(null);
    play('call', ringtone, next);
  };
  const onTrackPress = (event: GestureResponderEvent) => {
    if (trackWidth <= 0 || maxStart === 0) return;
    moveStart((event.nativeEvent.locationX / trackWidth) * maxStart);
  };

  const next: SoundPreferences = {
    call_ringtone: ringtone.id,
    call_ringtone_start: currentStart,
    message_sound: messageSound.id,
  };
  const dirty =
    next.call_ringtone !== preferences.call_ringtone ||
    next.call_ringtone_start !== preferences.call_ringtone_start ||
    next.message_sound !== preferences.message_sound;

  const submit = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await save(next);
      setNotice('Listo: tus sonidos se guardaron en tu cuenta.');
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No se pudieron guardar los sonidos.'));
    } finally {
      setSaving(false);
    }
  };

  const option = (kind: SoundKind, sound: SoundOption, selected: boolean, onChoose: () => void) => (
    <View key={sound.id} style={[styles.option, selected && styles.optionSelected]}>
      <Pressable
        accessibilityLabel={
          isPlaying(kind, sound.id) ? `Detener ${sound.label}` : `Escuchar ${sound.label}`
        }
        accessibilityRole="button"
        hitSlop={6}
        onPress={() =>
          isPlaying(kind, sound.id)
            ? stop()
            : play(kind, sound, kind === 'call' && selected ? currentStart : 0)
        }
        style={styles.play}
      >
        <Text style={styles.playText}>{isPlaying(kind, sound.id) ? '■' : '▶'}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onChoose}
        style={styles.optionText}
      >
        <Text numberOfLines={1} style={styles.optionTitle}>
          {sound.label}
        </Text>
        <Text numberOfLines={1} style={styles.optionSubtitle}>
          {sound.artist}
          {kind === 'call' ? ` · ${formatSoundTime(sound.durationSeconds)}` : ''}
        </Text>
      </Pressable>
      {selected && <Text style={styles.check}>✓</Text>}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Pressable
        accessibilityLabel="Volver al perfil"
        accessibilityRole="button"
        onPress={() => go({ name: 'profile' })}
        style={styles.back}
      >
        <Text style={styles.backText}>‹ Volver al perfil</Text>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Sonidos</Text>
        <Text style={styles.muted}>
          Se guardan en tu cuenta: suenan igual en el celular y en la web.
        </Text>

        <Text style={styles.heading}>Tono de llamada</Text>
        <Text style={styles.muted}>
          Una llamada suena hasta {CALL_RING_SECONDS} segundos: elegí la canción y desde qué parte
          arranca.
        </Text>
        <View style={styles.card}>
          <Text numberOfLines={1} style={styles.optionTitle}>
            {ringtone.label}
          </Text>
          <Text style={styles.optionSubtitle}>
            Suena de {formatSoundTime(currentStart)} a{' '}
            {formatSoundTime(currentStart + CALL_RING_SECONDS)}
          </Text>
          <Pressable
            accessibilityHint="Tocá la barra para elegir desde dónde suena"
            accessibilityLabel="Inicio del tono de llamada"
            accessibilityRole="adjustable"
            accessibilityValue={{ min: 0, max: maxStart, now: currentStart }}
            disabled={maxStart === 0}
            onLayout={(event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width)}
            onPress={onTrackPress}
            style={styles.track}
          >
            <View
              style={[
                styles.trackFill,
                { width: `${maxStart === 0 ? 0 : (currentStart / maxStart) * 100}%` },
              ]}
            />
          </Pressable>
          <View style={styles.trackLabels}>
            <Text style={styles.optionSubtitle}>0:00</Text>
            <Text style={styles.optionSubtitle}>{formatSoundTime(ringtone.durationSeconds)}</Text>
          </View>
          <View style={styles.row}>
            {[-5, 5].map((delta) => (
              <Pressable
                accessibilityLabel={delta < 0 ? 'Cinco segundos antes' : 'Cinco segundos después'}
                accessibilityRole="button"
                key={delta}
                onPress={() => moveStart(currentStart + delta)}
                style={styles.small}
              >
                <Text style={styles.smallText}>{delta < 0 ? '−5 s' : '+5 s'}</Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                isPlaying('call', ringtone.id) ? stop() : play('call', ringtone, currentStart)
              }
              style={[styles.small, styles.grow]}
            >
              <Text style={styles.smallText}>
                {isPlaying('call', ringtone.id) ? 'Detener' : 'Escuchar desde acá'}
              </Text>
            </Pressable>
          </View>
        </View>
        {CALL_RINGTONES.map((sound) =>
          option('call', sound, sound.id === ringtone.id, () => {
            setRingtone(sound);
            setStart(0);
            setNotice(null);
            play('call', sound, 0);
          }),
        )}

        <Text style={styles.heading}>Sonido de mensaje</Text>
        <Text style={styles.muted}>
          Suena con los mensajes directos, las menciones y los canales con notificaciones de todos
          los mensajes, con la app abierta. No suena en la conversación que tenés abierta.
        </Text>
        {MESSAGE_SOUNDS.map((sound) =>
          option('message', sound, sound.id === messageSound.id, () => {
            setMessageSound(sound);
            setNotice(null);
            play('message', sound);
          }),
        )}
      </ScrollView>
      <View style={styles.footer}>
        {(error || notice) && (
          <Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.notice}>
            {error ?? notice}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !dirty || saving }}
          disabled={!dirty || saving}
          onPress={() => void submit()}
          style={[styles.save, (!dirty || saving) && styles.disabled]}
        >
          <Text style={styles.saveText}>{saving ? 'Guardando…' : 'Guardar sonidos'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  back: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg },
  backText: { color: colors.text, fontSize: 15 },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxl },
  title: { fontSize: 24, fontWeight: '800', color: colors.textStrong },
  heading: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: spacing.lg },
  muted: { color: colors.textSecondary, lineHeight: 21 },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  track: {
    height: 28,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  trackFill: { height: '100%', backgroundColor: colors.accent },
  trackLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', gap: spacing.sm },
  small: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flex: 1 },
  smallText: { color: colors.text, fontWeight: '600' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  optionSelected: { borderColor: colors.accent },
  play: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  playText: { color: colors.text, fontSize: 13 },
  optionText: { flex: 1 },
  optionTitle: { color: colors.textStrong, fontSize: 15, fontWeight: '600' },
  optionSubtitle: { color: colors.textTertiary, fontSize: 12 },
  check: { color: colors.accent, fontSize: 18, fontWeight: '700' },
  footer: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  error: { color: colors.danger },
  notice: { color: colors.accentSoft },
  save: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  disabled: { opacity: 0.5 },
  saveText: { color: colors.textStrong, fontWeight: '700', fontSize: 15 },
});
