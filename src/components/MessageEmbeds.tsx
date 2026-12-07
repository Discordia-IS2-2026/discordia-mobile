import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ImageStyle, StyleProp } from 'react-native';

import type { MessageEmbed } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

/** Una imagen ancha (portada) va abajo, a lo ancho; una chica, como miniatura al costado. */
const LARGE_IMAGE_MIN_WIDTH = 400;

const open = (url: string) => {
  void Linking.openURL(url);
};

/** Imagen de otro sitio: si no carga, no deja un hueco. */
function EmbedImage({ uri, style }: { uri: string; style: StyleProp<ImageStyle> }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image
      accessibilityIgnoresInvertColors
      onError={() => setFailed(true)}
      resizeMode="cover"
      source={{ uri }}
      style={style}
    />
  );
}

function LinkCard({ embed, light }: { embed: MessageEmbed; light: boolean }) {
  const image = embed.image;
  const largeImage = image && (image.width ?? 0) >= LARGE_IMAGE_MIN_WIDTH;
  const label = embed.title ?? embed.siteName ?? embed.url;
  return (
    <Pressable
      accessibilityLabel={`Vista previa: ${label}`}
      accessibilityRole="link"
      onPress={() => open(embed.url)}
      style={({ pressed }) => [styles.card, light && styles.cardLight, pressed && styles.pressed]}
      testID="message-embed"
    >
      <View style={styles.row}>
        <View style={styles.texts}>
          {embed.siteName ? (
            <Text numberOfLines={1} style={[styles.site, light && styles.siteLight]}>
              {embed.siteName}
            </Text>
          ) : null}
          {embed.title ? (
            <Text numberOfLines={2} style={[styles.title, light && styles.titleLight]}>
              {embed.title}
            </Text>
          ) : null}
          {embed.description ? (
            <Text numberOfLines={3} style={[styles.description, light && styles.descriptionLight]}>
              {embed.description}
            </Text>
          ) : null}
        </View>
        {image && !largeImage ? <EmbedImage style={styles.thumbnail} uri={image.url} /> : null}
      </View>
      {image && largeImage ? (
        <EmbedImage
          style={[
            styles.cover,
            image.height ? { aspectRatio: (image.width ?? image.height) / image.height } : null,
          ]}
          uri={image.url}
        />
      ) : null}
    </Pressable>
  );
}

/**
 * Vistas previas de los links del mensaje: tarjeta con sitio, título,
 * descripción e imagen (o solo la imagen, si el link es una). Las arma el
 * backend y llegan un momento después del mensaje.
 */
export function MessageEmbeds({ embeds, light = false }: { embeds?: MessageEmbed[]; light?: boolean }) {
  if (!embeds || embeds.length === 0) return null;
  return (
    <View style={styles.list}>
      {embeds.map((embed) =>
        embed.type === 'image' && embed.image ? (
          <Pressable
            accessibilityLabel="Imagen del link"
            accessibilityRole="link"
            key={embed.url}
            onPress={() => open(embed.url)}
          >
            <EmbedImage style={styles.image} uri={embed.image.url} />
          </Pressable>
        ) : (
          <LinkCard embed={embed} key={embed.url} light={light} />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: spacing.xs, gap: spacing.xs },
  card: {
    maxWidth: 320,
    padding: spacing.sm,
    gap: spacing.xs,
    borderLeftWidth: 4,
    borderLeftColor: colors.accent,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  cardLight: { borderLeftColor: 'rgba(255,255,255,0.5)', backgroundColor: 'rgba(0,0,0,0.15)' },
  pressed: { opacity: 0.8 },
  row: { flexDirection: 'row', gap: spacing.sm },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  site: { color: colors.textMuted, fontSize: 12 },
  siteLight: { color: 'rgba(255,255,255,0.75)' },
  title: { color: colors.accentHover, fontSize: 15, fontWeight: '700' },
  titleLight: { color: colors.textStrong },
  description: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  descriptionLight: { color: 'rgba(255,255,255,0.85)' },
  thumbnail: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.panelSunken },
  cover: { width: '100%', minHeight: 120, borderRadius: radius.sm, backgroundColor: colors.panelSunken },
  image: { width: 220, height: 160, borderRadius: radius.md, backgroundColor: colors.panelSunken },
});
