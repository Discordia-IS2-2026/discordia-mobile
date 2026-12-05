import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
  },
}));

import {
  extractEmojis,
  rememberEmojisInText,
  rememberReaction,
  useRecentReactions,
} from '../src/recentReactions';

const PARTY = '<:party_blob:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d>';

describe('extractEmojis (sin Intl.Segmenter, para Hermes)', () => {
  it('encuentra emojis Unicode compuestos y personalizados, en orden', () => {
    expect(
      extractEmojis(`hola 😀 qué tal ${PARTY} ❤️ 👍🏽 🇦🇷 1️⃣ 👨‍👩‍👧 🏴󠁧󠁢󠁳󠁣󠁴󠁿`),
    ).toEqual(['😀', PARTY, '❤️', '👍🏽', '🇦🇷', '1️⃣', '👨‍👩‍👧', '🏴󠁧󠁢󠁳󠁣󠁴󠁿']);
  });

  it('ignora dígitos y símbolos de texto como © o ™', () => {
    expect(extractEmojis('Precio: 100 © 2026 ™ #1 :)')).toEqual([]);
  });
});

describe('emojis recientes', () => {
  it('suma los emojis escritos en un mensaje, adelante de las reacciones, y los guarda', async () => {
    const { result } = renderHook(() => useRecentReactions());
    act(() => rememberReaction('🎉'));
    act(() => rememberEmojisInText('listo 🔥 dale 😂 🔥'));
    expect(result.current.slice(0, 3)).toEqual(['🔥', '😂', '🎉']);
    await waitFor(() =>
      expect(JSON.parse(storage.get('discordia:recent-reactions') ?? '[]').slice(0, 3)).toEqual([
        '🔥',
        '😂',
        '🎉',
      ]),
    );
  });

  it('un mensaje sin emojis no cambia la lista', () => {
    const { result } = renderHook(() => useRecentReactions());
    act(() => rememberReaction('🎉'));
    const before = result.current;
    act(() => rememberEmojisInText('sin emojis'));
    expect(result.current).toBe(before);
  });
});
