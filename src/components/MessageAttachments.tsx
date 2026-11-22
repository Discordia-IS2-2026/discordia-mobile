import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatFileSize, isImageAttachment, isVideoAttachment } from '@discordia/core';
import type { AttachmentFile, MessageAttachment } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { FileTextIcon, VideoIcon, XIcon } from './icons';

/** Lo mínimo para mostrar un adjunto: uno enviado (url) o uno subiéndose (vista previa). */
interface DisplayAttachment {
  key: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  url?: string;
}

export const sentAttachments = (attachments: MessageAttachment[] | undefined): DisplayAttachment[] =>
  (attachments ?? []).map((item) => ({ ...item, key: item.url }));

export const pendingAttachments = (attachments: AttachmentFile[] | undefined): DisplayAttachment[] =>
  (attachments ?? []).map((item) => ({
    key: item.id,
    name: item.name,
    contentType: item.contentType,
    sizeBytes: item.sizeBytes,
    url: item.previewUrl,
  }));

const open = (url: string | undefined) => {
  if (url) void Linking.openURL(url);
};

/** Adjuntos de un mensaje: imágenes en línea y el resto como tarjeta que abre el archivo. */
export function MessageAttachments({
  attachments,
  pending = false,
}: {
  attachments: DisplayAttachment[];
  /** Pendiente de envío: todavía no hay URL pública para abrir. */
  pending?: boolean;
}) {
  if (attachments.length === 0) return null;
  return (
    <View style={styles.list}>
      {attachments.map((item) =>
        isImageAttachment(item.contentType) && item.url ? (
          <Pressable
            accessibilityLabel={`Abrir ${item.name}`}
            accessibilityRole="imagebutton"
            disabled={pending}
            key={item.key}
            onPress={() => open(item.url)}
          >
            <Image
              accessibilityIgnoresInvertColors
              resizeMode="cover"
              source={{ uri: item.url }}
              style={[styles.image, pending && styles.pending]}
            />
          </Pressable>
        ) : (
          <Pressable
            accessibilityLabel={`${isVideoAttachment(item.contentType) ? 'Reproducir' : 'Abrir'} ${item.name}, ${formatFileSize(item.sizeBytes)}`}
            accessibilityRole="button"
            disabled={pending || !item.url}
            key={item.key}
            onPress={() => open(item.url)}
            style={({ pressed }) => [styles.card, pressed && styles.pressed, pending && styles.pending]}
          >
            <View style={styles.fileIcon}>
              {/* Videos: abren el reproductor del sistema (sin expo-video por ahora). */}
              {isVideoAttachment(item.contentType) ? (
                <VideoIcon color={colors.textSecondary} size={20} />
              ) : (
                <FileTextIcon color={colors.textSecondary} size={20} />
              )}
            </View>
            <View style={styles.fileText}>
              <Text numberOfLines={1} style={styles.fileName}>
                {item.name}
              </Text>
              <Text style={styles.fileSize}>{formatFileSize(item.sizeBytes)}</Text>
            </View>
          </Pressable>
        ),
      )}
    </View>
  );
}

/** Bandeja del composer: lo elegido para el próximo envío, con opción de quitarlo. */
export function AttachmentTray({
  attachments,
  onRemove,
}: {
  attachments: AttachmentFile[];
  onRemove: (id: string) => void;
}) {
  if (attachments.length === 0) return null;
  return (
    <View accessibilityLabel="Archivos adjuntos" style={styles.tray} testID="attachment-tray">
      {attachments.map((item) => (
        <View key={item.id} style={styles.trayItem}>
          {item.previewUrl ? (
            <Image source={{ uri: item.previewUrl }} style={styles.trayThumb} />
          ) : (
            <View style={[styles.trayThumb, styles.fileIcon]}>
              {isVideoAttachment(item.contentType) ? (
                <VideoIcon color={colors.textSecondary} size={18} />
              ) : (
                <FileTextIcon color={colors.textSecondary} size={18} />
              )}
            </View>
          )}
          <View style={styles.fileText}>
            <Text numberOfLines={1} style={styles.trayName}>
              {item.name}
            </Text>
            <Text style={styles.fileSize}>{formatFileSize(item.sizeBytes)}</Text>
          </View>
          <Pressable
            accessibilityLabel={`Quitar ${item.name}`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => onRemove(item.id)}
            style={styles.remove}
          >
            <XIcon color={colors.textStrong} size={12} strokeWidth={2} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: spacing.xs, gap: spacing.xs, flexDirection: 'row', flexWrap: 'wrap' },
  image: {
    width: 220,
    height: 160,
    borderRadius: radius.md,
    backgroundColor: colors.panelSunken,
  },
  pending: { opacity: 0.6 },
  pressed: { opacity: 0.8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    width: 240,
    maxWidth: '100%',
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fileIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelSunken,
  },
  fileText: { flex: 1, minWidth: 0 },
  fileName: { color: colors.text, fontSize: 14 },
  fileSize: { color: colors.textTertiary, fontSize: 12 },
  tray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  trayItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    width: 168,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  trayThumb: { width: 36, height: 36, borderRadius: radius.sm },
  trayName: { color: colors.text, fontSize: 12 },
  remove: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.danger,
  },
});
