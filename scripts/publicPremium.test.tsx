import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AuthContext,
  billingApi,
  configureDiscordia,
  createMemoryStorage,
  storeSession,
} from '@discordia/core';
import type { AuthContextValue, PublicPremiumBadge } from '@discordia/core';
import { usePublicPremiumBadges } from '../src/premium/usePublicPremiumBadges';
import { setAppState } from './nativeTestHost';
vi.mock('react-native', () => import('./nativeTestHost'));
let actor: string;
let serial = 0;
function session(id: string) {
  actor = id;
  storeSession({
    user: { id, name: 'Me', email: 'me@example.test', role: 'user', created_at: '' },
    access_token: 'jwt',
    refresh_token: 'r',
    expires_in: 3600,
  });
}
function Wrapper({ children }: PropsWithChildren) {
  const value: AuthContextValue = {
    user: { id: actor, name: 'Me', email: 'me@example.test', role: 'user', created_at: '' },
    accessToken: 'jwt',
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
    updateUser: vi.fn(),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
beforeEach(() => {
  configureDiscordia({
    apiUrl: 'https://gateway.test',
    messagingUrl: 'https://gateway.test',
    storage: createMemoryStorage(),
  });
  session(`badge-viewer-${++serial}`);
  vi.spyOn(billingApi, 'getPublicBadges').mockImplementation(async (ids) =>
    ids.map((userId) => ({ userId, premium: true })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('batches loaded members in chunks of 100, deduplicates and only requests new IDs on pagination', async () => {
  const ids = Array.from({ length: 101 }, (_, index) => `user-${index}`);
  const { result, rerender } = renderHook(({ ids }) => usePublicPremiumBadges(ids), {
    wrapper: Wrapper,
    initialProps: { ids },
  });
  await waitFor(() => expect(result.current.badges.size).toBe(101));
  expect(billingApi.getPublicBadges).toHaveBeenCalledTimes(2);
  expect(vi.mocked(billingApi.getPublicBadges).mock.calls.map((call) => call[0].length)).toEqual([
    100, 1,
  ]);
  rerender({ ids: [...ids, ids[0], 'new-user'] });
  await waitFor(() => expect(result.current.badges.size).toBe(102));
  expect(billingApi.getPublicBadges).toHaveBeenLastCalledWith(['new-user']);
});

it('never borrows the previous profile badge and discards late responses after a profile/account change', async () => {
  let resolve!: (badges: PublicPremiumBadge[]) => void;
  vi.mocked(billingApi.getPublicBadges).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { result, rerender } = renderHook(({ ids }) => usePublicPremiumBadges(ids), {
    wrapper: Wrapper,
    initialProps: { ids: ['old'] },
  });
  session('different-viewer');
  vi.mocked(billingApi.getPublicBadges).mockResolvedValueOnce([{ userId: 'new', premium: false }]);
  rerender({ ids: ['new'] });
  expect(result.current.badges.size).toBe(0);
  await waitFor(() => expect(result.current.badges.get('new')).toBe(false));
  await act(async () => resolve([{ userId: 'old', premium: true }]));
  expect(result.current.badges.has('old')).toBe(false);
});

it('treats a network failure as unknown and supports retry without affecting the member list', async () => {
  vi.mocked(billingApi.getPublicBadges).mockRejectedValueOnce(new Error('offline'));
  const { result } = renderHook(() => usePublicPremiumBadges(['person']), { wrapper: Wrapper });
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.badges.has('person')).toBe(false);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.badges.get('person')).toBe(true));
});

it('expires and revalidates visible badges, stops timers on unmount and refreshes on foreground', async () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(() => usePublicPremiumBadges(['person']), {
    wrapper: Wrapper,
  });
  await act(async () => {});
  expect(result.current.badges.get('person')).toBe(true);
  vi.mocked(billingApi.getPublicBadges).mockResolvedValue([{ userId: 'person', premium: false }]);
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  expect(result.current.badges.get('person')).toBe(false);
  await act(async () => {
    setAppState('background');
    setAppState('active');
  });
  expect(billingApi.getPublicBadges).toHaveBeenCalledTimes(3);
  unmount();
  await act(async () => vi.advanceTimersByTimeAsync(60000));
  expect(billingApi.getPublicBadges).toHaveBeenCalledTimes(3);
});
