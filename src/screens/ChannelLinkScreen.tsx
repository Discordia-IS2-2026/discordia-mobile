import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { resolveChannelLink } from '../channelLink';
import type { ChannelLinkResult } from '../channelLink';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors, radius, spacing } from '../theme';

const HOME: Route = { name: 'home' };

interface ChannelLinkScreenProps {
  serverId: string;
  channelId: string;
  /** En un hilo: el mensaje al que hacer scroll (notificaciones, push). */
  messageId?: string;
  /** A dónde vuelve "‹" y "Volver" (por defecto, al inicio). */
  back?: Route;
}

/**
 * Abre un canal con solo sus ids: busca el servidor y el canal y, si existen,
 * reemplaza esta pantalla por la del canal. Si no, explica por qué y ofrece
 * reintentar (fallo de red), ir al servidor (el canal ya no está) o volver.
 */
export function ChannelLinkScreen({
  serverId,
  channelId,
  messageId,
  back = HOME,
}: ChannelLinkScreenProps) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const [failure, setFailure] = useState<Extract<ChannelLinkResult, { ok: false }> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setFailure(null);
    void resolveChannelLink(serverId, channelId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.ok) setFailure(result);
      else if (result.parent) {
        go({
          name: 'thread',
          thread: result.channel,
          parent: result.parent,
          server: result.server,
          messageId,
        });
      } else go({ name: 'channel', channel: result.channel, server: result.server });
    });
    return () => controller.abort();
  }, [serverId, channelId, messageId, attempt, go]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      go(back);
      return true;
    });
    return () => subscription.remove();
  }, [go, back]);

  const server = failure?.server;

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
        <Text style={styles.title}>Abriendo canal</Text>
      </View>
      <View
        style={[
          styles.center,
          {
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: insets.left + spacing.xl,
            paddingRight: insets.right + spacing.xl,
          },
        ]}
      >
        {failure ? (
          <>
            <Text accessibilityRole="alert" style={styles.error}>
              {failure.message}
            </Text>
            {failure.reason === 'network' && (
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.link}>Reintentar</Text>
              </Pressable>
            )}
            {failure.reason === 'channel' && server && (
              <Pressable
                accessibilityRole="button"
                onPress={() => go({ name: 'server', server, key: Date.now() })}
              >
                <Text style={styles.link}>Ir a {server.name}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => go(back)}>
              <Text style={styles.link}>Volver</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.muted}>Buscando el canal…</Text>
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
