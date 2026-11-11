import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput } from 'react-native';

import { ApiError, authApi } from '@discordia/core';

import { AuthShell, authFormStyles as form } from '../components/AuthShell';
import { useNav } from '../navigation';
import { colors, spacing } from '../theme';

export function ForgotPasswordScreen() {
  const { go } = useNav();

  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!email.trim() || status === 'submitting') return;

    setError(null);
    setStatus('submitting');

    try {
      await authApi.forgotPassword({ email: email.trim() });
      setStatus('sent');
    } catch (caught) {
      setStatus('error');
      setError(caught instanceof ApiError ? caught.message : 'No pudimos procesar la solicitud.');
    }
  }

  return (
    <AuthShell
      footer={
        <Text style={form.help}>
          ¿Te acordaste tu contraseña?{' '}
          <Text style={form.link} onPress={() => go({ name: 'login' })}>
            Iniciar sesión
          </Text>
        </Text>
      }
      title="Recuperar contraseña"
    >
      {status === 'sent' ? (
        <Text style={[form.help, { marginTop: spacing.md }]}>
          Si existe una cuenta con ese correo electrónico, te enviamos un enlace para restablecer la contraseña.
        </Text>
      ) : (
        <>
          <Text style={form.label}>Correo electrónico</Text>
          <TextInput
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            onChangeText={setEmail}
            onSubmitEditing={handleSubmit}
            placeholder="ejemplo@correo.com"
            placeholderTextColor={colors.textMuted}
            style={form.input}
            value={email}
          />
          {error && (
            <Text accessibilityRole="alert" style={form.error}>
              {error}
            </Text>
          )}
          <Pressable
            disabled={status === 'submitting'}
            onPress={handleSubmit}
            style={({ pressed }) => [form.primaryButton, pressed && form.pressed]}
          >
            {status === 'submitting' ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={form.primaryButtonText}>Enviar enlace</Text>
            )}
          </Pressable>
        </>
      )}
    </AuthShell>
  );
}