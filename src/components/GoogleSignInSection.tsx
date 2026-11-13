import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  authApi,
  GOOGLE_LOGIN_FAILED_MESSAGE,
  GOOGLE_UNAVAILABLE_MESSAGE,
  googleAuthErrorMessage,
  useAuth,
} from '@discordia/core';

import { isGoogleSignInEnabled, signInWithGoogle } from '../auth/googleSignIn';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { GoogleIcon } from './GoogleIcon';

/** "o" + botón "Continuar con Google", para login y registro. */
export function GoogleSignInSection() {
  const { login } = useAuth();
  const { go } = useNav();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isGoogleSignInEnabled()) return null;

  async function handlePress() {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await signInWithGoogle();
      if (result.type === 'cancelled') return;
      if (result.type === 'unavailable') {
        // CA3: el formulario de email y contraseña sigue arriba.
        setError(GOOGLE_UNAVAILABLE_MESSAGE);
        return;
      }

      const response = await authApi.google({ id_token: result.idToken });
      switch (response.status) {
        case 'authenticated':
          // CA2 (o un login posterior): sesión activa directo.
          login(response.session);
          go({ name: 'home' });
          break;
        case 'username_required':
          // CA1: elegir el nombre de usuario antes de crear la cuenta.
          go({ name: 'choose-username', signup: response });
          break;
        case 'mfa_required':
          go({ name: 'login', mfaToken: response.mfa_token });
          break;
        default:
          setError(GOOGLE_LOGIN_FAILED_MESSAGE);
      }
    } catch (caught) {
      setError(googleAuthErrorMessage(caught));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View>
      <View style={styles.divider}>
        <View style={styles.line} />
        <Text style={styles.dividerText}>o</Text>
        <View style={styles.line} />
      </View>

      <Pressable
        accessibilityLabel="Continuar con Google"
        accessibilityRole="button"
        disabled={isSubmitting}
        onPress={handlePress}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        {isSubmitting ? (
          <ActivityIndicator color="#1f1f1f" size="small" />
        ) : (
          <>
            <GoogleIcon />
            <Text style={styles.buttonText}>Continuar con Google</Text>
          </>
        )}
      </Pressable>

      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  line: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderStrong,
  },
  dividerText: {
    color: colors.textMuted,
    fontSize: 12,
    textTransform: 'uppercase',
  },
  button: {
    marginTop: spacing.lg,
    minHeight: 44,
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  pressed: {
    backgroundColor: '#e8e8ec',
  },
  buttonText: {
    color: '#1f1f1f',
    fontWeight: '700',
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
    marginTop: spacing.sm,
  },
});
