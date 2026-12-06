import { useState } from 'react';
import { Image, Linking, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';

import {
  extractCustomEmojiIds,
  parseCustomEmojiToken,
  splitCustomEmojiText,
  splitLinks,
  useResolvedEmojis,
} from '@discordia/core';

import { colors } from '../theme';

const withEmojis = (value: string, emojis: ReturnType<typeof useResolvedEmojis>, keyPrefix: string) =>
  splitCustomEmojiText(value).map((part, index) => {
    if (part.type === 'text') return part.value;
    const emoji = emojis[part.id];
    return emoji ? (
      <Image
        accessibilityLabel={`:${emoji.name}:`}
        key={`${keyPrefix}emoji-${index}`}
        source={{ uri: emoji.url }}
        style={styles.inline}
      />
    ) : (
      <Text key={`${keyPrefix}emoji-${index}`}>:{part.name}:</Text>
    );
  });

/**
 * Texto con los emojis personalizados (`<:nombre:id>`) como imágenes en línea y
 * las URLs como links (se abren en el navegador). Los emojis eliminados se
 * siguen viendo (servers devuelve su imagen, CA3); los que no existen o todavía
 * no cargaron se ven `:nombre:`.
 */
export function CustomEmojiText({ value, linkStyle }: { value: string; linkStyle?: StyleProp<TextStyle> }) {
  const emojis = useResolvedEmojis(extractCustomEmojiIds(value));
  const pieces = splitLinks(value);
  if (pieces.every((piece) => piece.type === 'text') && splitCustomEmojiText(value).every((part) => part.type === 'text')) {
    return <Text>{value}</Text>;
  }
  return (
    <Text>
      {pieces.map((piece, index) =>
        piece.type === 'link' ? (
          <Text
            accessibilityRole="link"
            key={`link-${index}`}
            onPress={() => void Linking.openURL(piece.url)}
            style={[styles.link, linkStyle]}
          >
            {piece.url}
          </Text>
        ) : (
          withEmojis(piece.value, emojis, `${index}-`)
        ),
      )}
    </Text>
  );
}

/** Emoji de una reacción: Unicode como texto, personalizado como imagen. */
export function ReactionEmoji({ emoji, textStyle, size = 22 }: { emoji: string; textStyle?: object; size?: number }) {
  const custom = parseCustomEmojiToken(emoji);
  const resolved = useResolvedEmojis(custom ? [custom.id] : []);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const found = custom ? resolved[custom.id] : null;
  const name = found?.name ?? custom?.name;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {found && found.url !== failedUrl ? (
        <Image accessibilityLabel={`:${name}:`} onError={() => setFailedUrl(found.url)}
          source={{ uri: found.url }} style={{ width: size, height: size, resizeMode: 'contain' }} />
      ) : (
        <Text accessibilityLabel={custom ? `:${name}:` : undefined} numberOfLines={1}
          style={[textStyle, { fontSize: size, lineHeight: size }]}>{custom ? '?' : emoji}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { width: 32, height: 32, resizeMode: 'contain' },
  link: { color: colors.accentHover, textDecorationLine: 'underline' },
});
