import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApiError,
  authApi,
  googleAuthErrorMessage,
  isMfaChallenge,
  useAuth,
  useUsernameAvailability,
} from '@discordia/core';
import type { GoogleUsernameRequired, UsernameAvailabilityState } from '@discordia/core';

import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

const TITLE_WORDS = '¿Cuál será tu nombre de usuario?'.split(' ');
// Tiempo de la animación de bienvenida antes de entrar a la app.
const CELEBRATION_MS = 900;
const CONFETTI_COLORS = ['#7c5cfc', '#ec4899', '#22c55e', '#f59e0b', '#38bdf8', '#a855f7'];
const CONFETTI = Array.from({ length: 14 }, (_, index) => index);

/** CA1: después del primer login con Google se elige el nombre y recién ahí se crea la cuenta. */
export function ChooseUsernameScreen({ signup }: { signup: GoogleUsernameRequired }) {
  const { login } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(signup.suggested_name);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const availability = useUsernameAvailability(signup.signup_token, name);
  const reduceMotion = useReduceMotion();

  const shown: UsernameAvailabilityState = error ? 'taken' : availability;
  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && availability !== 'taken' && !isSubmitting && !celebrating;

  // Entrada escalonada: avatar, título palabra por palabra, subtítulo y formulario.
  const avatarIn = useRef(new Animated.Value(0)).current;
  const words = useRef(TITLE_WORDS.map(() => new Animated.Value(0))).current;
  const restIn = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion === null) return;
    if (reduceMotion) {
      [avatarIn, restIn, ...words].forEach((value) => value.setValue(1));
      return;
    }

    Animated.sequence([
      Animated.spring(avatarIn, { toValue: 1, friction: 5, tension: 70, useNativeDriver: true }),
      Animated.stagger(
        80,
        words.map((value) =>
          Animated.timing(value, { toValue: 1, duration: 380, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
        ),
      ),
      Animated.timing(restIn, { toValue: 1, duration: 420, useNativeDriver: true }),
    ]).start();

    const ringLoop = Animated.loop(
      Animated.timing(ring, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    const driftLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 9000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    ringLoop.start();
    driftLoop.start();
    return () => {
      ringLoop.stop();
      driftLoop.stop();
    };
  }, [reduceMotion, avatarIn, restIn, words, ring, drift]);

  // Sacudida cuando el nombre está en uso.
  useEffect(() => {
    if (shown !== 'taken' || reduceMotion) return;
    shake.setValue(0);
    Animated.timing(shake, { toValue: 1, duration: 360, easing: Easing.linear, useNativeDriver: true }).start();
  }, [shown, reduceMotion, shake]);

  async function handleSubmit() {
    if (!canSubmit) return;

    setError(null);
    setIsSubmitting(true);
    try {
      const response = await authApi.googleComplete({ signup_token: signup.signup_token, name: trimmed });
      if (isMfaChallenge(response)) {
        // La cuenta ya existía y tiene 2FA: no hay sesión ni cuenta nueva que celebrar.
        go({ name: 'login', mfaToken: response.mfa_token });
        return;
      }
      setCelebrating(true);
      if (!reduceMotion) {
        Animated.timing(burst, { toValue: 1, duration: 850, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      }
      setTimeout(
        () => {
          login(response);
          go({ name: 'home' });
        },
        reduceMotion ? 0 : CELEBRATION_MS,
      );
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError('Ese nombre ya está en uso. Probá con otro.');
      } else if (caught instanceof ApiError && caught.status === 401) {
        setExpired(true);
      } else {
        setError(googleAuthErrorMessage(caught));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const fadeUp = (value: Animated.Value, distance = 14) => ({
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  });

  const initial = (trimmed || signup.email).charAt(0).toUpperCase();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.blob,
          styles.blobViolet,
          { transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 60] }) }] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.blob,
          styles.blobPink,
          { transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, -70] }) }] },
        ]}
      />

      <Animated.View style={[styles.card, celebrating && styles.cardCelebrating]}>
        <View style={styles.avatarWrap}>
          <Animated.View
            style={[
              styles.ring,
              {
                opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
                transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.avatar,
              {
                opacity: avatarIn,
                transform: [
                  { scale: avatarIn.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                  { rotate: avatarIn.interpolate({ inputRange: [0, 1], outputRange: ['-12deg', '0deg'] }) },
                ],
              },
            ]}
          >
            {signup.avatar_url ? (
              <Image source={{ uri: signup.avatar_url }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarInitial}>{initial}</Text>
            )}
          </Animated.View>
          {celebrating &&
            CONFETTI.map((index) => {
              const angle = (index / CONFETTI.length) * 2 * Math.PI;
              return (
                <Animated.View
                  key={index}
                  pointerEvents="none"
                  style={[
                    styles.confetti,
                    {
                      backgroundColor: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
                      opacity: burst.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
                      transform: [
                        { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * 90] }) },
                        { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * 90] }) },
                        { rotate: burst.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '220deg'] }) },
                      ],
                    },
                  ]}
                />
              );
            })}
        </View>

        <Animated.Text style={[styles.eyebrow, { opacity: avatarIn }]}>BIENVENIDA A DISCORDIA</Animated.Text>
        <View accessibilityLabel={TITLE_WORDS.join(' ')} accessibilityRole="header" accessible style={styles.titleRow}>
          {TITLE_WORDS.map((word, index) => (
            <Animated.Text key={index} style={[styles.title, fadeUp(words[index])]}>
              {word}{' '}
            </Animated.Text>
          ))}
        </View>

        <Animated.View style={fadeUp(restIn, 10)}>
          <Text style={styles.subtitle}>
            Entraste con <Text style={styles.subtitleStrong}>{signup.email}</Text>. Elegí cómo te van a ver los demás;
            podés cambiarlo después desde tu perfil.
          </Text>

          {expired ? (
            <View accessibilityRole="alert" style={styles.expired}>
              <Text style={styles.expiredText}>Pasó demasiado tiempo y la sesión con Google venció.</Text>
              <Text style={styles.link} onPress={() => go({ name: 'login' })}>
                Volver a iniciar sesión
              </Text>
            </View>
          ) : (
            <>
              <Animated.View
                style={[
                  styles.inputWrap,
                  shown === 'available' && styles.inputAvailable,
                  shown === 'taken' && styles.inputTaken,
                  {
                    transform: [
                      {
                        translateX: shake.interpolate({
                          inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1],
                          outputRange: [0, -6, 6, -6, 6, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Text style={styles.at}>@</Text>
                <TextInput
                  accessibilityLabel="Nombre de usuario"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                  editable={!celebrating}
                  maxLength={255}
                  onChangeText={(value) => {
                    setName(value);
                    setError(null);
                  }}
                  onSubmitEditing={handleSubmit}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  value={name}
                />
                <StatusIcon state={shown} />
              </Animated.View>

              <Text
                accessibilityLiveRegion="polite"
                style={[
                  styles.status,
                  shown === 'available' && styles.statusAvailable,
                  shown === 'taken' && styles.statusTaken,
                ]}
              >
                {error ?? statusText(availability)}
              </Text>

              <Pressable
                accessibilityRole="button"
                disabled={!canSubmit}
                onPress={handleSubmit}
                style={({ pressed }) => [
                  styles.submit,
                  !canSubmit && !celebrating && styles.submitDisabled,
                  pressed && styles.submitPressed,
                ]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.submitText}>{celebrating ? '¡Listo!' : 'Entrar a Discordia'}</Text>
                )}
              </Pressable>
            </>
          )}
        </Animated.View>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

function StatusIcon({ state }: { state: UsernameAvailabilityState }) {
  if (state === 'checking') return <ActivityIndicator color={colors.accent} size="small" />;
  if (state === 'available') {
    return (
      <View style={[styles.statusIcon, { backgroundColor: colors.green }]}>
        <Text style={styles.statusIconText}>✓</Text>
      </View>
    );
  }
  if (state === 'taken') {
    return (
      <View style={[styles.statusIcon, { backgroundColor: colors.danger }]}>
        <Text style={styles.statusIconText}>✕</Text>
      </View>
    );
  }
  return null;
}

function statusText(availability: UsernameAvailabilityState): string {
  switch (availability) {
    case 'checking':
      return 'Buscando...';
    case 'available':
      return '¡Está libre!';
    case 'taken':
      return 'Ese nombre ya está en uso.';
    case 'error':
      return 'No pudimos comprobarlo, pero podés intentar igual.';
    default:
      return 'Escribí un nombre para empezar.';
  }
}

/** null mientras se consulta la preferencia del sistema. */
function useReduceMotion(): boolean | null {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => mounted && setReduceMotion(enabled))
      .catch(() => mounted && setReduceMotion(false));
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reduceMotion;
}

const AVATAR = 84;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    overflow: 'hidden',
  },
  blob: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
    opacity: 0.22,
  },
  blobViolet: {
    top: -120,
    left: -120,
    backgroundColor: colors.accent,
  },
  blobPink: {
    bottom: -140,
    right: -130,
    backgroundColor: colors.accentPink,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.xl,
    padding: spacing.xl,
    backgroundColor: 'rgba(27, 27, 32, 0.92)',
    alignItems: 'center',
  },
  cardCelebrating: {
    borderColor: colors.accent,
  },
  avatarWrap: {
    width: AVATAR + 12,
    height: AVATAR + 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  ring: {
    position: 'absolute',
    width: AVATAR + 12,
    height: AVATAR + 12,
    borderRadius: (AVATAR + 12) / 2,
    borderWidth: 2,
    borderColor: colors.accentHover,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    padding: 3,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: AVATAR - 6,
    height: AVATAR - 6,
    borderRadius: (AVATAR - 6) / 2,
  },
  avatarInitial: {
    color: '#fff',
    fontSize: 32,
    fontWeight: '800',
  },
  confetti: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  eyebrow: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  title: {
    color: colors.textStrong,
    fontSize: 24,
    fontWeight: '800',
    lineHeight: 30,
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  subtitleStrong: {
    color: colors.text,
    fontWeight: '700',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.input,
  },
  inputAvailable: {
    borderColor: colors.green,
  },
  inputTaken: {
    borderColor: colors.danger,
  },
  at: {
    color: colors.textTertiary,
    fontSize: 18,
    fontWeight: '700',
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: spacing.md,
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  statusIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusIconText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '900',
  },
  status: {
    minHeight: 18,
    marginTop: spacing.sm,
    color: colors.textMuted,
    fontSize: 12,
  },
  statusAvailable: {
    color: colors.green,
  },
  statusTaken: {
    color: '#f08d91',
  },
  submit: {
    marginTop: spacing.lg,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  submitDisabled: {
    opacity: 0.5,
  },
  submitPressed: {
    backgroundColor: colors.accentHover,
  },
  submitText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  expired: {
    gap: spacing.sm,
    alignItems: 'center',
  },
  expiredText: {
    color: '#f08d91',
    fontSize: 13,
    textAlign: 'center',
  },
  link: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
});
