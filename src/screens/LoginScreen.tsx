import { PasswordInput } from '../components/PasswordInput';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ApiError,
  classifyTwoFactorLoginError,
  looksLikeRecoveryCode,
  useTwoFactorLogin,
} from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GoogleSignInSection } from '../components/GoogleSignInSection';
import { useNav } from '../navigation';
import { useLoginNotice } from '../pin/loginNotice';
import { colors, radius, spacing } from '../theme';
import {
  INVALID_MFA_CODE_MESSAGE,
  MFA_TOKEN_INVALID_MESSAGE,
  MFA_UNAVAILABLE_MESSAGE,
  retryAfterMessage,
} from '../twoFactor';

type CodeMode = 'totp' | 'recovery';

interface CodeError {
  message: string;
  // 503 o red: el mismo código puede servir si se reintenta.
  canRetry: boolean;
}

const TOTP_LENGTH = 6;
const RECOVERY_CODE_MAX_LENGTH = 19; // XXXX-XXXX-XXXX-XXXX

export function LoginScreen() {
  const { signIn, completeMfaLogin } = useTwoFactorLogin();
  const { go, route } = useNav();
  const insets = useSafeAreaInsets();
  // El login con Google pidió el 2FA, desde esta pantalla o desde otra.
  const routeMfaToken = route.name === 'login' ? route.mfaToken : undefined;
  // Por qué se llegó acá desde la pantalla del PIN (sesión vencida, intentos, etc.).
  const pinNotice = useLoginNotice();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const passwordRef = useRef<TextInput>(null);
  // Segundo paso: existe mientras haya un mfa_token sin usar.
  const [mfaToken, setMfaToken] = useState<string | null>(routeMfaToken ?? null);
  const [codeMode, setCodeMode] = useState<CodeMode>('totp');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<CodeError | null>(null);

  function startCodeStep(token: string) {
    setError(null);
    setPassword('');
    setCode('');
    setCodeMode('totp');
    setCodeError(null);
    setMfaToken(token);
    AccessibilityInfo.announceForAccessibility('Verificación en dos pasos');
  }

  // El token sale de la ruta apenas se usa: volver al login no reabre el paso del código.
  useEffect(() => {
    if (!routeMfaToken) return;
    startCodeStep(routeMfaToken);
    go({ name: 'login' });
  }, [routeMfaToken, go]);

  // Botón atrás de Android en el paso del código: vuelve al email y la contraseña.
  useEffect(() => {
    if (!mfaToken) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isSubmitting) backToCredentials();
      return true;
    });
    return () => subscription.remove();
  }, [mfaToken, isSubmitting]);

  async function handleSubmit() {
    if (!email.trim() || !password || isSubmitting) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const result = await signIn({ email: email.trim(), password });
      if (result.status === 'mfa_required') {
        startCodeStep(result.mfaToken);
        return;
      }
      go({ name: 'home' });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No pudimos iniciar sesión.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function backToCredentials(message: string | null = null) {
    setMfaToken(null);
    setCode('');
    setCodeError(null);
    setError(message);
  }

  async function verifyCode() {
    if (!mfaToken || isSubmitting) return;
    setCodeError(null);
    setIsSubmitting(true);

    try {
      await completeMfaLogin(mfaToken, code.trim());
      go({ name: 'home' });
    } catch (caught) {
      const failure = classifyTwoFactorLoginError(caught);
      switch (failure.kind) {
        case 'invalid-code':
          setCodeError({ message: INVALID_MFA_CODE_MESSAGE, canRetry: false });
          break;
        case 'mfa-token-invalid':
          backToCredentials(MFA_TOKEN_INVALID_MESSAGE);
          break;
        case 'too-many-attempts':
          setCodeError({ message: retryAfterMessage(failure.retryAfterSeconds), canRetry: false });
          break;
        case 'account-suspended':
          setCodeError({ message: failure.message, canRetry: false });
          break;
        case 'unavailable':
          setCodeError({ message: MFA_UNAVAILABLE_MESSAGE, canRetry: true });
          break;
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function changeCode(value: string) {
    setCode(value);
    setCodeError(null);
  }

  function switchCodeMode(mode: CodeMode) {
    setCodeMode(mode);
    setCode('');
    setCodeError(null);
  }

  if (mfaToken) {
    const isTotp = codeMode === 'totp';
    const isCodeComplete = isTotp ? code.length === TOTP_LENGTH : looksLikeRecoveryCode(code);
    const submit = codeError?.canRetry ? verifyCode : isCodeComplete ? verifyCode : undefined;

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
            Verificación en dos pasos
          </Text>
          <Text style={styles.description}>
            {isTotp
              ? 'Ingresá el código de 6 dígitos que muestra tu app autenticadora.'
              : 'Ingresá uno de los códigos de recuperación que guardaste al activar la verificación.'}
          </Text>

          {isTotp ? (
            <>
              <Text style={styles.label}>Código de verificación</Text>
              <TextInput
                accessibilityLabel="Código de verificación"
                autoComplete="one-time-code"
                autoFocus
                editable={!isSubmitting}
                key="totp"
                keyboardType="number-pad"
                maxLength={TOTP_LENGTH}
                onChangeText={(value) =>
                  changeCode(value.replace(/\D/g, '').slice(0, TOTP_LENGTH))
                }
                onSubmitEditing={() => void submit?.()}
                placeholder="123456"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, styles.codeInput]}
                textContentType="oneTimeCode"
                value={code}
              />
            </>
          ) : (
            <>
              <Text style={styles.label}>Código de recuperación</Text>
              <TextInput
                accessibilityLabel="Código de recuperación"
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect={false}
                autoFocus
                editable={!isSubmitting}
                key="recovery"
                maxLength={RECOVERY_CODE_MAX_LENGTH}
                onChangeText={(value) => changeCode(value.toUpperCase())}
                onSubmitEditing={() => void submit?.()}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, styles.codeInput]}
                value={code}
              />
            </>
          )}

          <Pressable
            accessibilityRole="button"
            disabled={isSubmitting}
            onPress={() => switchCodeMode(isTotp ? 'recovery' : 'totp')}
            style={styles.linkButton}
          >
            <Text style={styles.link}>
              {isTotp ? 'Usar un código de recuperación' : 'Volver a usar la app autenticadora'}
            </Text>
          </Pressable>

          {codeError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {codeError.message}
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: isSubmitting || !submit, busy: isSubmitting }}
            disabled={isSubmitting || !submit}
            onPress={() => void submit?.()}
            style={({ pressed }) => [
              styles.primaryButton,
              (isSubmitting || !submit) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.primaryButtonText}>
                {codeError?.canRetry ? 'Reintentar' : 'Verificar'}
              </Text>
            )}
          </Pressable>
        </View>

        <View style={styles.spacer}>
          <Pressable
            accessibilityRole="button"
            disabled={isSubmitting}
            onPress={() => backToCredentials()}
          >
            <Text style={styles.link}>Volver al inicio de sesión</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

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
        <Text style={styles.title}>Volver a entrar</Text>
        {pinNotice && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {pinNotice}
          </Text>
        )}

        <Text style={styles.label}>Correo electrónico</Text>
        <TextInput
          accessibilityLabel="Correo electrónico"
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          enterKeyHint="next"
          keyboardType="email-address"
          onChangeText={setEmail}
          onSubmitEditing={() => passwordRef.current?.focus()}
          placeholder="vos@ejemplo.com"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          value={email}
        />

        <Text style={styles.label}>Contraseña</Text>
        <PasswordInput
          accessibilityLabel="Contraseña"
          autoComplete="current-password"
          textContentType="password"
          autoCapitalize="none"
          onChangeText={setPassword}
          onSubmitEditing={handleSubmit}
          placeholder="••••••••"
          placeholderTextColor={colors.textMuted}
          ref={passwordRef}
          style={styles.input}
          value={password}
        />

        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: isSubmitting }}
          disabled={isSubmitting}
          onPress={handleSubmit}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.primaryButtonText}>Entrar</Text>
          )}
        </Pressable>

        <GoogleSignInSection />
      </View>

      <View style={styles.spacer}>
        <Text style={styles.help}>
          ¿No tenes cuenta?{' '}
          <Text style={styles.link} onPress={() => go({ name: 'register' })}>
            Registrate
          </Text>
        </Text>
        <Text style={styles.help}>
          ¿Olvidaste tu contraseña?{' '}
          <Text style={styles.link} onPress={() => go({ name: 'forgot' })}>
            Recupérala
          </Text>
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  eyebrow: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  title: {
    color: colors.textStrong,
    fontSize: 24,
    fontWeight: '800',
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  description: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginTop: -spacing.sm,
  },
  codeInput: {
    fontSize: 18,
    letterSpacing: 2,
  },
  linkButton: {
    alignSelf: 'flex-start',
    marginTop: spacing.md,
    paddingVertical: spacing.xs,
  },
  disabled: {
    opacity: 0.55,
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
    marginTop: spacing.sm,
  },
  primaryButton: {
    marginTop: spacing.xl,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  pressed: {
    backgroundColor: colors.accentHover,
  },
  spacer: {
    marginTop: spacing.xl,
    paddingHorizontal: spacing.lg,
    maxWidth: 440,
    alignItems: 'center',
    gap: spacing.sm,
  },
  help: {
    color: colors.textMuted,
    fontSize: 13,
  },
  link: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  // Aviso de la pantalla del PIN, con los colores de aviso de Seguridad.
  notice: {
    borderWidth: 1,
    borderColor: '#6b5a2e',
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    color: '#f3dfa8',
    backgroundColor: '#2a2416',
    fontSize: 13,
  },
});

/** Mismos estilos para la pantalla del PIN (SCRUM-48), hermana del paso del código 2FA. */
export { styles as loginStyles };
