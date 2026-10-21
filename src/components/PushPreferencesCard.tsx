import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { getUserErrorMessage, pushApi } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

type Api = Pick<typeof pushApi, 'getPreferences' | 'setPreferences'>;

/**
 * Preferencia de notificaciones push (81-CA2): GET y PUT /push/preferences.
 * Es de la cuenta, no del dispositivo, y desactivarla no toca los indicadores
 * de no leídos de la app. El registro del dispositivo para recibir push va aparte.
 */
export function PushPreferencesCard({ api = pushApi }: { api?: Api }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoadError(null);
    setEnabled(null);
    api
      .getPreferences(controller.signal)
      .then((preferences) => {
        if (!controller.signal.aborted) setEnabled(preferences.enabled);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(getUserErrorMessage(caught, 'No pudimos cargar tus preferencias de notificaciones.'));
      });
  }, [api]);

  useEffect(() => {
    load();
    return () => controllerRef.current?.abort();
  }, [load]);

  // Optimista: el switch cambia ya y vuelve atrás si el servidor no lo guarda.
  async function handleChange(next: boolean) {
    if (isSaving || enabled === null) return;
    const previous = enabled;
    setEnabled(next);
    setIsSaving(true);
    setSaveError(null);
    try {
      const saved = await api.setPreferences({ enabled: next });
      setEnabled(saved.enabled);
    } catch (caught) {
      setEnabled(previous);
      setSaveError(getUserErrorMessage(caught, 'No pudimos guardar el cambio.'));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Notificaciones</Text>
      {loadError ? (
        <>
          <Text accessibilityRole="alert" style={styles.error}>
            {loadError}
          </Text>
          <Pressable accessibilityRole="button" onPress={load}>
            <Text style={styles.link}>Reintentar</Text>
          </Pressable>
        </>
      ) : enabled === null ? (
        <Text style={styles.hint}>Cargando preferencias...</Text>
      ) : (
        <>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Notificaciones push de menciones y mensajes directos</Text>
            <Switch
              accessibilityLabel="Notificaciones push de menciones y mensajes directos"
              disabled={isSaving}
              onValueChange={(value) => void handleChange(value)}
              trackColor={{ false: colors.borderStrong, true: 'rgba(98, 102, 232, 0.6)' }}
              value={enabled}
            />
          </View>
          <Text style={styles.hint}>
            Vale para todos tus dispositivos. Los indicadores de no leídos de la app siguen igual.
          </Text>
          {saveError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {saveError}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 480,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  title: { color: colors.textStrong, fontSize: 16, fontWeight: '800' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  switchLabel: { flex: 1, color: colors.text, fontSize: 14 },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  error: { color: '#f08d91', fontSize: 13 },
  link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
});
