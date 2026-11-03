import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';

import { getStoredSession } from '@discordia/core';

import {
  InvalidPinError,
  PIN_MIN_LENGTH,
  PinStorageError,
  disablePin,
  enablePin,
  isPinEnabled,
  isValidPin,
  verifyPin,
} from '../pin/pinStore';
import { PIN_INPUT_MAX_LENGTH } from '../screens/PinUnlockScreen';
import { colors } from '../theme';
import { Button, securityStyles as styles } from './securityUi';

type Mode = 'enable' | 'change';
type LoadState = 'loading' | 'ready' | 'error';

export const PIN_FORMAT_MESSAGE = `El PIN tiene que tener al menos ${PIN_MIN_LENGTH} dígitos, solo números.`;
export const PIN_MISMATCH_MESSAGE = 'Los PIN no coinciden.';
export const PIN_ENABLED_NOTICE =
  'Listo. La próxima vez que abras la app vas a poder entrar con tu PIN en este dispositivo.';

export const PIN_SAVE_FAILED_MESSAGE = 'No pudimos guardar el PIN. Probá de nuevo.';
export const PIN_STORAGE_FAILED_MESSAGE =
  'El almacenamiento seguro del dispositivo no respondió. Probá de nuevo.';

const saveErrorMessage = (caught: unknown) =>
  caught instanceof InvalidPinError
    ? PIN_FORMAT_MESSAGE
    : caught instanceof PinStorageError
      ? PIN_STORAGE_FAILED_MESSAGE
      : PIN_SAVE_FAILED_MESSAGE;

const DISABLE_EXPLANATION =
  'La próxima vez que abras la app vas a tener que entrar con tu email y contraseña.';

const minutesUntil = (lockedUntil: number) => {
  const minutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60_000));
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
};

const onlyDigits = (value: string) => value.replace(/\D/g, '').slice(0, PIN_INPUT_MAX_LENGTH);

function PinField({
  label,
  value,
  onChange,
  editable,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
  autoFocus?: boolean;
}) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoComplete="off"
        autoFocus={autoFocus}
        editable={editable}
        keyboardType="number-pad"
        maxLength={PIN_INPUT_MAX_LENGTH}
        onChangeText={(text) => onChange(onlyDigits(text))}
        placeholder="••••••"
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        style={[styles.input, styles.codeInput]}
        textContentType="none"
        value={value}
      />
    </>
  );
}

/**
 * SCRUM-48, en Perfil → Seguridad: activar, cambiar o desactivar el acceso con PIN.
 * El PIN no sale del dispositivo; activarlo guarda la sesión actual en SecureStore.
 */
