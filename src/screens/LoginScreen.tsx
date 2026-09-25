import { useRef, useState } from 'react';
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

import { authApi, ApiError, useAuth } from '@discordia/core';
import type { AuthSession } from '@discordia/core';

import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

export function LoginScreen() {
  const { login } = useAuth();
  const { go } = useNav();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  async function handleSubmit() {
    if (!email.trim() || !password || isSubmitting) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const session: AuthSession = await authApi.login({
        email: email.trim(),
        password,
      });
      login(session);
      go({ name: 'home' });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No pudimos iniciar sesion.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <View style={styles.card}>
        <Text style={styles.eyebrow}>DISCORDIA</Text>
        <Text style={styles.title}>Volver a entrar</Text>

        <Text style={styles.label}>Email</Text>
        <TextInput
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

        <Text style={styles.label}>Contrasena</Text>
        <TextInput
          autoCapitalize="none"
          onChangeText={setPassword}
          onSubmitEditing={handleSubmit}
          placeholder="••••••••"
          placeholderTextColor={colors.textMuted}
          ref={passwordRef}
          secureTextEntry
          style={styles.input}
          value={password}
        />

        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}

        <Pressable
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
      </View>

      <View style={styles.spacer}>
        <View style={styles.footerBox}>
          <Text style={styles.footerText}>Mensajeria en vivo con Socket.IO, mismo core que la web.</Text>
          <Text style={styles.footerHint}>
            Si estas en un celular fisico, fijate en src/config.ts las variables EXPO_PUBLIC_* con
            la IP de tu maquina.
          </Text>
        </View>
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
  },
  footerBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  footerText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  footerHint: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: spacing.xs,
  },
});