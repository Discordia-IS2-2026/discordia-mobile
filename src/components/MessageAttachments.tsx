import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import {
  formatFileSize,
  gifAsAttachment,
  isImageAttachment,
  isVideoAttachment,
  normalizeAttachmentType,
} from '@discordia/core';
import type { AttachmentFile, Gif, MessageAttachment } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { FileTextIcon, VideoIcon, XIcon } from './icons';
import { AttachmentImage } from './AttachmentImage';
import type { ViewableImage } from './AttachmentImage';
import { AttachmentImageViewer } from './AttachmentImageViewer';
import { buildConfig } from '../config';

/** Lo mínimo para mostrar un adjunto: uno enviado (url) o uno subiéndose (vista previa). */
interface DisplayAttachment {
  key: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  url?: string;
  /** `'gif'`: GIF de GIPHY. Se muestra `gifUrl` (el Image anima GIFs, no MP4). */
  kind?: 'gif';
  gifUrl?: string;
  stillUrl?: string;
  width?: number;
  height?: number;
}

const GIF_MAX_WIDTH = 240;
const GIF_MAX_HEIGHT = 200;

/** Tamaño del GIF escalado a la caja máxima, con su proporción (si se conoce). */
export const gifSize = (item: Pick<DisplayAttachment, 'width' | 'height'>) => {
  if (!item.width || !item.height || !Number.isFinite(item.width) || !Number.isFinite(item.height) || item.width < 0 || item.height < 0) return { width: GIF_MAX_WIDTH, height: 160 };
  const scale = Math.min(1, GIF_MAX_WIDTH / item.width, GIF_MAX_HEIGHT / item.height);
  return { width: Math.round(item.width * scale), height: Math.round(item.height * scale) };
};

export const sentAttachments = (attachments: MessageAttachment[] | undefined): DisplayAttachment[] =>
  (attachments ?? []).map((item) => ({ ...item, key: item.url }));

/** Lo que se está enviando: el GIF elegido o los archivos con su vista previa local. */
export const pendingAttachments = (
  attachments: AttachmentFile[] | undefined,
  gif?: Gif,
): DisplayAttachment[] =>
  gif
    ? [{ ...gifAsAttachment(gif), key: `gif-${gif.id}` }]
    : (attachments ?? []).map((item) => ({
    key: item.id,
    name: item.name,
    contentType: item.contentType,
    sizeBytes: item.sizeBytes,
    url: item.previewUrl,
  }));

const open = (url: string | undefined) => {
  if (url) void Linking.openURL(url);
};

const viewableImage = (item: DisplayAttachment): ViewableImage | null => {
  const uri = item.kind === 'gif' ? item.gifUrl || item.stillUrl : item.url;
  const contentType = normalizeAttachmentType(item.contentType.split(';')[0].trim());
  if (!uri || (item.kind !== 'gif' && !isImageAttachment(contentType))) return null;
  return {
    uri: uri.startsWith('/') ? new URL(uri, buildConfig().apiUrl).href : uri,
    name: item.name, contentType: item.kind === 'gif' ? 'image/gif' : contentType,
    width: item.width, height: item.height,
  };
};

/** Adjuntos de un mensaje: imágenes en línea y el resto como tarjeta que abre el archivo. */
export function MessageAttachments({
  attachments,
  pending = false,
}: {
  attachments: DisplayAttachment[];
  /** Pendiente: permite ver la imagen local, pero no abrir otros archivos externos. */
  pending?: boolean;
}) {
  const [viewing, setViewing] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const images = attachments.map(viewableImage).filter((image): image is ViewableImage => image !== null);
  const selected = images.find((image) => image.uri === viewing);
  if (attachments.length === 0) return null;
  return (
    <View style={styles.list}>
      {selected && <AttachmentImageViewer key={selected.uri} image={selected} onClose={() => setViewing(null)}
        onPrevious={images.indexOf(selected) > 0 ? () => setViewing(images[images.indexOf(selected) - 1].uri) : undefined}
        onNext={images.indexOf(selected) < images.length - 1 ? () => setViewing(images[images.indexOf(selected) + 1].uri) : undefined} />}
      {attachments.map((item) => {
        const image = viewableImage(item);
        const bounds = gifSize(item);
        const previewWidth = Math.min(bounds.width, Math.max(80, width - 112));
        return image ? (
          <Pressable
            accessibilityLabel={`Abrir ${item.name}`}
            accessibilityRole="imagebutton"
            key={item.key}
            onPress={() => setViewing(image.uri)}
            style={[styles.image, { width: previewWidth, maxWidth: '100%', aspectRatio: bounds.width / bounds.height }, pending && styles.pending]}
          >
            <View style={StyleSheet.absoluteFill} accessibilityLabel={item.kind === 'gif' ? `GIF: ${item.name}` : undefined}>
              <AttachmentImage key={image.uri} image={image} />
              {item.kind === 'gif' && <Text style={styles.gifBadge}>GIF</Text>}
            </View>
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
        );
      })}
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
  // Stretch can collapse aspect-ratio tiles whose children are all absolute.
  list: { marginTop: spacing.xs, gap: spacing.xs, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  image: {
    borderRadius: radius.md,
    backgroundColor: colors.panelSunken,
    overflow: 'hidden',
  },
  pending: { opacity: 0.6 },
  gifBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    overflow: 'hidden',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    color: '#ffffff',
    backgroundColor: 'rgba(0,0,0,0.6)',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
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
