import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as Core from '@discordia/core';
import {
  ApiError,
  getCachedEmoji,
  resetEmojiCache,
  serversApi,
} from '@discordia/core';
import { useReactionEmojis } from '../src/useReactionEmojis';
import {
  ReactionNotice,
  useReactionNotice,
} from '../src/components/ReactionNotice';
import { EmojiPicker } from '../src/components/EmojiPicker';
import { Pressable, Text } from './nativeTestHost';

vi.mock('@discordia/core', async (original) => ({
  ...(await original<typeof Core>()),
  useAuth: () => ({ user: { id: 'actor' } }),
}));
vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const state = vi.hoisted(() => ({
  servers: [{ id: 'origin' }],
  premium: false,
  refresh: vi.fn(async () => null),
}));
vi.mock('../src/servers', () => ({
  useServers: () => ({ servers: state.servers }),
}));
vi.mock('../src/premium/PremiumProvider', () => ({
  usePremium: () => ({ isPremium: state.premium, refresh: state.refresh }),
}));
const emoji = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'dance',
  serverId: 'origin',
  url: 'https://media.test/dance.gif',
  animated: true,
  createdAt: '',
  createdBy: 'actor',
};
const token = `<a:dance:${emoji.id}>`;

beforeEach(() => {
  resetEmojiCache();
  state.servers = [{ id: 'origin' }];
  state.premium = false;
  state.refresh.mockClear();
  vi.spyOn(serversApi, 'listEmojis').mockImplementation(async (serverId) => ({
    serverId,
    emojis: serverId === 'origin' ? [emoji] : [],
    capacity: 50,
    canManage: false,
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetEmojiCache();
});

it('requires membership and Premium in DMs and never authorizes from historical metadata', async () => {
  const { result, rerender } = renderHook(() => useReactionEmojis(null));
  await waitFor(() => expect(result.current.emojis).toHaveLength(1));
  expect(result.current.access(token)).toBe('premium');
  state.premium = true;
  rerender();
  expect(result.current.access(token)).toBe('allowed');
  state.servers = [];
  rerender();
  expect(result.current.access(token)).toBe('unavailable');
  expect(getCachedEmoji(emoji.id)?.url).toBe(emoji.url);
  expect(result.current.access('👍')).toBe('allowed');
});

it('removes unavailable emojis from selection after a rejection, keeping their historical image', async () => {
  const { result } = renderHook(() => useReactionEmojis('origin'));
  await waitFor(() => expect(result.current.access(token)).toBe('allowed'));
  act(() =>
    result.current.reject(
      token,
      new ApiError('unknown', 422, { code: 'unknown_emoji' }),
    ),
  );
  expect(result.current.emojis).toHaveLength(0);
  expect(getCachedEmoji(emoji.id)?.url).toBe(emoji.url);
});

it('renders a Premium lock in the picker and never calls selection for disabled custom emojis', () => {
  const onSelect = vi.fn();
  render(
    <EmojiPicker
      visible
      recentEmojis={[]}
      customEmojis={[emoji]}
      onClose={vi.fn()}
      onSelect={onSelect}
      isCustomEmojiLocked={() => true}
    />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Emojis del servidor' }));
  const locked = screen.getByRole('button', {
    name: ':dance:, requiere Premium',
  });
  expect(locked).toHaveAttribute('aria-disabled', 'true');
  expect(locked).toHaveTextContent('🔒');
  fireEvent.click(locked);
  expect(onSelect).not.toHaveBeenCalled();
});

it('replaces repeated notices and expires them after three seconds', () => {
  vi.useFakeTimers();
  function Example() {
    const notice = useReactionNotice('conversation');
    return (
      <>
        <Pressable
          accessibilityLabel="Notify"
          onPress={() => notice.show('Revisá tu conexión')}
        >
          <Text>Notify</Text>
        </Pressable>
        <ReactionNotice message={notice.message} />
      </>
    );
  }
  render(<Example />);
  fireEvent.click(screen.getByRole('button', { name: 'Notify' }));
  act(() => vi.advanceTimersByTime(2000));
  fireEvent.click(screen.getByRole('button', { name: 'Notify' }));
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  act(() => vi.advanceTimersByTime(2999));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('locks a stale Premium entitlement after a backend rejection and refreshes benefits', async () => {
  state.premium = true;
  const {result} = renderHook(() => useReactionEmojis(null));
  await waitFor(() => expect(result.current.access(token)).toBe('allowed'));
  act(() => result.current.reject(token, new ApiError('forbidden', 403, {code: 'premium_required'})));
  expect(result.current.access(token)).toBe('premium');
  expect(state.refresh).toHaveBeenCalledTimes(1);
});