export function PinAccessCard() {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [isEnabled, setIsEnabled] = useState(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Qué se está calculando, para el botón: el hash tarda y la UI sigue respondiendo.
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const isBusy = busyLabel !== null;

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      setIsEnabled(await isPinEnabled());
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openMode(next: Mode) {
    setMode(next);
    setCurrent('');
    setPin('');
    setConfirmation('');
    setError(null);
    setNotice(null);
  }

  function closeMode() {
    setMode(null);
    setCurrent('');
    setPin('');
    setConfirmation('');
    setError(null);
  }

  async function save() {
    if (isBusy || !mode) return;
    if (!isValidPin(pin)) return setError(PIN_FORMAT_MESSAGE);
    if (pin !== confirmation) return setError(PIN_MISMATCH_MESSAGE);
    const session = getStoredSession();
    if (!session) return setError('Tu sesión venció. Volvé a iniciar sesión para activar el PIN.');

    setBusyLabel(mode === 'change' ? 'Verificando...' : 'Guardando...');
    setError(null);
    try {
      if (mode === 'change') {
        // El PIN actual cuenta como intento: cambiarlo no saltea el límite (CA3).
        const result = await verifyPin(current);
        if (result.status === 'incorrect') {
          setCurrent('');
          setError(
            `El PIN actual no es correcto. Te ${
              result.attemptsLeft === 1 ? 'queda 1 intento' : `quedan ${result.attemptsLeft} intentos`
            }.`,
          );
          return;
        }
        if (result.status === 'locked') {
          setCurrent('');
          setError(`Demasiados intentos. Probá de nuevo en ${minutesUntil(result.lockedUntil)}.`);
          return;
        }
        if (result.status === 'invalid') {
          setError('Ingresá tu PIN actual.');
          return;
        }
      }
      setBusyLabel('Guardando...');
      await enablePin(pin, session);
      setIsEnabled(true);
      closeMode();
      setNotice(mode === 'change' ? 'Cambiaste tu PIN.' : PIN_ENABLED_NOTICE);
    } catch (caught) {
      setError(saveErrorMessage(caught));
    } finally {
      setBusyLabel(null);
    }
  }

  function confirmDisable() {
    Alert.alert('Desactivar el acceso con PIN', DISABLE_EXPLANATION, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desactivar',
        style: 'destructive',
        onPress: async () => {
          setNotice(null);
          try {
            await disablePin();
            setIsEnabled(false);
            setNotice('Desactivaste el acceso con PIN.');
          } catch {
            setError('No pudimos desactivar el PIN. Probá de nuevo.');
          }
        },
      },
    ]);
  }

  return (
    <>
      <View style={styles.card}>
        <View style={styles.cardHeading}>
          <Text accessibilityRole="header" style={styles.cardTitle}>
            Acceso con PIN
          </Text>
          {loadState === 'ready' && (
            <Text style={[styles.statusPill, isEnabled && styles.statusPillOn]}>
              {isEnabled ? 'Activado' : 'Desactivado'}
            </Text>
          )}
        </View>
        <Text style={styles.paragraph}>
          Entrá a la app con un PIN numérico en lugar de tu email y contraseña.
        </Text>
        <Text style={styles.hint}>El PIN solo funciona en este dispositivo.</Text>

        {loadState === 'loading' && <Text style={styles.paragraph}>Cargando…</Text>}
        {loadState === 'error' && (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              No pudimos leer el acceso con PIN de este dispositivo.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void load()}>
              <Text style={styles.retry}>Reintentar</Text>
            </Pressable>
          </View>
        )}

        {loadState === 'ready' && mode && (
          <>
            {mode === 'change' && (
              <PinField
                autoFocus
                editable={!isBusy}
                label="PIN actual"
                onChange={(value) => {
                  setCurrent(value);
                  setError(null);
                }}
                value={current}
              />
            )}
            <PinField
              autoFocus={mode === 'enable'}
              editable={!isBusy}
              label={mode === 'change' ? 'PIN nuevo' : 'PIN'}
              onChange={(value) => {
                setPin(value);
                setError(null);
              }}
              value={pin}
            />
            <PinField
              editable={!isBusy}
              label={mode === 'change' ? 'Repetí el PIN nuevo' : 'Repetí el PIN'}
              onChange={(value) => {
                setConfirmation(value);
                setError(null);
              }}
              value={confirmation}
            />
            <Text style={styles.hint}>Al menos {PIN_MIN_LENGTH} dígitos, solo números.</Text>
            {error && (
              <View style={styles.errorBox}>
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {error}
                </Text>
              </View>
            )}
            <View style={styles.actions}>
              <Button disabled={isBusy} label="Cancelar" onPress={closeMode} />
              <Button
                disabled={isBusy || !pin || !confirmation || (mode === 'change' && !current)}
                label={busyLabel ?? (mode === 'change' ? 'Cambiar PIN' : 'Activar PIN')}
                onPress={() => void save()}
                variant="primary"
              />
            </View>
          </>
        )}

        {loadState === 'ready' && !mode && (
          <View style={styles.actions}>
            {isEnabled ? (
              <>
                <Button label="Cambiar PIN" onPress={() => openMode('change')} />
                <Button label="Desactivar" onPress={confirmDisable} variant="danger" />
              </>
            ) : (
              <Button
                label="Activar acceso con PIN"
                onPress={() => openMode('enable')}
                variant="primary"
              />
            )}
          </View>
        )}
        {!mode && error && (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        )}
      </View>

      {notice && (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      )}
    </>
  );
}
