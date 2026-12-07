import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEmojiCache, serversApi } from '@discordia/core';
import { MessageMarkdown } from '../src/components/MessageMarkdown';
import { CustomEmojiText } from '../src/components/CustomEmoji';
import { messageTextStyle } from '../src/components/messageTextStyle';
import { Platform, StyleSheet } from './nativeTestHost';

vi.mock('react-native', () => import('./nativeTestHost'));
const style = { fontSize: 13, lineHeight: 19, color: '#fff' };
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
beforeEach(resetEmojiCache);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetEmojiCache();
  Platform.OS = 'android';
});
const text = (value: string, key: string) => (
  <CustomEmojiText value={value} key={key} />
);

describe.each(['android', 'ios'])('native emoji metrics on %s', (platform) => {
  it.each(['primera línea\n😀 final', 'texto 👋🏽', '👨‍👩‍👧‍👦🇦🇷', 'dos líneas\n1️⃣'])(
    'keeps full Unicode metrics without changing font size or content: %s',
    (content) => {
      Platform.OS = platform;
      const { container } = render(
        <MessageMarkdown
          content={content}
          textStyle={style}
          renderText={text}
        />,
      );
      const rendered = JSON.parse(
        container
          .querySelector('[data-native-style]')!
          .getAttribute('data-native-style')!,
      );
      expect(rendered.fontSize).toBe(13);
      expect(rendered.lineHeight).toBeUndefined();
      expect(rendered.includeFontPadding).toBe(true);
      expect(rendered.height).toBeUndefined();
      expect(container.textContent).toBe(content);
    },
  );

  it.each([false, true])(
    'lets native inline image metrics fit static/animated=%s, including a second and final line',
    async (animated) => {
      Platform.OS = platform;
      const token = `<${animated ? 'a' : ''}:dance:${id}>`;
      const url = `https://media.test/dance.${animated ? 'gif' : 'png'}`;
      vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({
        emojis: [
          {
            id,
            name: 'dance',
            serverId: 'server',
            animated,
            available: true,
            url,
          },
        ],
      });
      const { rerender, container } = render(
        <MessageMarkdown
          content={`texto\n${token}`}
          textStyle={style}
          renderText={text}
        />,
      );
      const image = await screen.findByRole('img', { name: ':dance:' });
      expect(image).toHaveAttribute('src', url);
      expect(image).toHaveStyle({ width: '32px', height: '32px' });
      expect(
        JSON.parse(
          container
            .querySelector('[data-native-style]')!
            .getAttribute('data-native-style')!,
        ).lineHeight,
      ).toBeUndefined();
      rerender(
        <MessageMarkdown content={token} textStyle={style} renderText={text} />,
      );
      expect(screen.getByRole('img', { name: ':dance:' })).toHaveAttribute(
        'src',
        url,
      );
    },
  );
});

it('preserves ordinary paragraph spacing and flattens only emoji paragraphs, including markdown and quotes', () => {
  const nested = [style, { color: '#abc' }];
  expect(messageTextStyle('ordinary text', nested)).toBe(nested);
  expect(StyleSheet.flatten(messageTextStyle('😀', nested))).toEqual({
    fontSize: 13,
    color: '#abc',
    includeFontPadding: true,
  });
  const { container } = render(
    <MessageMarkdown
      content={'**hola 😀**\n\n> final 😀'}
      textStyle={style}
      renderText={text}
    />,
  );
  const textStyles = [...container.querySelectorAll('[data-native-style]')].map(
    (node) => JSON.parse(node.getAttribute('data-native-style')!),
  );
  expect(
    textStyles.some((s) => s.fontSize === 13 && s.includeFontPadding === true),
  ).toBe(true);
  expect(textStyles.every((s) => s.lineHeight === undefined)).toBe(true);
});
