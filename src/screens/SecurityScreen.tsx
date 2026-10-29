import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AccessibilityInfo,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getUserErrorMessage, profileApi, twoFactorApi, useAuth } from '@discordia/core';
import type { TwoFactorSetupResponse } from '@discordia/core';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RecoveryCodeNotice } from '../components/RecoveryCodeNotice';
import type { Route } from '../navigation';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { describeTwoFactorError, groupSecret, recoveryCodesText } from '../twoFactor';
import type { TwoFactorFailure } from '../twoFactor';

type Flow = 'enable' | 'regenerate' | 'disable';
type Step = 'password' | 'scan' | 'codes';
type LoadState = 'loading' | 'ready' | 'error';

const TOTP_LENGTH = 6;

const CLOSE_CODES_CONFIRMATION =
  '¿Ya guardaste los códigos de recuperación? No se van a volver a mostrar.';

const DISABLE_EXPLANATION =
  'Al desactivarla, el inicio de sesión va a dejar de pedirte el código de tu app autenticadora y tus códigos de recuperación dejan de servir.';

const NO_AUTHENTICATOR_MESSAGE =
  'No encontramos una app que abra el código. Instalá una app autenticadora (por ejemplo, Google Authenticator) o copiá la clave y cargala a mano.';

const PASSWORD_STEP = {
  enable: {
    title: 'Activar la verificación en dos pasos',
    description:
      'Además de tu contraseña, vas a necesitar un código de tu app autenticadora para iniciar sesión. Ingresá tu contraseña para empezar.',
    submit: 'Continuar',
    busy: 'Verificando...',
  },
  regenerate: {
    title: 'Generar códigos nuevos',
    description:
      'Los códigos de recuperación anteriores dejan de servir apenas generes los nuevos. Ingresá tu contraseña para continuar.',
    submit: 'Generar códigos nuevos',
    busy: 'Generando...',
  },
  disable: {
    title: 'Desactivar la verificación en dos pasos',
    description: `${DISABLE_EXPLANATION} Ingresá tu contraseña para confirmar.`,
    submit: 'Desactivar',
    busy: 'Desactivando...',
  },
} as const;

const QR_LABEL = 'Código QR para agregar tu cuenta de Discordia a la app autenticadora';

interface SecurityScreenProps {
  /** A dónde vuelve "‹"; sin él, al perfil. */
  back?: Route;
}

