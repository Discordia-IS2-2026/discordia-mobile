import { Image, StyleSheet, Text, View } from 'react-native';
import type { VoiceParticipant } from '@discordia/core';

import { colors, radius, spacing } from '../../theme';
import { toParticipantViews } from '../../voice/voiceLogic';

interface VoiceParticipantListProps {
  participants: readonly VoiceParticipant[];
  /** Estado de microfono en vivo (solo existe para el canal al que estoy conectado). */
  liveMuted?: Readonly<Record<string, boolean>>;
  /** Quien habla ahora (solo existe para el canal al que estoy conectado). */
  speaking?: Readonly<Record<string, boolean>>;
}

/**
 * Quienes estan conectados a un canal de voz (SCRUM-24). El aro verde (SCRUM-66) y el icono
 * de silenciado (SCRUM-23) salen de datos EN VIVO del SFU: ver toParticipantViews.
 */
export function VoiceParticipantList({ participants, liveMuted, speaking }: VoiceParticipantListProps) {
  const views = toParticipantViews(participants, liveMuted, speaking);
  if (views.length === 0) return null;

  return (
    <View accessibilityLabel="Participantes conectados" style={styles.list}>
      {views.map((participant) => (
        <View
          accessibilityLabel={`${participant.name}${participant.muted ? ', micrófono silenciado' : ''}${participant.speaking ? ', hablando' : ''}`}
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
          {participant.muted && (
            <Text accessibilityLabel="Micrófono silenciado" style={styles.mutedIcon}>
              🔇
            </Text>
          )}
        </View>
      ))}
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
  mutedIcon: { fontSize: 14, color: colors.textMuted, borderRadius: radius.sm },
});
