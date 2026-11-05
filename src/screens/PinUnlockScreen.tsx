import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PIN_MIN_LENGTH } from '../pin/pinStore';
import { colors, radius, spacing } from '../theme';
import { loginStyles as styles } from './LoginScreen';

/** Tope del campo: el PIN es de al menos 6 dígitos; más de 12 no tiene sentido. */
export const PIN_INPUT_MAX_LENGTH = 12;

const digitsLabel = (count: number) =>
  count === 1 ? '1 dígito ingresado' : `${count} dígitos ingresados`;

/** Un punto por dígito (al menos 6 lugares): cuántos se ingresaron, sin mostrarlos. */
function PinDots({ count }: { count: number }) {
  const slots = Math.max(PIN_MIN_LENGTH, count);
  return (
    <View
      accessibilityLabel={digitsLabel(count)}
      accessibilityLiveRegion="polite"
      accessible
      style={pinStyles.dots}
    >
      {Array.from({ length: slots }, (_, index) => (
        <View key={index} style={[pinStyles.dot, index < count && pinStyles.dotFilled]} />
      ))}
    </View>
  );
}

interface PinUnlockScreenProps {
  pin: string;
  email: string | null;
  error: string | null;
  isBusy: boolean;
  /** El PIN ya se verificó y falló la renovación por la red: el botón reintenta. */
  retrying: boolean;
  onChange: (pin: string) => void;
  onSubmit: () => void;
  onUsePassword: () => void;
}

/** SCRUM-48: entrar con el PIN al abrir la app (mismo estilo que el paso del código 2FA). */
export function PinUnlockScreen({
  pin,
  email,
  error,
  isBusy,
  retrying,
  onChange,
  onSubmit,
  onUsePassword,
}: PinUnlockScreenProps) {
  const insets = useSafeAreaInsets();
  const canSubmit = retrying || pin.length >= PIN_MIN_LENGTH;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[
        styles.container,
        { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      <View style={styles.card}>
        <Text style={styles.eyebrow}>DISCORDIA</Text>
        <Text accessibilityRole="header" style={styles.title}>
          Ingresá tu PIN
        </Text>
        <Text style={styles.description}>
          {email ? `Para entrar como ${email} en este dispositivo.` : 'Para entrar en este dispositivo.'}
        </Text>

        <PinDots count={pin.length} />
        <Text style={styles.label}>PIN</Text>
        <TextInput
          accessibilityLabel="PIN"
          autoComplete="off"
          autoFocus
          editable={!isBusy && !retrying}
          keyboardType="number-pad"
          maxLength={PIN_INPUT_MAX_LENGTH}
          onChangeText={(value) => onChange(value.replace(/\D/g, '').slice(0, PIN_INPUT_MAX_LENGTH))}
          onSubmitEditing={() => canSubmit && onSubmit()}
          placeholder="••••••"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          style={[styles.input, styles.codeInput]}
          textContentType="none"
          value={pin}
        />

        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {isBusy && (
          <Text accessibilityLiveRegion="polite" style={pinStyles.status}>
            {retrying ? 'Conectando…' : 'Verificando…'}
          </Text>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isBusy || !canSubmit, busy: isBusy }}
          disabled={isBusy || !canSubmit}
          onPress={onSubmit}
          style={({ pressed }) => [
            styles.primaryButton,
            (isBusy || !canSubmit) && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          {isBusy ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.primaryButtonText}>{retrying ? 'Reintentar' : 'Entrar'}</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.spacer}>
        <Pressable accessibilityRole="button" disabled={isBusy} onPress={onUsePassword}>
          <Text style={styles.link}>Entrar con email y contraseña</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const minutesLabel = (ms: number) => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
};

interface PinLockedScreenProps {
  lockedUntil: number;
  now: () => number;
  /** Pasado el bloqueo: vuelve el teclado con 5 intentos nuevos. */
  onExpired: () => void;
  onUsePassword: () => void;
}

/** CA3: al reabrir la app durante el bloqueo, cuánto falta y el login completo. */
export function PinLockedScreen({ lockedUntil, now, onExpired, onUsePassword }: PinLockedScreenProps) {
  const insets = useSafeAreaInsets();
  const [remaining, setRemaining] = useState(() => lockedUntil - now());

  useEffect(() => {
    const tick = () => {
      const left = lockedUntil - now();
      if (left <= 0) onExpired();
      else setRemaining(left);
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil, now, onExpired]);

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      <View style={styles.card}>
        <Text style={styles.eyebrow}>DISCORDIA</Text>
        <Text accessibilityRole="header" style={styles.title}>
          PIN bloqueado
        </Text>
        <Text accessibilityRole="alert" style={styles.description}>
          Ingresaste mal el PIN demasiadas veces. Podés volver a usar el PIN en{' '}
          {minutesLabel(remaining)}.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onUsePassword}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>Entrar con email y contraseña</Text>
        </Pressable>
      </View>
    </View>
  );
}

const pinStyles = StyleSheet.create({
  status: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: spacing.sm,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.borderStrong,
  },
  dotFilled: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
});
