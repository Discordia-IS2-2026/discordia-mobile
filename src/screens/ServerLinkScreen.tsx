import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { useServers } from '../servers';
import { colors, radius, spacing } from '../theme';

const HOME: Route = { name: 'home' };

interface ServerLinkScreenProps {
  serverId: string;
  /** A dónde vuelve "‹" y "Volver" (por defecto, al inicio). */
  back?: Route;
}

interface Failure {
  message: string;
  /** Un fallo de red se puede reintentar. */
  canRetry: boolean;
}

/**
 * Abre un servidor con solo su id (push o historial de una transferencia resuelta):
 * recarga tus servidores (una transferencia aceptada cambia el dueño) y, si está,
 * reemplaza esta pantalla por la del servidor. Si no, explica por qué.
 */
export function ServerLinkScreen({ serverId, back = HOME }: ServerLinkScreenProps) {
  const { go } = useNav();
  const { reload } = useServers();
  const insets = useSafeAreaInsets();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    let active = true;
    setFailure(null);
    void reload().then((list) => {
      if (!active) return;
      if (!list) {
        setFailure({ message: 'No pudimos cargar tus servidores.', canRetry: true });
        return;
      }
      const server = list.find((candidate) => candidate.id === serverId);
      if (!server) {
        setFailure({ message: 'Ya no estás en este servidor o fue eliminado.', canRetry: false });
      } else if (server.status === 'suspended') {
        setFailure({
          message: `${server.name} está suspendido por el staff de Discordia.`,
          canRetry: false,
        });
      } else {
        go({ name: 'server', server, key: Date.now() });
      }
    });
    return () => {
      active = false;
    };
  }, [serverId, attempt, reload, go]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      go(back);
      return true;
    });
    return () => subscription.remove();
  }, [go, back]);

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + spacing.md,
            paddingLeft: insets.left + spacing.md,
            paddingRight: insets.right + spacing.md,
          },
        ]}
      >
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          onPress={() => go(back)}
          style={styles.back}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Abriendo servidor</Text>
      </View>
      <View style={[styles.center, { paddingBottom: insets.bottom + spacing.xl }]}>
        {failure ? (
          <>
            <Text accessibilityRole="alert" style={styles.error}>
              {failure.message}
            </Text>
            {failure.canRetry && (
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.link}>Reintentar</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => go(back)}>
              <Text style={styles.link}>Volver</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Buscando el servidor…</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
  },
  back: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  backText: { color: colors.text, fontSize: 24 },
  title: { flex: 1, color: colors.textStrong, fontSize: 16, fontWeight: '800' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  muted: { color: colors.textMuted, fontSize: 12 },
  error: { color: '#f08d91', fontSize: 13, textAlign: 'center' },
  link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
});