/** Seguridad de la cuenta (equivale a AccountSecurityPage + TwoFactorModal de web). */
export function SecurityScreen({ back }: SecurityScreenProps) {
  const { user, dismissRecoveryCodeNotice } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isEnabled, setIsEnabled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [flow, setFlow] = useState<Flow | null>(null);
  const [step, setStep] = useState<Step>('password');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<TwoFactorFailure | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const busyRef = useRef(false);
  const retryRef = useRef<(() => Promise<void>) | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoadState('loading');
    setLoadError(null);
    try {
      const profile = await profileApi.getMe();
      if (current !== requestId.current) return;
      setIsEnabled(profile.two_factor_enabled === true);
      setLoadState('ready');
    } catch (caught) {
      if (current !== requestId.current) return;
      setLoadError(getUserErrorMessage(caught, 'No pudimos cargar la seguridad de tu cuenta.'));
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  function openFlow(next: Flow) {
    setNotice(null);
    setFlow(next);
    setStep('password');
    setPassword('');
    setCode('');
    setSetup(null);
    setRecoveryCodes([]);
    setError(null);
    setActionStatus(null);
  }

  const closeFlow = useCallback(() => {
    setFlow(null);
    setPassword('');
    setCode('');
    setSetup(null);
    setRecoveryCodes([]);
    setError(null);
    setActionStatus(null);
  }, []);

  // "‹" y el botón atrás de Android: los códigos no se descartan sin confirmar.
  const requestBack = useCallback(() => {
    if (busyRef.current) return;
    if (flow && step === 'codes') {
      Alert.alert('Códigos de recuperación', CLOSE_CODES_CONFIRMATION, [
        { text: 'Volver', style: 'cancel' },
        { text: 'Sí, ya los guardé', onPress: closeFlow },
      ]);
    } else if (flow) {
      closeFlow();
    } else {
      go(back ?? { name: 'profile' });
    }
  }, [back, closeFlow, flow, go, step]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      requestBack();
      return true;
    });
    return () => subscription.remove();
  }, [requestBack]);

  const title = !flow
    ? 'Seguridad'
    : step === 'password'
      ? PASSWORD_STEP[flow].title
      : step === 'scan'
        ? 'Escaneá el código QR'
        : 'Guardá tus códigos de recuperación';

  // Foco al cambiar de paso: el lector de pantalla anuncia el paso nuevo (los
  // campos de texto además toman el foco con autoFocus).
  useEffect(() => {
    if (flow) AccessibilityInfo.announceForAccessibility(title);
  }, [flow, step, title]);

  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    retryRef.current = action;
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      const failure = describeTwoFactorError(caught);
      if (failure.problemType === 'mfa-setup-not-pending') {
        // El setup venció: se vuelve a empezar desde la contraseña.
        setSetup(null);
        setCode('');
        setStep('password');
      }
      setError(failure);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  }

  function showRecoveryCodes(codes: string[]) {
    setRecoveryCodes(codes);
    setActionStatus(null);
    setStep('codes');
  }

  function submitPassword() {
    if (!flow || !password) return;
    const typed = password;
    const current = flow;
    void run(async () => {
      if (current === 'enable') {
        const response = await twoFactorApi.setup({ password: typed });
        setPassword('');
        setCode('');
        setActionStatus(null);
        setSetup(response);
        setStep('scan');
      } else if (current === 'regenerate') {
        const response = await twoFactorApi.regenerateRecoveryCodes({ password: typed });
        setPassword('');
        dismissRecoveryCodeNotice?.();
        setNotice('Generaste códigos de recuperación nuevos. Los anteriores ya no sirven.');
        showRecoveryCodes(response.recovery_codes);
      } else {
        await twoFactorApi.disable({ password: typed });
        setIsEnabled(false);
        closeFlow();
        setNotice('Desactivaste la verificación en dos pasos.');
      }
    });
  }

  function submitCode() {
    if (code.length !== TOTP_LENGTH) return;
    const typed = code;
    void run(async () => {
      const response = await twoFactorApi.confirm({ code: typed });
      // Ya está activo aunque después salga sin mirar los códigos.
      setIsEnabled(true);
      setNotice('Activaste la verificación en dos pasos.');
      showRecoveryCodes(response.recovery_codes);
    });
  }

  function confirmDisable() {
    Alert.alert('Desactivar la verificación en dos pasos', DISABLE_EXPLANATION, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Desactivar', style: 'destructive', onPress: () => openFlow('disable') },
    ]);
  }

  async function copy(text: string, done: string) {
    try {
      await Clipboard.setStringAsync(text);
      setActionStatus(done);
    } catch {
      setActionStatus('No pudimos copiar. Seleccioná el texto y copialo a mano.');
    }
  }

  async function openInAuthenticator() {
    if (!setup) return;
    try {
      // Sin canOpenURL: en Android 11+ responde false sin <queries> en el manifest
      // aunque haya una app que abra otpauth://.
      await Linking.openURL(setup.otpauth_uri);
      setActionStatus(null);
    } catch {
      setActionStatus(NO_AUTHENTICATOR_MESSAGE);
    }
  }

  async function shareCodes() {
    try {
      await Share.share({
        title: 'Códigos de recuperación de Discordia',
        message: recoveryCodesText(recoveryCodes, user?.email ?? null, new Date()),
      });
    } catch {
      setActionStatus('No pudimos compartir los códigos. Probá copiarlos.');
    }
  }

  const errorBlock = error && (
    <View style={styles.errorBox}>
      <Text accessibilityRole="alert" style={styles.errorText}>
        {error.message}
      </Text>
      {error.canRetry && (
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={() => retryRef.current && void run(retryRef.current)}
        >
          <Text style={styles.retry}>{isBusy ? 'Reintentando...' : 'Reintentar'}</Text>
        </Pressable>
      )}
    </View>
  );

  const statusLine = actionStatus && (
    <Text accessibilityLiveRegion="polite" accessibilityRole="text" style={styles.status}>
      {actionStatus}
    </Text>
  );

  let body: ReactNode;

  if (!flow) {
    body = (
      <>
        <RecoveryCodeNotice back={back} />
        <View style={styles.card}>
          <View style={styles.cardHeading}>
            <Text accessibilityRole="header" style={styles.cardTitle}>
              Verificación en dos pasos
            </Text>
            {loadState === 'ready' && (
              <Text style={[styles.statusPill, isEnabled && styles.statusPillOn]}>
                {isEnabled ? 'Activada' : 'Desactivada'}
              </Text>
            )}
          </View>
          <Text style={styles.paragraph}>
            Al iniciar sesión, además de tu contraseña te pedimos un código de tu app
            autenticadora. Si alguien consigue tu contraseña, igual no puede entrar.
          </Text>

          {loadState === 'loading' && <Text style={styles.paragraph}>Cargando…</Text>}

          {loadState === 'error' && (
            <View style={styles.errorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>
                {loadError}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void load()}>
                <Text style={styles.retry}>Reintentar</Text>
              </Pressable>
            </View>
          )}

          {loadState === 'ready' &&
            (isEnabled ? (
              <View style={styles.actions}>
                <Button label="Generar códigos nuevos" onPress={() => openFlow('regenerate')} />
                <Button label="Desactivar" onPress={confirmDisable} variant="danger" />
              </View>
            ) : (
              <View style={styles.actions}>
                <Button label="Activar" onPress={() => openFlow('enable')} variant="primary" />
              </View>
            ))}
        </View>

        {notice && (
          <Text accessibilityRole="alert" style={styles.notice}>
            {notice}
          </Text>
        )}
      </>
    );
  } else if (step === 'password') {
    const copyByFlow = PASSWORD_STEP[flow];
    body = (
      <View style={styles.card}>
        {flow === 'enable' && <Text style={styles.eyebrow}>PASO 1 DE 3</Text>}
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {copyByFlow.title}
        </Text>
        <Text style={styles.paragraph}>{copyByFlow.description}</Text>
        <Text style={styles.label}>Contraseña</Text>
        <TextInput
          accessibilityLabel="Contraseña"
          autoCapitalize="none"
          autoComplete="current-password"
          autoFocus
          editable={!isBusy}
          onChangeText={(value) => {
            setPassword(value);
            setError(null);
          }}
          onSubmitEditing={submitPassword}
          placeholder="••••••••"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          style={styles.input}
          textContentType="password"
          value={password}
        />
        {errorBlock}
        <View style={styles.actions}>
          <Button disabled={isBusy} label="Cancelar" onPress={closeFlow} />
          <Button
            disabled={isBusy || !password}
            label={isBusy ? copyByFlow.busy : copyByFlow.submit}
            onPress={submitPassword}
            variant={flow === 'disable' ? 'danger' : 'primary'}
          />
        </View>
      </View>
    );
  } else if (step === 'scan' && setup) {
    body = (
      <View style={styles.card}>
        <Text style={styles.eyebrow}>PASO 2 DE 3</Text>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          Escaneá el código QR
        </Text>
        <Text style={styles.paragraph}>
          Escaneá el código con tu app autenticadora (por ejemplo, Google Authenticator).
        </Text>
        <View
          accessibilityLabel={QR_LABEL}
          accessibilityRole="image"
          accessible
          style={styles.qr}
        >
          <QRCode backgroundColor="#ffffff" color="#000000" quietZone={10} size={184} value={setup.otpauth_uri} />
        </View>
        <Text style={styles.hint}>
          Si la app autenticadora está en este mismo celular, usá el botón o la clave: no podés
          escanear tu propia pantalla.
        </Text>
        <Button
          label="Abrir en la app autenticadora"
          onPress={() => void openInAuthenticator()}
          variant="primary"
        />
        <Text style={styles.label}>Clave para cargar a mano</Text>
        <View style={styles.secretRow}>
          <Text accessibilityLabel={`Clave: ${groupSecret(setup.secret)}`} selectable style={styles.secret}>
            {groupSecret(setup.secret)}
          </Text>
          <Button label="Copiar" onPress={() => void copy(setup.secret, 'Clave copiada.')} />
        </View>
        {statusLine}

        <Text style={styles.label}>Código de 6 dígitos de la app</Text>
        <TextInput
          accessibilityLabel="Código de 6 dígitos de la app"
          autoComplete="one-time-code"
          editable={!isBusy}
          keyboardType="number-pad"
          maxLength={TOTP_LENGTH}
          onChangeText={(value) => {
            setCode(value.replace(/\D/g, '').slice(0, TOTP_LENGTH));
            setError(null);
          }}
          onSubmitEditing={submitCode}
          placeholder="123456"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, styles.codeInput]}
          textContentType="oneTimeCode"
          value={code}
        />
        {errorBlock}
        <View style={styles.actions}>
          <Button disabled={isBusy} label="Cancelar" onPress={closeFlow} />
          <Button
            disabled={isBusy || code.length !== TOTP_LENGTH}
            label={isBusy ? 'Verificando...' : 'Activar'}
            onPress={submitCode}
            variant="primary"
          />
        </View>
      </View>
    );
  } else {
    body = (
      <View style={styles.card}>
        {flow === 'enable' && <Text style={styles.eyebrow}>PASO 3 DE 3</Text>}
        <Text accessibilityRole="header" style={styles.cardTitle}>
          Guardá tus códigos de recuperación
        </Text>
        <Text style={styles.paragraph}>
          Si perdés el acceso a tu app autenticadora, cada uno de estos códigos te deja iniciar
          sesión una vez.
          {flow === 'regenerate' && ' Los códigos anteriores ya no sirven.'}
        </Text>
        <Text style={styles.warning}>Guardalos en un lugar seguro: no se van a volver a mostrar.</Text>
        <View accessibilityLabel="Códigos de recuperación" accessibilityRole="list" style={styles.codes}>
          {recoveryCodes.map((recoveryCode) => (
            <Text key={recoveryCode} selectable style={styles.code}>
              {recoveryCode}
            </Text>
          ))}
        </View>
        <View style={styles.actions}>
          <Button
            label="Copiar todos"
            onPress={() => void copy(recoveryCodes.join('\n'), 'Códigos copiados.')}
          />
          <Button label="Compartir" onPress={() => void shareCodes()} />
        </View>
        {statusLine}
        <View style={styles.actions}>
          <Button label="Ya los guardé" onPress={closeFlow} variant="primary" />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          onPress={requestBack}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Seguridad
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        {body}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Button({
  label,
  onPress,
  disabled,
  variant = 'secondary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'danger' && styles.buttonDanger,
        disabled && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, variant !== 'secondary' && styles.buttonTextStrong]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 22,
  },
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    backgroundColor: colors.panel,
  },
  cardHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cardTitle: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: '800',
  },
  eyebrow: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  paragraph: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  statusPill: {
    overflow: 'hidden',
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    color: colors.textSecondary,
    backgroundColor: colors.panelElevated,
    fontSize: 12,
    fontWeight: '700',
  },
  statusPillOn: {
    color: '#a8e6c4',
    backgroundColor: '#16261e',
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: -spacing.sm,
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
  codeInput: {
    fontSize: 18,
    letterSpacing: 2,
  },
  qr: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: radius.md,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  secret: {
    flex: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    color: colors.text,
    backgroundColor: colors.input,
    fontFamily: 'monospace',
    fontSize: 14,
  },
  warning: {
    borderWidth: 1,
    borderColor: '#6b5a2e',
    borderRadius: radius.md,
    padding: spacing.md,
    color: '#f3dfa8',
    backgroundColor: '#2a2416',
    fontSize: 13,
  },
  codes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.input,
  },
  code: {
    width: '47%',
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 14,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  button: {
    flexGrow: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  buttonPrimary: {
    backgroundColor: colors.accent,
  },
  buttonDanger: {
    backgroundColor: colors.danger,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonText: {
    color: colors.text,
    fontWeight: '700',
  },
  buttonTextStrong: {
    color: '#fff',
    fontWeight: '800',
  },
  errorBox: {
    gap: spacing.sm,
  },
  errorText: {
    color: '#f08d91',
    fontSize: 13,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '800',
  },
  status: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  notice: {
    borderWidth: 1,
    borderColor: '#2f5a45',
    borderRadius: radius.md,
    padding: spacing.md,
    color: '#a8e6c4',
    backgroundColor: '#16261e',
    fontSize: 13,
  },
});
