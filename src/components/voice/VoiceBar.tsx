import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { memberTimeoutLabel, myTimeoutNotice, useMyMemberTimeout } from '@discordia/core';

import { useOptionalNav } from '../../navigation';
import {
  MessageSquareIcon,
  MicIcon,
  MicOffIcon,
  MonitorOffIcon,
  MonitorUpIcon,
  PhoneOffIcon,
  VideoIcon,
  VideoOffIcon,
  VolumeIcon,
  VolumeXIcon,
} from '../icons';
import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';
import { volumeOf, volumePercent } from '../../voice/voiceVolume';
import { VolumeSheet } from './VolumeSheet';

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
    canPublish,
    isCameraOn,
    cameraError,
    canShareScreen,
    isSharingScreen,
    screenError,
    activeCall,
    callNotice,
    locallyMuted,
    toggleLocalMute,
    localVolumes,
    setLocalVolume,
    dismissCallNotice,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    leave,
    dismissError,
  } = useVoice();
  const insets = useSafeAreaInsets();
  const nav = useOptionalNav();
  // Canal de voz de un servidor (no una llamada privada): su chat de texto se abre aparte.
  const chatTarget =
    nav && activeChannel && !activeCall && activeChannel.serverId
      ? { serverId: activeChannel.serverId, channelId: activeChannel.id }
      : null;
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  // Llamada cuya hoja de volumen esta abierta: si cuelgan, no se reabre sola en la proxima.
  const [volumeCallId, setVolumeCallId] = useState<string | null>(null);
  const connected = status === 'connected';
  // Aislamiento temporal: el "hasta" sale de servers (el evento de LiveKit no lo trae).
  const timeout = useMyMemberTimeout(
    activeChannel && !activeCall ? (activeChannel.serverId ?? undefined) : undefined,
  );
  const publishBlocked = connected && !canPublish;
  const blockedHint = publishBlocked
    ? timeout.timedOutUntil
      ? memberTimeoutLabel(timeout.timedOutUntil)
      : 'Aislado temporalmente'
    : undefined;
  const blockedNotice = publishBlocked
    ? timeout.timedOutUntil
      ? myTimeoutNotice(timeout.timedOutUntil)
      : 'Estás aislado temporalmente. No podés hablar por voz.'
    : null;

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if ((status === 'idle' && !error && !callNotice) || keyboardOpen) return null;

  // Llamada privada: "Llamando…" mientras suena, "Llamada en curso" cuando atendieron.
  const heading = activeCall
    ? activeCall.phase === 'ringing'
      ? 'Llamando…'
      : connected
        ? 'Llamada en curso'
        : 'Conectando…'
    : connected
      ? 'Voz conectada'
      : 'Conectando…';
  const leaveLabel = activeCall
    ? activeCall.phase === 'ringing' && activeCall.role === 'caller'
      ? 'Cancelar llamada'
      : 'Colgar'
    : 'Salir del canal de voz';
  const peerMuted = activeCall ? locallyMuted[activeCall.peer.id] === true : false;
  const peerVolume = activeCall ? volumeOf(localVolumes, activeCall.peer.id) : 1;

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

      {callNotice && (
        <View accessibilityRole="alert" style={styles.noticeBox}>
          <Text style={styles.noticeText}>{callNotice}</Text>
          <Pressable accessibilityLabel="Cerrar aviso de llamada" onPress={dismissCallNotice} hitSlop={8}>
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
                  {heading}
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
                disabled={!connected || publishBlocked}
                hint={blockedHint}
                icon={isMuted ? <MicOffIcon color={colors.textStrong} /> : <MicIcon />}
                label={isMuted ? 'Activar micrófono' : 'Silenciar micrófono'}
                onPress={() => void toggleMute()}
                selected={isMuted}
              />
              <ControlButton
                active={isCameraOn}
                danger={false}
                disabled={!connected || publishBlocked}
                hint={blockedHint}
                icon={isCameraOn ? <VideoIcon color={colors.green} /> : <VideoOffIcon />}
                label={isCameraOn ? 'Apagar cámara' : 'Encender cámara'}
                onPress={() => void toggleCamera()}
                selected={isCameraOn}
              />
              {canShareScreen && (
                <ControlButton
                  active={isSharingScreen}
                  danger={false}
                  disabled={!connected || publishBlocked}
                  hint={blockedHint}
                  icon={isSharingScreen ? <MonitorOffIcon color={colors.green} /> : <MonitorUpIcon />}
                  label={isSharingScreen ? 'Dejar de compartir pantalla' : 'Compartir pantalla'}
                  onPress={() => void toggleScreenShare()}
                  selected={isSharingScreen}
                />
              )}
              {chatTarget && (
                <ControlButton
                  active={false}
                  danger={false}
                  disabled={false}
                  icon={<MessageSquareIcon />}
                  label="Abrir el chat del canal"
                  onPress={() => nav?.go({ name: 'channel-link', ...chatTarget })}
                  selected={false}
                />
              )}
              {/* Llamada privada: silenciar a la otra persona SOLO para mi (el otro no se entera). */}
              {activeCall && activeCall.phase === 'active' && (
                <ControlButton
                  active={false}
                  danger={peerMuted}
                  disabled={!connected}
                  hint={`Mantené presionado para ajustar el volumen (${volumePercent(peerVolume)}%)`}
                  icon={peerMuted ? <VolumeXIcon color={colors.textStrong} size={20} /> : <VolumeIcon color={colors.textSecondary} size={20} />}
                  label={peerMuted ? `Dejar de silenciar a ${activeCall.peer.name}` : `Silenciar a ${activeCall.peer.name} (solo para vos)`}
                  onLongPress={() => setVolumeCallId(activeCall.id)}
                  onPress={() => toggleLocalMute(activeCall.peer.id)}
                  selected={peerMuted}
                />
              )}
              <ControlButton
                active={false}
                danger
                disabled={false}
                icon={<PhoneOffIcon color={colors.textStrong} />}
                label={leaveLabel}
                onPress={() => void leave()}
                selected={false}
              />
            </View>
          </View>

          {blockedNotice && (
            <Text accessibilityRole="alert" style={styles.warning} testID="voice-timeout-notice">
              {blockedNotice}
            </Text>
          )}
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

      {/* Llamada privada: volumen de la otra persona solo para mi (toque largo en su parlante). */}
      {activeCall && (
        <VolumeSheet
          onChange={(volume) => setLocalVolume(activeCall.peer.id, volume)}
          onClose={() => setVolumeCallId(null)}
          target={volumeCallId === activeCall.id ? { identity: activeCall.peer.id, name: activeCall.peer.name } : null}
          volume={peerVolume}
        />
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
  /** Por qué está deshabilitado (p. ej. "Aislado hasta las 18:30"), o qué hace el toque largo. */
  hint?: string;
  onLongPress?: () => void;
}

function ControlButton({ icon, label, onPress, onLongPress, disabled, active, danger, selected, hint }: ControlButtonProps) {
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hitSlop={6}
      onLongPress={onLongPress}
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
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.panel,
  },
  noticeText: { flex: 1, color: colors.textSecondary, fontSize: 13 },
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
  warning: { color: colors.warning, fontSize: 12 },
});
