import { StyleSheet } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import { extractCustomEmojiIds } from '@discordia/core';

const UNICODE_EMOJI =
  /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

/** Fixed line-height clips fallback emoji fonts and 32px inline images on wrapped lines. */
export function messageTextStyle(
  content: string,
  style: StyleProp<TextStyle>,
): StyleProp<TextStyle> {
  if (
    !UNICODE_EMOJI.test(content) &&
    extractCustomEmojiIds(content).length === 0
  )
    return style;
  const nativeMetrics = { ...StyleSheet.flatten(style) };
  delete nativeMetrics.lineHeight;
  // Let Android include the fallback font's full ascent/descent at paragraph edges.
  nativeMetrics.includeFontPadding = true;
  return nativeMetrics;
}
