import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MicIcon, MicOffIcon, MonitorOffIcon, MonitorUpIcon, PhoneOffIcon, VideoIcon, VideoOffIcon } from '../icons';
import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';

/**
 * Barra "conectado a voz", fija abajo y visible en TODAS las pantallas (la llamada sigue
 * mientras navegas). Muestra el canal y los controles como iconos (igual que en web): silenciar
 * (SCRUM-23), camara, compartir pantalla (solo Android) y salir (SCRUM-22). El rojo marca lo
 * silenciado o la salida; el verde, lo que esta activo (camara o pantalla). Tambien muestra los
 * errores de conexion. Solo se ve si hay una conexion en curso o un error.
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
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const connected = status === 'connected';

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
          <View style={styles.row}>
            <View style={styles.status}>
              <View style={[styles.dot, connected && styles.dotOnline]} />
              <View style={styles.statusText}>
                <Text numberOfLines={1} style={styles.statusTitle}>
                  {connected ? 'Voz conectada' : 'Conectando…'}
                </Text>
                <Text numberOfLines={1} style={styles.channel}>
                  {activeChannel.name}
                </Text>
              </View>
            </View>

            <View style={styles.actions}>
              <ControlButton
                active={false}
                danger={isMuted}
                disabled={!connected}
                icon={isMuted ? <MicOffIcon color={colors.textStrong} /> : <MicIcon />}
                label={isMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
                onPress={() => void toggleMute()}
                selected={isMuted}
              />
              <ControlButton
                active={isCameraOn}
                danger={false}
                disabled={!connected}
                icon={isCameraOn ? <VideoIcon color={colors.green} /> : <VideoOffIcon />}
                label={isCameraOn ? 'Apagar cámara' : 'Encender cámara'}
                onPress={() => void toggleCamera()}
                selected={isCameraOn}
              />
              {canShareScreen && (
                <ControlButton
                  active={isSharingScreen}
                  danger={false}
                  disabled={!connected}
                  icon={isSharingScreen ? <MonitorOffIcon color={colors.green} /> : <MonitorUpIcon />}
                  label={isSharingScreen ? 'Dejar de compartir pantalla' : 'Compartir pantalla'}
                  onPress={() => void toggleScreenShare()}
                  selected={isSharingScreen}
                />
              )}
              <ControlButton
                active={false}
                danger
                disabled={false}
                icon={<PhoneOffIcon color={colors.textStrong} />}
                label="Salir del canal de voz"
                onPress={() => void leave()}
                selected={false}
              />
            </View>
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

interface ControlButtonProps {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  disabled: boolean;
  /** Algo activo (camara encendida, pantalla compartida): borde verde. */
  active: boolean;
  /** Algo cortado o de salida (microfono silenciado, salir): fondo rojo. */
  danger: boolean;
  selected: boolean;
}

function ControlButton({ icon, label, onPress, disabled, active, danger, selected }: ControlButtonProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={[
        styles.control,
        active && styles.controlActive,
        danger && styles.controlDanger,
        disabled && styles.controlDisabled,
      ]}
    >
      {icon}
    </Pressable>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  status: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.textMuted },
  dotOnline: { backgroundColor: colors.green },
  statusText: { flex: 1, minWidth: 0 },
  statusTitle: { color: colors.green, fontSize: 13, fontWeight: '800' },
  channel: { color: colors.textMuted, fontSize: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  control: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  controlActive: { borderColor: colors.green },
  controlDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
  controlDisabled: { opacity: 0.5 },
  warning: { color: '#f0c36d', fontSize: 12 },
});
