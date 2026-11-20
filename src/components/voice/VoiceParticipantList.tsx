import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { VoiceParticipant } from '@discordia/core';

import { SlidersIcon, VolumeIcon, VolumeXIcon } from '../icons';
import { colors, radius, spacing } from '../../theme';
import { toParticipantViews } from '../../voice/voiceLogic';
import { volumeOf, volumePercent } from '../../voice/voiceVolume';
import { VolumeSheet } from './VolumeSheet';

interface VoiceParticipantListProps {
  participants: readonly VoiceParticipant[];
  /** Estado de microfono en vivo (solo existe para el canal al que estoy conectado). */
  liveMuted?: Readonly<Record<string, boolean>>;
  /** Quien habla ahora (solo existe para el canal al que estoy conectado). */
  speaking?: Readonly<Record<string, boolean>>;
  /** Quien comparte pantalla, en vivo desde el SFU (solo para el canal al que estoy conectado). */
  liveStreaming?: Readonly<Record<string, boolean>>;
  /** Abre la pantalla de quien comparte (solo en el canal al que estoy conectado). */
  onWatchScreen?: (userId: string) => void;
  /** Quien silencie localmente (solo existe para el canal al que estoy conectado). */
  locallyMuted?: Readonly<Record<string, boolean>>;
  /** Silencia o reactiva localmente a alguien. Si no viene, no se ofrece (canales donde no estoy). */
  onToggleLocalMute?: (userId: string) => void;
  /** Volumen elegido para cada uno (0 a 1; quien no esta, 100%). Solo en el canal conectado. */
  localVolumes?: Readonly<Record<string, number>>;
  /** Cambia cuanto oigo a alguien (bot incluido). Si no viene, no se ofrece. */
  onVolumeChange?: (userId: string, volume: number) => void;
  /** Mi userId: a uno mismo no se lo puede silenciar ni cambiar el volumen. */
  selfId?: string;
}

/**
 * Quienes estan conectados a un canal de voz (SCRUM-24). El aro verde (SCRUM-66) y el icono
 * de silenciado (SCRUM-23) salen de datos EN VIVO del SFU: ver toParticipantViews. En mi
 * canal, "EN VIVO" es un boton que abre la pantalla de esa persona (por ejemplo, tras cerrarla).
 */
export function VoiceParticipantList({
  participants,
  liveMuted,
  speaking,
  liveStreaming,
  onWatchScreen,
  locallyMuted,
  onToggleLocalMute,
  localVolumes,
  onVolumeChange,
  selfId,
}: VoiceParticipantListProps) {
  const [volumeTarget, setVolumeTarget] = useState<{ identity: string; name: string } | null>(null);
  const views = toParticipantViews(participants, liveMuted, speaking, liveStreaming, locallyMuted);
  if (views.length === 0) return null;

  return (
    <View accessibilityLabel="Participantes conectados" style={styles.list}>
      {views.map((participant) => (
        <View
          accessibilityLabel={`${participant.name}${participant.muted ? ', micrófono silenciado' : ''}${participant.speaking ? ', hablando' : ''}${participant.streaming ? ', compartiendo pantalla' : ''}${participant.locallyMuted ? ', silenciado solo para vos' : ''}`}
          key={participant.userId}
          style={styles.row}
          testID={`voice-participant-${participant.userId}`}
        >
          <View style={[styles.ring, participant.speaking && styles.ringSpeaking]}>
            {participant.avatarUrl ? (
              <Image source={{ uri: participant.avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.initial]}>
                <Text style={styles.initialText}>{participant.initial}</Text>
              </View>
            )}
          </View>
          <Text numberOfLines={1} style={styles.name}>
            {participant.name}
          </Text>
          {participant.streaming &&
            (onWatchScreen ? (
              <Pressable
                accessibilityLabel={`Ver pantalla de ${participant.name}`}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => onWatchScreen(participant.userId)}
                style={styles.live}
              >
                <Text style={styles.liveText}>EN VIVO</Text>
              </Pressable>
            ) : (
              <View style={styles.live}>
                <Text style={styles.liveText}>EN VIVO</Text>
              </View>
            ))}
          {onVolumeChange && participant.userId !== selfId && (
            <Pressable
              accessibilityLabel={`Volumen de ${participant.name}: ${volumePercent(volumeOf(localVolumes ?? {}, participant.userId))}%`}
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setVolumeTarget({ identity: participant.userId, name: participant.name })}
              style={styles.volume}
            >
              {volumeOf(localVolumes ?? {}, participant.userId) < 1 && !participant.locallyMuted && (
                <Text style={styles.volumeText}>
                  {volumePercent(volumeOf(localVolumes ?? {}, participant.userId))}%
                </Text>
              )}
              <SlidersIcon
                color={volumeOf(localVolumes ?? {}, participant.userId) < 1 ? colors.accentHover : colors.textMuted}
                size={16}
              />
            </Pressable>
          )}
          {onToggleLocalMute && participant.userId !== selfId && (
            <Pressable
              accessibilityLabel={
                participant.locallyMuted
                  ? `Dejar de silenciar a ${participant.name}`
                  : `Silenciar a ${participant.name} (solo para vos)`
              }
              accessibilityRole="button"
              accessibilityState={{ selected: participant.locallyMuted }}
              hitSlop={8}
              onPress={() => onToggleLocalMute(participant.userId)}
              style={styles.localMute}
            >
              {participant.locallyMuted ? (
                <VolumeXIcon color={colors.danger} size={16} />
              ) : (
                <VolumeIcon color={colors.textMuted} size={16} />
              )}
            </Pressable>
          )}
          {participant.muted && (
            <Text accessibilityLabel="Micrófono silenciado" style={styles.mutedIcon}>
              🔇
            </Text>
          )}
        </View>
      ))}
      {onVolumeChange && (
        <VolumeSheet
          onChange={(volume) => {
            if (volumeTarget) onVolumeChange(volumeTarget.identity, volume);
          }}
          onClose={() => setVolumeTarget(null)}
          target={volumeTarget}
          volume={volumeTarget ? volumeOf(localVolumes ?? {}, volumeTarget.identity) : 1}
        />
      )}
    </View>
  );
}

const AVATAR = 28;

const styles = StyleSheet.create({
  list: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 2 },
  // Aro: siempre reserva el espacio (borde transparente) para que no "salte" al hablar.
  ring: {
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: (AVATAR + 6) / 2,
    padding: 1,
  },
  ringSpeaking: { borderColor: colors.green },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  initial: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  initialText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  name: { flex: 1, color: colors.text, fontSize: 14 },
  live: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, backgroundColor: colors.danger },
  liveText: { color: colors.textStrong, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  localMute: { padding: 2 },
  volume: { flexDirection: 'row', alignItems: 'center', gap: 3, padding: 2 },
  volumeText: { color: colors.accentHover, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  mutedIcon: { fontSize: 14, color: colors.textMuted, borderRadius: radius.sm },
});
