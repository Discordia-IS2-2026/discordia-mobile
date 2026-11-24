import { useState } from 'react';
import { Alert, Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { getUserErrorMessage, invitesApi } from '@discordia/core';
import type { InvitePreview } from '@discordia/core';

import { getJoinErrorMessage } from '../bans';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { ArrowLeftIcon } from './icons';

interface JoinServerModalProps {
  onClose: () => void;
  /**
   * Si viene, muestra la flecha "Atrás" (se abrió desde "Crear servidor" y
   * vuelve a las plantillas). Desde Home se abre sin ella.
   */
  onBack?: () => void;
}

function ServerAvatar({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  if (iconUrl) return <Image source={{ uri: iconUrl }} style={styles.avatarImage} />;
  return (
    <View style={styles.avatar}>
      <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** Unirse con un código de invitación: primero la vista previa, después unirse. */
export function JoinServerModal({ onClose, onBack }: JoinServerModalProps) {
  const { go } = useNav();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  async function handlePreview() {
    if (!code.trim() || isLoading) return;
    setError(null);
    setIsLoading(true);
    setPreview(null);
    try {
      setPreview(await invitesApi.preview(code.trim()));
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'Ese código de invitación no es válido.'));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleJoin() {
    if (!code.trim() || isJoining) return;
    setError(null);
    setIsJoining(true);
    try {
      const result = await invitesApi.join(code.trim());
      onClose();
      go({
        name: 'server',
        server: { id: result.serverId, name: preview?.serverName ?? 'Servidor', iconUrl: preview?.serverIconUrl ?? null, ownerId: '' },
        key: Date.now(),
        openDefaultChannel: true,
      });
    } catch (caught) {
      setError(getJoinErrorMessage(caught));
    } finally {
      setIsJoining(false);
    }
  }

  return (
    <Modal animationType="fade" onRequestClose={onBack ?? onClose} transparent visible>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {onBack ? (
            <Pressable
              accessibilityLabel="Atrás"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                if (!code.trim()) {
                  onBack();
                  return;
                }
                Alert.alert('¿Descartar el código?', 'Vas a volver a las plantillas.', [
                  { text: 'Seguir acá', style: 'cancel' },
                  { text: 'Volver', onPress: onBack },
                ]);
              }}
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            >
              <ArrowLeftIcon color={colors.textMuted} size={16} />
              <Text style={styles.backButtonText}>Atrás</Text>
            </Pressable>
          ) : null}
          <Text style={styles.modalTitle}>Unirse a un servidor</Text>
          <Text style={styles.modalHint}>
            Ingresa el código de invitación que te compartió el dueño del servidor.
          </Text>
          <Text style={styles.label}>Código de invitación</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={(value) => {
              setCode(value);
              setPreview(null);
            }}
            onSubmitEditing={handlePreview}
            placeholder="abcd-efgh"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            value={code}
          />

          {preview && (
            <View style={styles.preview}>
              <ServerAvatar name={preview.serverName} iconUrl={preview.serverIconUrl} />
              <View style={styles.previewInfo}>
                <Text style={styles.previewName}>{preview.serverName}</Text>
                <Text style={styles.previewMeta}>Vas a ver sus canales y unirte a la conversación.</Text>
              </View>
            </View>
          )}

          {error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}

          <View style={styles.modalActions}>
            <Pressable onPress={onClose} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </Pressable>
            {preview ? (
              <Pressable
                disabled={isJoining}
                onPress={handleJoin}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>{isJoining ? 'Uniendo...' : 'Unirme'}</Text>
              </Pressable>
            ) : (
              <Pressable
                disabled={isLoading || !code.trim()}
                onPress={handlePreview}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>{isLoading ? 'Buscando...' : 'Ver código'}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  modalTitle: {
    color: colors.textStrong,
    fontSize: 18,
    fontWeight: '800',
  },
  modalHint: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
    marginTop: spacing.sm,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  secondaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  previewInfo: {
    flex: 1,
  },
  previewName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  previewMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    marginBottom: spacing.md,
    paddingVertical: spacing.xs,
  },
  backButtonText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarImage: {
    width: 40,
    height: 40,
    borderRadius: radius.lg,
  },
  avatarText: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
});
