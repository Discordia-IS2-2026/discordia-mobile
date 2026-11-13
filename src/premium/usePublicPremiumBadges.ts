import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { billingApi, getStoredSession, useAuth } from '@discordia/core';

const TTL = 30_000;
interface Entry {
  value?: boolean;
  until: number;
  pending?: Promise<void>;
}
const cache = new Map<string, Entry>();
const keyOf = (actor: string, id: string) => `${actor}:${id}`;

async function read(actor: string, ids: string[], force: boolean) {
  // Keep the entries for this read even if the bounded shared cache evicts them.
  const scopedEntries = new Map(ids.map((id) => [id, cache.get(keyOf(actor, id))]));
  const missing = ids.filter((id) => {
    const item = scopedEntries.get(id);
    return (
      !item?.pending && (force || !item || item.value === undefined || item.until <= Date.now())
    );
  });
  for (let offset = 0; offset < missing.length; offset += 100) {
    const chunk = missing.slice(offset, offset + 100);
    const until = Date.now() + TTL;
    const entries = new Map(chunk.map((id) => [id, { until } as Entry]));
    const pending = billingApi
      .getPublicBadges(chunk)
      .then((badges) => {
        if (getStoredSession()?.user.id !== actor || until <= Date.now())
          throw new Error('stale badges');
        badges.forEach((badge) => {
          entries.get(badge.userId)!.value = badge.premium;
        });
      })
      .finally(() => {
        entries.forEach((entry) => {
          entry.pending = undefined;
        });
      });
    entries.forEach((entry, id) => {
      entry.pending = pending;
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
      cache.set(keyOf(actor, id), entry);
      scopedEntries.set(id, entry);
    });
  }
  await Promise.all(ids.map((id) => scopedEntries.get(id)?.pending));
  const values = ids.map((id) => {
    const entry = scopedEntries.get(id);
    if (entry?.value === undefined || entry.until <= Date.now()) throw new Error('unknown badge');
    return [id, entry.value] as const;
  });
  return {
    badges: new Map(values),
    until: Math.min(...ids.map((id) => scopedEntries.get(id)!.until)),
  };
}

/** Shared actor/target cache for profiles and paginated member lists. Native lifecycle only. */
export function usePublicPremiumBadges(userIds: readonly string[]) {
  const actor = useAuth().user?.id;
  const idsKey = JSON.stringify([...new Set(userIds.map((id) => id.toLowerCase()))].sort());
  const key = `${actor ?? ''}:${idsKey}`;
  const [state, setState] = useState({ key: '', badges: new Map<string, boolean>(), error: false });
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const ids: string[] = JSON.parse(idsKey);
    if (!actor || !ids.length) return;
    let disposed = false;
    let sequence = 0;
    let active = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    let timer: ReturnType<typeof setTimeout>;
    const load = async (force: boolean) => {
      clearTimeout(timer);
      const ticket = ++sequence;
      setState({ key, badges: new Map(), error: false });
      try {
        const { badges, until } = await read(actor, ids, force);
        if (disposed || ticket !== sequence || getStoredSession()?.user.id !== actor) return;
        setState({ key, badges, error: false });
        if (active) timer = setTimeout(() => void load(true), Math.max(0, until - Date.now()));
      } catch {
        if (!disposed && ticket === sequence) setState({ key, badges: new Map(), error: true });
      }
    };
    void load(revision > 0);
    const listener = AppState.addEventListener('change', (status) => {
      active = status === 'active';
      clearTimeout(timer);
      if (active) void load(true);
    });
    return () => {
      disposed = true;
      sequence++;
      clearTimeout(timer);
      listener.remove();
    };
  }, [actor, idsKey, key, revision]);
  return {
    badges: state.key === key ? state.badges : new Map<string, boolean>(),
    error: state.key === key && state.error,
    retry,
  };
}
