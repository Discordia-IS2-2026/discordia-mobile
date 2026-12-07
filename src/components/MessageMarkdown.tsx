import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';

import { hasMarkdown, highlightCode, markdownInlineText, parseMarkdown } from '@discordia/core';
import type { CodeTokenType, MarkdownInline } from '@discordia/core';

import { messageTextStyle } from './messageTextStyle';
import { colors } from '../theme';

interface MessageMarkdownProps {
  content: string;
  /** Estilo del texto del mensaje (párrafos y citas). */
  textStyle?: StyleProp<TextStyle>;
  selectable?: boolean;
  /**
   * Texto sin formato (menciones, emojis y links incluidos): lo resuelve cada
   * pantalla como antes del markdown.
   */
  renderText: (value: string, key: string) => ReactNode;
}

const MONOSPACE = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

const tokenStyle: Record<CodeTokenType, TextStyle | undefined> = {
  plain: undefined,
  comment: { color: colors.textTertiary, fontStyle: 'italic' },
  string: { color: '#6ee7b7' },
  number: { color: '#fcd34d' },
  literal: { color: '#fcd34d' },
  keyword: { color: '#e879f9' },
  function: { color: '#a5b4fc' },
};

// Mientras está tapado se muestra el texto plano: las menciones y emojis, con un largo parecido.
const hiddenText = (nodes: MarkdownInline[]) =>
  markdownInlineText(nodes)
    .replace(/<@&?[0-9a-fA-F-]{36}>/g, '@usuario')
    .replace(/<a?:[A-Za-z0-9_]{2,32}:[0-9a-fA-F-]{36}>/g, '◼');

function Spoiler({ nodes, children }: { nodes: MarkdownInline[]; children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  if (revealed) return <Text style={styles.spoilerRevealed}>{children}</Text>;
  return (
    <Text
      accessibilityLabel="Spoiler: tocá para verlo"
      accessibilityRole="button"
      onPress={() => setRevealed(true)}
      style={styles.spoilerHidden}
    >
      {hiddenText(nodes)}
    </Text>
  );
}

/**
 * Texto de un mensaje con markdown: negrita, cursiva, subrayado, tachado,
 * spoilers (se tocan para verlos), código en línea, bloques de código con
 * resaltado y citas. Un mensaje sin formato queda como un único `<Text>`.
 */
export function MessageMarkdown({ content, textStyle, selectable, renderText }: MessageMarkdownProps) {
  const blocks = parseMarkdown(content);
  if (!hasMarkdown(blocks)) {
    return (
      <Text selectable={selectable} style={messageTextStyle(content, textStyle)}>
        {renderText(content, 't')}
      </Text>
    );
  }

  const renderInline = (nodes: MarkdownInline[], key: string): ReactNode[] =>
    nodes.map((node, index) => {
      const nodeKey = `${key}.${index}`;
      switch (node.type) {
        case 'text':
          return <Fragment key={nodeKey}>{renderText(node.value, nodeKey)}</Fragment>;
        case 'code':
          return (
            <Text key={nodeKey} style={styles.inlineCode}>
              {node.value}
            </Text>
          );
        case 'spoiler':
          return (
            <Spoiler key={nodeKey} nodes={node.children}>
              {renderInline(node.children, nodeKey)}
            </Spoiler>
          );
        default:
          return (
            <Text key={nodeKey} style={styles[node.type]}>
              {renderInline(node.children, nodeKey)}
            </Text>
          );
      }
    });

  return (
    <View style={styles.blocks}>
      {blocks.map((block, index) => {
        const key = `b${index}`;
        if (block.type === 'codeBlock') {
          return (
            <View accessibilityLabel={block.language ? `Código ${block.language}` : 'Código'} key={key} style={styles.codeBlock}>
              <Text selectable style={messageTextStyle(block.code, styles.codeText)}>
                {highlightCode(block.code, block.language).map((token, tokenIndex) => (
                  <Text key={tokenIndex} style={tokenStyle[token.type]}>
                    {token.value}
                  </Text>
                ))}
              </Text>
            </View>
          );
        }
        if (block.type === 'quote') {
          return (
            <View key={key} style={styles.quote}>
              <View style={styles.quoteBar} />
              <Text selectable={selectable} style={[messageTextStyle(markdownInlineText(block.children), textStyle), styles.quoteText]}>
                {renderInline(block.children, key)}
              </Text>
            </View>
          );
        }
        return (
          <Text key={key} selectable={selectable} style={messageTextStyle(markdownInlineText(block.children), textStyle)}>
            {renderInline(block.children, key)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: { gap: 2 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
  strike: { textDecorationLine: 'line-through' },
  inlineCode: {
    fontFamily: MONOSPACE,
    fontSize: 13,
    backgroundColor: colors.panelSunken,
    color: colors.text,
  },
  spoilerHidden: { backgroundColor: colors.borderStrong, color: colors.borderStrong },
  spoilerRevealed: { backgroundColor: 'rgba(255,255,255,0.08)' },
  codeBlock: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    marginVertical: 2,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  codeText: { color: colors.text, fontFamily: MONOSPACE, fontSize: 13, lineHeight: 18 },
  quote: { flexDirection: 'row', gap: 8 },
  quoteBar: { width: 3, borderRadius: 2, backgroundColor: colors.borderStrong },
  quoteText: { flex: 1 },
});
