import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { hasMarkdown, parseMarkdown } from '@discordia/core';

import { colors } from '../theme';
import { CustomEmojiText } from './CustomEmoji';
import { MessageMarkdown } from './MessageMarkdown';

/**
 * Cómo va a quedar el mensaje mientras se escribe: aparece arriba del campo
 * solo si el borrador tiene formato (negrita, código, citas, spoilers...).
 */
export function MarkdownPreview({ text }: { text: string }) {
  if (text.trim().length === 0 || !hasMarkdown(parseMarkdown(text))) return null;
  return (
    <View accessibilityLabel="Vista previa del mensaje" style={styles.preview}>
      <Text style={styles.label}>VISTA PREVIA</Text>
      <ScrollView nestedScrollEnabled style={styles.scroll}>
        <MessageMarkdown
          content={text}
          renderText={(value, key) => <CustomEmojiText key={key} value={value} />}
          textStyle={styles.text}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: {
    backgroundColor: colors.panelElevated,
    borderColor: colors.border,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  label: { color: colors.textTertiary, fontSize: 11, fontWeight: '600', marginBottom: 4 },
  scroll: { maxHeight: 160 },
  text: { color: colors.text, fontSize: 15, lineHeight: 20 },
});
