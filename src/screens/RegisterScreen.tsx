import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, authApi, useAuth } from '@discordia/core';

import { AuthShell, authFormStyles as form } from '../components/AuthShell';
import { GoogleSignInSection } from '../components/GoogleSignInSection';
import { useNav } from '../navigation';
import { buildConfig } from '../config';
import { colors, spacing } from '../theme';

function passwordErrors(password: string): string[] {
  const errors: string[] = [];
  if (password.length < 8) errors.push('Al menos 8 caracteres');
  if (!/[A-Z]/.test(password)) errors.push('Una mayúscula');
  if (!/[a-z]/.test(password)) errors.push('Una minúscula');
  if (!/[0-9]/.test(password)) errors.push('Un número');
  return errors;
}

export function RegisterScreen() {
  const { login } = useAuth();
  const { go } = useNav();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  const requirements = passwordErrors(password);
  const isValid = requirements.length === 0;

  async function handleSubmit() {
    if (!name.trim() || !email.trim() || !isValid || isSubmitting) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const session = await authApi.register({
        name: name.trim(),
        email: email.trim(),
        password,
      });
      login(session);
      go({ name: 'home' });
    } catch (caught) {
      // También en release: permitir diagnosticar el APK con adb logcat.
      // No registrar los datos del formulario, tokens ni el cuerpo de la respuesta.
      console.error('[register]', {
        apiUrl: buildConfig().apiUrl,
        status: caught instanceof ApiError ? caught.status : undefined,
        error: caught instanceof Error ? `${caught.name}: ${caught.message}` : 'Error desconocido',
      });
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error &&
              /network request failed|failed to fetch/i.test(caught.message)
            ? 'No pudimos conectar con el servidor. Revisa la conexion y la URL de la API.'
            : 'No pudimos crear la cuenta.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell
      footer={
        <Text style={form.help}>
          Ya tenes una cuenta?{' '}
          <Text style={form.link} onPress={() => go({ name: 'login' })}>
            Iniciar sesión
          </Text>
        </Text>
      }
      title="Crear una cuenta"
      description="Únete a servidores, canales y conversaciones."
    >
      <Text style={form.label}>Nombre</Text>
      <TextInput
        autoCapitalize="words"
        autoComplete="name"
        onChangeText={setName}
        onSubmitEditing={() => emailRef.current?.focus()}
        placeholder="Cómo te van a ver los demás"
        placeholderTextColor={colors.textMuted}
        returnKeyType="next"
        style={form.input}
        value={name}
      />

      <Text style={form.label}>Correo electrónico</Text>
      <TextInput
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        onChangeText={setEmail}
        onSubmitEditing={() => passwordRef.current?.focus()}
        placeholder="ejemplo@correo.com"
        placeholderTextColor={colors.textMuted}
        ref={emailRef}
        returnKeyType="next"
        style={form.input}
        value={email}
      />

      <Text style={form.label}>Contraseña</Text>
      <View>
        <TextInput
          autoCapitalize="none"
          autoComplete="new-password"
          onChangeText={setPassword}
          onSubmitEditing={handleSubmit}
          placeholder="Crea una contraseña segura"
          placeholderTextColor={colors.textMuted}
          ref={passwordRef}
          secureTextEntry={!showPassword}
          style={form.input}
          value={password}
        />
        <Pressable onPress={() => setShowPassword((current) => !current)} style={styles.toggle}>
          <Text style={styles.toggleText}>{showPassword ? 'Ocultar' : 'Mostrar'}</Text>
        </Pressable>
      </View>

      {password.length > 0 && (
        <View style={styles.rules}>
          {requirements.map((rule) => (
            <Text key={rule} style={styles.rule}>
              {rule}
            </Text>
          ))}
          {requirements.length === 0 && (
            <Text style={[styles.rule, styles.ruleOk]}>Contraseña válida</Text>
          )}
        </View>
      )}

      {error && (
        <Text accessibilityRole="alert" style={form.error}>
          {error}
        </Text>
      )}

      <Pressable
        disabled={isSubmitting}
        onPress={handleSubmit}
        style={({ pressed }) => [form.primaryButton, pressed && form.pressed]}
      >
        {isSubmitting ? (
          <ActivityIndicator color="#fff" size="small" />
        ) : (
          <Text style={form.primaryButtonText}>Continuar</Text>
        )}
      </Pressable>

      <GoogleSignInSection />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  toggle: {
    position: 'absolute',
    right: spacing.md,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  toggleText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  rules: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  rule: {
    color: '#f2b14b',
    fontSize: 12,
  },
  ruleOk: {
    color: colors.green,
  },
});
