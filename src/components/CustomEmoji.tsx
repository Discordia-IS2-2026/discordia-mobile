import { Image, StyleSheet, Text } from 'react-native';

import {
  extractCustomEmojiIds,
  parseCustomEmojiToken,
  splitCustomEmojiText,
  useResolvedEmojis,
} from '@discordia/core';

/**
 * Texto con los emojis personalizados (`<:nombre:id>`) como imágenes en línea.
 * Los eliminados se siguen viendo (servers devuelve su imagen, CA3); los que no
 * existen o todavía no cargaron se ven `:nombre:`.
 */
export function CustomEmojiText({ value }: { value: string }) {
  const emojis = useResolvedEmojis(extractCustomEmojiIds(value));
  const parts = splitCustomEmojiText(value);
  if (parts.every((part) => part.type === 'text')) return <Text>{value}</Text>;
  return (
    <Text>
      {parts.map((part, index) => {
        if (part.type === 'text') return part.value;
        const emoji = emojis[part.id];
        return emoji ? (
          <Image
            accessibilityLabel={`:${emoji.name}:`}
            key={`emoji-${index}`}
            source={{ uri: emoji.url }}
            style={styles.inline}
          />
        ) : (
          <Text key={`emoji-${index}`}>:{part.name}:</Text>
        );
      })}
    </Text>
  );
}

/** Emoji de una reacción: Unicode como texto, personalizado como imagen. */
export function ReactionEmoji({ emoji, textStyle }: { emoji: string; textStyle?: object }) {
  const custom = parseCustomEmojiToken(emoji);
  const resolved = useResolvedEmojis(custom ? [custom.id] : []);
  if (!custom) return <Text style={textStyle}>{emoji}</Text>;
  const found = resolved[custom.id];
  return found ? (
    <Image accessibilityLabel={`:${found.name}:`} source={{ uri: found.url }} style={styles.reaction} />
  ) : (
    <Text style={textStyle}>:{custom.name}:</Text>
  );
}

const styles = StyleSheet.create({
  inline: { width: 32, height: 32, resizeMode: 'contain' },
  reaction: { width: 22, height: 22, resizeMode: 'contain' },
});
