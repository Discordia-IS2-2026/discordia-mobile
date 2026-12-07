import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { VideoTrack } from '@livekit/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SlidersIcon, VolumeIcon, VolumeXIcon } from '../icons';
import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';
import type { CallParticipant } from '../../voice/VoiceContext';
import { volumeOf, volumePercent } from '../../voice/voiceVolume';
import { VolumeSheet } from './VolumeSheet';

/**
 * Cuadricula de video del canal de voz, como en Discord: una tarjeta por cada persona de la
 * llamada. Con la camara encendida muestra el video; si no, su avatar. Es un overlay debajo de
 * la barra superior: se superpone a la pantalla sin empujarla, asi el campo de escribir queda
 * donde siempre. Aparece cuando alguien tiene la camara encendida y desaparece cuando se apagan
 * todas (CA2).
 */
export function CameraGrid() {
  const {
    cameraShares,
    callParticipants,
    liveMuted,
    speaking,
    locallyMuted,
    toggleLocalMute,
    localVolumes,
    setLocalVolume,
  } = useVoice();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [collapsed, setCollapsed] = useState(false);
  const [volumeTarget, setVolumeTarget] = useState<{ identity: string; name: string } | null>(null);
  if (cameraShares.length === 0) return null;

  const fullWidth = callParticipants.length === 1;
  // Debajo de la barra superior (mismo margen que la tarjeta de pantalla compartida).
  return (
    <View pointerEvents="box-none" style={[styles.overlay, { top: insets.top + 56 }]}>
      <Pressable
        accessibilityLabel={collapsed ? 'Mostrar cámaras' : 'Minimizar cámaras'}
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        onPress={() => setCollapsed((value) => !value)}
        style={styles.toggle}
      >
        <Text style={styles.toggleText}>
          {collapsed ? '▾' : '▴'} Cámaras · {callParticipants.length}
        </Text>
      </Pressable>
      {!collapsed && (
        <ScrollView
          accessibilityLabel="Cámaras"
          contentContainerStyle={styles.grid}
          style={[styles.container, { maxHeight: height * 0.4 }]}
        >
          {callParticipants.map((participant) => {
            const muted = liveMuted[participant.identity] === true;
            return (
              <View key={participant.identity} style={[styles.cell, { width: fullWidth ? '100%' : '50%' }]}>
                <ParticipantTile
                  isMuted={muted}
                  isSpeaking={!muted && speaking[participant.identity] === true}
                  isLocallyMuted={locallyMuted[participant.identity] === true}
                  onToggleLocalMute={() => toggleLocalMute(participant.identity)}
                  volume={volumeOf(localVolumes, participant.identity)}
                  onOpenVolume={() => setVolumeTarget({ identity: participant.identity, name: participant.name })}
                  participant={participant}
                />
              </View>
            );
          })}
        </ScrollView>
      )}
      <VolumeSheet
        onChange={(volume) => {
          if (volumeTarget) setLocalVolume(volumeTarget.identity, volume);
        }}
        onClose={() => setVolumeTarget(null)}
        target={volumeTarget}
        volume={volumeTarget ? volumeOf(localVolumes, volumeTarget.identity) : 1}
      />
    </View>
  );
}

interface ParticipantTileProps {
  participant: CallParticipant;
  isMuted: boolean;
  isSpeaking: boolean;
  /** Lo silencie localmente: yo no lo oigo. */
  isLocallyMuted: boolean;
  onToggleLocalMute: () => void;
  /** Cuanto lo oigo (0 a 1). */
  volume: number;
  /** Abre la hoja de volumen de esta persona. */
  onOpenVolume: () => void;
}

function ParticipantTile({
  participant,
  isMuted,
  isSpeaking,
  isLocallyMuted,
  onToggleLocalMute,
  volume,
  onOpenVolume,
}: ParticipantTileProps) {
  const label = participant.isLocal ? 'Tú' : participant.name;
  const initial = participant.name.trim().charAt(0).toUpperCase() || '?';
  return (
    <View
      accessibilityLabel={`${label}${isMuted ? ', micrófono silenciado' : ''}${isSpeaking ? ', hablando' : ''}${isLocallyMuted ? ', silenciado solo para vos' : ''}`}
      style={[styles.tile, isSpeaking && styles.tileSpeaking]}
    >
      {participant.camera ? (
        <VideoTrack
          mirror={participant.isLocal}
          objectFit="cover"
          style={StyleSheet.absoluteFill}
          trackRef={participant.camera.trackRef}
        />
      ) : (
        <View style={styles.avatarWrap}>
          {participant.avatarUrl ? (
            <Image source={{ uri: participant.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.initial]}>
              <Text style={styles.initialText}>{initial}</Text>
            </View>
          )}
        </View>
      )}
      {!participant.isLocal && (
        <View style={styles.tileActions}>
          <Pressable
            accessibilityLabel={`Volumen de ${participant.name}: ${volumePercent(volume)}%`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onOpenVolume}
            style={styles.tileButton}
          >
            <SlidersIcon color={colors.textStrong} size={16} />
          </Pressable>
        <Pressable
          accessibilityLabel={isLocallyMuted ? `Dejar de silenciar a ${participant.name}` : `Silenciar a ${participant.name} (solo para vos)`}
          accessibilityRole="button"
          accessibilityState={{ selected: isLocallyMuted }}
          hitSlop={8}
          onPress={onToggleLocalMute}
          style={[styles.tileButton, isLocallyMuted && styles.localMuteOn]}
        >
          {isLocallyMuted ? <VolumeXIcon color={colors.textStrong} size={16} /> : <VolumeIcon color={colors.textStrong} size={16} />}
        </Pressable>
        </View>
      )}
      <View style={styles.caption}>
        {isMuted && <Text style={styles.mutedIcon}>🔇</Text>}
        {!participant.isLocal && !isLocallyMuted && volume < 1 && (
          <Text style={styles.volumeText}>{volumePercent(volume)}%</Text>
        )}
        <Text numberOfLines={1} style={styles.name}>
          {label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tileActions: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    gap: 6,
  },
  tileButton: {
    padding: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  volumeText: { color: colors.textStrong, fontSize: 11, fontWeight: '700' },
  localMuteOn: { backgroundColor: colors.danger },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 30,
    elevation: 10,
  },
  toggle: {
    alignSelf: 'stretch',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: '#0b0d11',
  },
  toggleText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  container: {
    backgroundColor: '#0b0d11',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: spacing.xs,
  },
  cell: {
    padding: 4,
  },
  tile: {
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.panel,
  },
  tileSpeaking: {
    borderColor: colors.green,
  },
  avatarWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  initial: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  initialText: {
    color: colors.textStrong,
    fontSize: 28,
    fontWeight: '700',
  },
  caption: {
    position: 'absolute',
    left: 6,
    bottom: 4,
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  mutedIcon: {
    fontSize: 11,
  },
  name: {
    flexShrink: 1,
    color: colors.textStrong,
    fontSize: 12,
  },
});
