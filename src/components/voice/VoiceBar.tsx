import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';

/**
 * Barra "conectado a voz", fija abajo y visible en TODAS las pantallas (la llamada sigue
 * mientras navegas). Muestra el canal, permite silenciar el microfono (SCRUM-23), compartir
 * pantalla (solo Android) y salir (SCRUM-22), y los errores de conexion. Solo se ve si hay una conexion en curso o un error.
 * Se oculta mientras el teclado esta abierto para no tapar el campo de mensaje.
 */
export function VoiceBar() {
  const {
    status,
    activeChannel,
    isMuted,
    error,
    micError,
    isCameraOn,
    cameraError,
    canShareScreen,
    isSharingScreen,
    screenError,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    leave,
    dismissError,
  } = useVoice();
  const cameraLabel = isCameraOn ? 'Apagar cámara' : 'Encender cámara';
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if ((status === 'idle' && !error) || keyboardOpen) return null;

  return (
    <View accessibilityLabel="Canal de voz" style={[styles.bar, { paddingBottom: spacing.md + insets.bottom }]}>
      {error && (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable accessibilityLabel="Cerrar aviso" onPress={dismissError} hitSlop={8}>
            <Text style={styles.errorClose}>×</Text>
          </Pressable>
        </View>
      )}

      {status !== 'idle' && activeChannel && (
        <>
          <View style={styles.statusRow}>
            <View style={[styles.dot, status === 'connected' && styles.dotOnline]} />
            <View style={styles.statusText}>
              <Text style={styles.statusTitle}>{status === 'connected' ? 'Voz conectada' : 'Conectando…'}</Text>
              <Text numberOfLines={1} style={styles.channel}>
                {activeChannel.name}
              </Text>
            </View>

            <Pressable
              accessibilityLabel={isMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
              accessibilityRole="button"
              accessibilityState={{ selected: isMuted, disabled: status !== 'connected' }}
              disabled={status !== 'connected'}
              onPress={() => void toggleMute()}
              style={[styles.button, isMuted && styles.buttonMuted, status !== 'connected' && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>{isMuted ? '🔇 Activar' : '🎙 Silenciar'}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={cameraLabel}
              accessibilityRole="button"
              accessibilityState={{ selected: isCameraOn, disabled: status !== 'connected' }}
              disabled={status !== 'connected'}
              onPress={() => void toggleCamera()}
              style={[styles.button, isCameraOn && styles.buttonSharing, status !== 'connected' && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>{isCameraOn ? '📷 Apagar' : '📷 Cámara'}</Text>
            </Pressable>
            {canShareScreen && (
              <Pressable
                accessibilityLabel={isSharingScreen ? 'Dejar de compartir pantalla' : 'Compartir pantalla'}
                accessibilityRole="button"
                accessibilityState={{ selected: isSharingScreen, disabled: status !== 'connected' }}
                disabled={status !== 'connected'}
                onPress={() => void toggleScreenShare()}
                style={[
                  styles.button,
                  isSharingScreen && styles.buttonSharing,
                  status !== 'connected' && styles.buttonDisabled,
                ]}
              >
                <Text style={styles.buttonText}>{isSharingScreen ? '⏹ Detener' : '🖥 Pantalla'}</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityLabel="Salir del canal de voz"
              accessibilityRole="button"
              onPress={() => void leave()}
              style={[styles.button, styles.leave]}
            >
              <Text style={styles.buttonText}>Salir</Text>
            </Pressable>
          </View>

          {micError && (
            <Text accessibilityRole="alert" style={styles.warning}>
              {micError}
            </Text>
          )}
          {cameraError && (
            <Text accessibilityRole="alert" style={styles.warning}>
              {cameraError}
            </Text>
          )}
          {screenError && (
            <Text accessibilityRole="alert" style={styles.warning}>
              {screenError}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.danger,
  },
  errorText: { flex: 1, color: colors.text, fontSize: 13 },
  errorClose: { color: colors.text, fontSize: 20, lineHeight: 20 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.textMuted },
  dotOnline: { backgroundColor: colors.green },
  statusText: { flex: 1 },
  statusTitle: { color: colors.green, fontSize: 13, fontWeight: '800' },
  channel: { color: colors.textMuted, fontSize: 12 },
  button: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  buttonMuted: { backgroundColor: colors.danger, borderColor: colors.danger },
  buttonDisabled: { opacity: 0.5 },
  buttonSharing: { borderColor: colors.green },
  leave: { backgroundColor: colors.danger, borderColor: colors.danger },
  buttonText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  warning: { color: '#f0c36d', fontSize: 12 },
});
