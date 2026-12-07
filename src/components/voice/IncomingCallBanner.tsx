import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { resolveCallRingtone, useSoundPreferences } from '@discordia/core';

import { playRingtone } from '../../sounds/soundPlayer';
import { Avatar } from '../Avatar';
import { PhoneIcon, PhoneOffIcon } from '../icons';
import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';

// Vibra 0,6 s y pausa 1,2 s, en bucle, mientras suena el tono elegido.
const RING_PATTERN = [0, 600, 1200];

/**
 * Aviso de llamada privada entrante, sobre toda la app (CA1): quien llama, y Atender / Rechazar.
 * Suena el tono elegido en Sonidos (desde el segundo elegido) y vibra mientras esta abierto. Se cierra al atender, rechazar, o cuando el servidor avisa que la
 * llamada termino (la cortaron, no atendi a tiempo, o la atendi desde otro dispositivo).
 */
export function IncomingCallBanner() {
  const { incomingCall, acceptCall, rejectCall } = useVoice();
  const insets = useSafeAreaInsets();
  const callId = incomingCall?.id;
  const { preferences } = useSoundPreferences();
  const { sound, startSeconds } = resolveCallRingtone(preferences);

  useEffect(() => {
    if (!callId) return;
    Vibration.vibrate(RING_PATTERN, true);
    const stopRingtone = playRingtone(sound, startSeconds);
    return () => {
      Vibration.cancel();
      stopRingtone();
    };
    // Cambiar el tono en medio de una llamada no la vuelve a hacer sonar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callId]);

  if (!incomingCall) return null;
  const { caller } = incomingCall;

  return (
    <View
      accessibilityLabel={`Llamada entrante de ${caller.name}`}
      accessibilityLiveRegion="assertive"
      style={[styles.banner, { top: insets.top + spacing.sm }]}
    >
      <Avatar id={caller.id} name={caller.name} size={40} uri={caller.avatarUrl} />
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.name}>
          {caller.name}
        </Text>
        <Text style={styles.hint}>Llamada de voz entrante…</Text>
      </View>
      <Pressable
        accessibilityLabel={`Rechazar la llamada de ${caller.name}`}
        accessibilityRole="button"
        hitSlop={6}
        onPress={() => void rejectCall()}
        style={[styles.button, styles.reject]}
      >
        <PhoneOffIcon color={colors.textStrong} />
      </Pressable>
      <Pressable
        accessibilityLabel={`Atender la llamada de ${caller.name}`}
        accessibilityRole="button"
        hitSlop={6}
        onPress={() => void acceptCall()}
        style={[styles.button, styles.accept]}
      >
        <PhoneIcon color={colors.textStrong} size={20} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 100,
    elevation: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.panelElevated,
  },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.textStrong, fontSize: 15, fontWeight: '800' },
  hint: { color: colors.textMuted, fontSize: 12 },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  reject: { backgroundColor: colors.danger },
  accept: { backgroundColor: colors.green },
});
