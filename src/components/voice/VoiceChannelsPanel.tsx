import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Channel, VoicePresenceState } from '@discordia/core';

import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';
import { VoiceParticipantList } from './VoiceParticipantList';

interface VoiceChannelsPanelProps {
  /** Canales de voz del servidor que se esta mirando. */
  channels: readonly Channel[];
  presence: VoicePresenceState;
}

/**
 * "En voz": los canales de voz del servidor que tienen gente (o en los que estoy), con sus
 * participantes. Es el equivalente mobile de la lista de participantes bajo cada canal en la
 * web. Va aparte de la lista de canales porque esa lista tiene filas de alto fijo (el
 * reordenamiento por arrastre depende de eso).
 */
export function VoiceChannelsPanel({ channels, presence }: VoiceChannelsPanelProps) {
  const voice = useVoice();
  const visible = channels.filter(
    (channel) => (presence[channel.id]?.length ?? 0) > 0 || voice.activeChannel?.id === channel.id,
  );
  if (visible.length === 0) return null;

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>EN VOZ</Text>
      <ScrollView nestedScrollEnabled style={styles.scroll}>
        {visible.map((channel) => {
          const isActive = voice.activeChannel?.id === channel.id;
          return (
            <View key={channel.id} style={styles.channel}>
              <Text numberOfLines={1} style={[styles.channelName, isActive && styles.channelActive]}>
                🔊 {channel.name}
              </Text>
              <VoiceParticipantList
                liveMuted={isActive ? voice.liveMuted : undefined}
                liveStreaming={isActive ? voice.liveStreaming : undefined}
                locallyMuted={isActive ? voice.locallyMuted : undefined}
                onToggleLocalMute={isActive ? voice.toggleLocalMute : undefined}
                localVolumes={isActive ? voice.localVolumes : undefined}
                onVolumeChange={isActive ? voice.setLocalVolume : undefined}
                selfId={voice.callParticipants.find((person) => person.isLocal)?.identity}
                onWatchScreen={isActive ? voice.watchScreenShare : undefined}
                participants={presence[channel.id] ?? []}
                speaking={isActive ? voice.speaking : undefined}
              />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panelElevated,
  },
  title: { color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  scroll: { maxHeight: 180 },
  channel: { gap: spacing.xs, marginBottom: spacing.sm },
  channelName: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  channelActive: { color: colors.green },
});
