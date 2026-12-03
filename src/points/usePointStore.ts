import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ApiError, getStoredSession } from '@discordia/core';
import { pointsApi } from './api';
import type { PointMovement, PointPackage, PointPurchase, PointWallet } from './api';
import { credited, payable, pending, pointsError, recoverable } from './state';
import type { PointOperation } from './state';
import {
  dismissPointNotice,
  readPointState,
  savePointIntent,
  registerPointNoticeIntent,
  observePointNotice,
} from './storage';

export function usePointStore(actor: string) {
  const [operations, setOperations] = useState<PointOperation[]>([]);
  const rows = useRef(operations);
  const [packages, setPackages] = useState<PointPackage[]>([]);
  const [wallet, setWallet] = useState<PointWallet | null>(null);
  const [movements, setMovements] = useState<PointMovement[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [discovering, setDiscovering] = useState(true);
  const [paging, setPaging] = useState(false);
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [creatingPackageId, setCreatingPackageId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readErrors, setReadErrors] = useState<string[]>([]);
  const [purchasesError, setPurchasesError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const session = useRef(new AbortController());
  const current = useCallback(
    (signal: AbortSignal) => !signal.aborted && getStoredSession()?.user.id === actor,
    [actor],
  );
  const posting = useRef(false),
    opening = useRef(false),
    pagingRef = useRef(false),
    cooldown = useRef(0);
  const reading = useRef<Promise<void> | null>(null),
    syncing = useRef<Promise<boolean> | null>(null);
  const checks = useRef(new Map<string, Promise<PointPurchase | null>>());
  const sequence = useRef(0),
    revisions = useRef(new Map<string, number>());
  const historyEpoch = useRef(0),
    historyPages = useRef(1),
    historyCursor = useRef<string | null>(null);
  const dismissed = useRef(new Set<string>());
  const dismissedSuccess = useRef(new Set<string>());
  const slots = useRef({ active: 0, waiting: [] as (() => void)[] });
  const update = useCallback((key: string, changes: Partial<PointOperation>) => {
    rows.current = rows.current.map((row) =>
      row.intent.key === key ? { ...row, ...changes } : row,
    );
    setOperations(rows.current);
  }, []);
  const noteCooldown = useCallback((caught: unknown) => {
    if (caught instanceof ApiError && [429, 503].includes(caught.status)) {
      cooldown.current = Math.max(
        cooldown.current,
        Date.now() + Math.min(86400, Math.max(1, caught.retryAfterSeconds ?? 5)) * 1000,
      );
      setRetryAt(cooldown.current);
    }
  }, []);
  const failure = useCallback(
    (caught: unknown, key?: string) => {
      noteCooldown(caught);
      if (key) update(key, { error: pointsError(caught) });
      else setError(pointsError(caught));
    },
    [noteCooldown, update],
  );

  const refresh = useCallback(
    async function refreshResources(afterCredit = false): Promise<void> {
      if (reading.current) {
        await reading.current;
        if (!afterCredit) return;
        // A pre-credit read cannot establish the post-credit balance.
        return refreshResources();
      }
      const signal = session.current.signal;
      if (!current(signal)) return;
      setRefreshing(true);
      const epoch = ++historyEpoch.current;
      const work = (async () => {
        const history = async () => {
          const data: PointMovement[] = [];
          let next: string | null = null,
            pages = 0;
          do {
            const result = await pointsApi.movements(next, signal);
            data.push(...result.data);
            next = result.nextCursor;
            pages++;
          } while (next && pages < historyPages.current && current(signal));
          return { data, next, pages };
        };
        const results = await Promise.allSettled([
          pointsApi.packages(signal),
          pointsApi.wallet(signal),
          history(),
        ]);
        if (!current(signal)) return;
        const [packs, balance, ledger] = results;
        if (packs.status === 'fulfilled') setPackages(packs.value);
        if (balance.status === 'fulfilled') setWallet(balance.value);
        if (ledger.status === 'fulfilled' && epoch === historyEpoch.current) {
          setMovements(ledger.value.data);
          historyCursor.current = ledger.value.next;
          historyPages.current = ledger.value.pages;
          setCursor(ledger.value.next);
        }
        setReadErrors(
          results.flatMap((r, i) =>
            r.status === 'rejected'
              ? [
                  [
                    'No pudimos actualizar los paquetes.',
                    'No pudimos actualizar el saldo.',
                    'No pudimos actualizar los movimientos.',
                  ][i],
                ]
              : [],
          ),
        );
      })();
      reading.current = work;
      try {
        await work;
      } finally {
        if (reading.current === work) reading.current = null;
        if (current(signal)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [current],
  );

  const accept = useCallback(
    async (purchase: PointPurchase, key: string, started: number) => {
      const signal = session.current.signal;
      const find = () => rows.current.find((row) => row.intent.key === key);
      const old = find();
      if (
        !old ||
        old.intent.packageId !== purchase.packageId ||
        (old.intent.purchaseId && old.intent.purchaseId !== purchase.id)
      )
        throw new Error('Compra inconsistente');
      if ((revisions.current.get(key) ?? 0) > started) return old.purchase ?? null;
      const intent = { ...old.intent, purchaseId: purchase.id };
      // Durable metadata only. No payment state, checkout URL, token or balance is stored.
      await savePointIntent(actor, intent);
      if (!current(signal)) return null;
      const latest = find();
      if ((revisions.current.get(key) ?? 0) > started) return latest?.purchase ?? null;
      if (latest?.purchase && credited(latest.purchase) && !credited(purchase))
        return latest.purchase;
      const successNotice = await observePointNotice(actor, key, purchase);
      if (!current(signal)) return null;
      if ((revisions.current.get(key) ?? 0) > started) return find()?.purchase ?? null;
      revisions.current.set(key, ++sequence.current);
      update(key, {
        intent,
        purchase,
        error: undefined,
        successNotice,
        dismissed: credited(purchase)
          ? dismissedSuccess.current.has(purchase.id)
          : dismissed.current.has(purchase.id),
      });
      return purchase;
    },
    [actor, current, update],
  );

  const check = useCallback(
    (key: string): Promise<PointPurchase | null> => {
      const existing = checks.current.get(key);
      if (existing) return existing;
      const row = rows.current.find((r) => r.intent.key === key);
      const signal = session.current.signal;
      if (
        !current(signal) ||
        !row?.intent.purchaseId ||
        row.creating ||
        cooldown.current > Date.now()
      )
        return Promise.resolve(null);
      const started = sequence.current;
      update(key, { checking: true });
      const work = (async () => {
        await new Promise<void>((resolve) => {
          if (slots.current.active < 2) {
            slots.current.active++;
            resolve();
          } else slots.current.waiting.push(resolve);
        });
        try {
          if (!current(signal) || cooldown.current > Date.now()) return null;
          const result = await pointsApi.purchase(row.intent.purchaseId!, signal);
          if (!current(signal)) return null;
          const accepted = await accept(result, key, started);
          if (accepted && credited(accepted) && !(row.purchase && credited(row.purchase)))
            await refresh(true);
          return accepted;
        } catch (caught) {
          if (current(signal)) failure(caught, key);
          return null;
        } finally {
          const next = slots.current.waiting.shift();
          if (next) next();
          else slots.current.active--;
          if (current(signal)) {
            revisions.current.set(key, ++sequence.current);
            checks.current.delete(key);
            update(key, { checking: false });
          }
        }
      })();
      checks.current.set(key, work);
      return work;
    },
    [accept, current, failure, refresh, update],
  );

  const sync = useCallback((): Promise<boolean> => {
    if (syncing.current) return syncing.current;
    const signal = session.current.signal;
    if (!current(signal) || cooldown.current > Date.now()) {
      setDiscovering(false);
      return Promise.resolve(false);
    }
    setDiscovering(true);
    const started = sequence.current;
    const work = (async () => {
      let confirmed = false;
      try {
        const saved = await readPointState(actor);
        if (!current(signal)) return false;
        // Dismissal is monotonic: an older async read must not undo a just-persisted X.
        dismissed.current = new Set([...dismissed.current, ...saved.dismissed]);
        dismissedSuccess.current = new Set([
          ...dismissedSuccess.current,
          ...saved.dismissedSuccess,
        ]);
        for (const intent of saved.intents) {
          const known = rows.current.find((r) => r.intent.key === intent.key);
          if (!known)
            rows.current = [
              ...rows.current,
              {
                intent,
                noticeStartedAt: saved.started.get(intent.key),
                dismissed: !!intent.purchaseId && saved.dismissed.has(intent.purchaseId),
              },
            ];
        }
        setOperations(rows.current);
        setStorageError(null);
      } catch {
        if (current(signal))
          setStorageError(
            'No pudimos recuperar tus intentos guardados. No borres los datos de la app si tenés pagos pendientes.',
          );
      }
      const included = new Set<string>();
      try {
        let next: string | null = null;
        const cursors = new Set<string>();
        do {
          const page = await pointsApi.purchases(next, signal);
          if (!current(signal)) return false;
          for (const purchase of page.data) {
            const key = purchase.idempotencyKey;
            included.add(key);
            let known = rows.current.find(
              (r) => r.intent.key === key || r.intent.purchaseId === purchase.id,
            );
            if (
              known &&
              (known.intent.key !== key ||
                known.intent.packageId !== purchase.packageId ||
                (known.intent.purchaseId && known.intent.purchaseId !== purchase.id))
            )
              throw new Error('Compra inconsistente');
            if (known?.creating || known?.checking || (revisions.current.get(key) ?? 0) > started)
              continue;
            if (!known) {
              known = { intent: { key, packageId: purchase.packageId, purchaseId: purchase.id } };
              rows.current = [...rows.current, known];
            }
            const result = await accept(purchase, key, started);
            if (!current(signal)) return false;
            if (result && credited(result) && !(known.purchase && credited(known.purchase)))
              confirmed = true;
          }
          next = page.nextCursor;
          if (next && cursors.has(next)) throw new Error('Cursor repetido');
          if (next) cursors.add(next);
        } while (next && current(signal));
        if (current(signal)) setPurchasesError(null);
      } catch (caught) {
        if (current(signal)) {
          setPurchasesError(
            'No pudimos recuperar todas tus compras. Conservamos los intentos guardados. ' +
              pointsError(caught),
          );
          noteCooldown(caught);
        }
      }
      // Fallback for a local ID absent from the batches. Never POST an unknown result automatically.
      for (const row of rows.current) {
        if (!current(signal) || cooldown.current > Date.now()) break;
        if (
          !included.has(row.intent.key) &&
          row.intent.purchaseId &&
          !(row.purchase && credited(row.purchase)) &&
          (revisions.current.get(row.intent.key) ?? 0) <= started
        )
          await check(row.intent.key);
      }
      if (confirmed && current(signal)) await refresh(true);
      return confirmed;
    })();
    syncing.current = work;
    void work.finally(() => {
      if (current(signal)) {
        syncing.current = null;
        setDiscovering(false);
      }
    });
    return work;
  }, [accept, actor, check, current, noteCooldown, refresh]);

  const checkout = async (packageId: string, existingKey?: string) => {
    const signal = session.current.signal;
    if (
      !current(signal) ||
      posting.current ||
      opening.current ||
      storageError ||
      discovering ||
      cooldown.current > Date.now()
    )
      return;
    const previous = existingKey
      ? rows.current.find((r) => r.intent.key === existingKey)
      : undefined;
    if (
      existingKey &&
      (!previous || previous.checking || previous.creating || !recoverable(previous.purchase))
    )
      return;
    posting.current = true; // Before the first AsyncStorage await: double taps dispatch once.
    const intent = previous?.intent ?? { packageId, key: 'points-' + randomUUID() };
    const key = intent.key;
    const started = ++sequence.current;
    revisions.current.set(key, started);
    setCreatingKey(key);
    setCreatingPackageId(packageId);
    setError(null);
    try {
      await savePointIntent(actor, intent); // Must reach disk before any POST.
      const noticeStartedAt = await registerPointNoticeIntent(actor, key);
      if (!current(signal)) return;
      if (!previous) {
        rows.current = [...rows.current, { intent, noticeStartedAt }];
        setOperations(rows.current);
      }
      update(key, { creating: true, error: undefined });
      const purchase = await pointsApi.start(packageId, key, signal);
      if (!current(signal)) return;
      const result = await accept(purchase, key, started);
      if (!current(signal) || !result) return;
      if (payable(result) && AppState.currentState === 'active')
        await Linking.openURL(result.checkout!.checkoutUrl!);
      if (current(signal) && credited(result)) await refresh(true);
    } catch (caught) {
      if (current(signal))
        failure(caught, rows.current.some((r) => r.intent.key === key) ? key : undefined);
    } finally {
      if (current(signal)) {
        posting.current = false;
        setCreatingKey(null);
        setCreatingPackageId(null);
        update(key, { creating: false });
      }
    }
  };
  const continuePayment = async (key: string) => {
    const signal = session.current.signal;
    const row = rows.current.find((r) => r.intent.key === key);
    if (
      !current(signal) ||
      posting.current ||
      opening.current ||
      row?.checking ||
      !payable(row?.purchase) ||
      cooldown.current > Date.now()
    )
      return;
    opening.current = true;
    update(key, { opening: true });
    try {
      await Linking.openURL(row!.purchase!.checkout!.checkoutUrl!);
      if (current(signal)) update(key, { error: undefined });
    } catch {
      if (current(signal))
        update(key, {
          error:
            'No pudimos abrir Mercado Pago. Podés continuar este mismo checkout sin comprar de nuevo.',
        });
    } finally {
      opening.current = false;
      if (current(signal)) update(key, { opening: false });
    }
  };
  const dismiss = async (key: string) => {
    const row = rows.current.find((r) => r.intent.key === key);
    const signal = session.current.signal;
    if (!row || !current(signal)) return;
    if (row.intent.purchaseId) {
      const type = row.purchase && credited(row.purchase) ? 'success' : 'pending';
      try {
        await dismissPointNotice(actor, row.intent.purchaseId, type);
        if (!current(signal)) return;
        (type === 'pending' ? dismissed.current : dismissedSuccess.current).add(
          row.intent.purchaseId,
        );
        // A delayed X for a pending must not hide a newly-confirmed success.
        const latest = rows.current.find((r) => r.intent.key === key);
        if ((latest?.purchase && credited(latest.purchase) ? 'success' : 'pending') === type)
          update(key, { dismissed: true });
      } catch {
        if (current(signal))
          update(key, { error: 'No pudimos guardar tu preferencia. El aviso sigue visible.' });
      }
    } else update(key, { dismissed: true });
  };
  const more = async () => {
    const next = historyCursor.current,
      signal = session.current.signal,
      epoch = historyEpoch.current;
    if (!next || pagingRef.current || reading.current || !current(signal)) return;
    pagingRef.current = true;
    setPaging(true);
    try {
      const page = await pointsApi.movements(next, signal);
      if (!current(signal) || epoch !== historyEpoch.current) return;
      setMovements((old) => [
        ...old,
        ...page.data.filter((m) => !old.some((item) => item.id === m.id)),
      ]);
      historyPages.current++;
      historyCursor.current = page.nextCursor;
      setCursor(page.nextCursor);
    } catch (caught) {
      if (current(signal)) failure(caught);
    } finally {
      pagingRef.current = false;
      if (current(signal)) setPaging(false);
    }
  };
  useEffect(() => {
    if (session.current.signal.aborted) {
      session.current = new AbortController();
      reading.current = null;
      syncing.current = null;
      checks.current.clear();
      posting.current = false;
    }
    void refresh();
    void sync();
    let previous = AppState.currentState;
    let pollToken = 0,
      rotation = 0;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const stopFollowup = () => {
      pollToken++;
      clearTimeout(pollTimer);
    };
    const followup = () => {
      const token = ++pollToken;
      const tick = (remaining: number) => {
        if (!remaining || token !== pollToken || AppState.currentState !== 'active') return;
        const candidates = rows.current.filter(
          (row) => row.intent.purchaseId && pending(row.purchase) && !row.purchase?.reviewRequired,
        );
        if (!candidates.length) return;
        pollTimer = setTimeout(() => {
          if (token !== pollToken) return;
          void check(candidates[rotation++ % candidates.length].intent.key).then((result) => {
            if (result) tick(remaining - 1);
          });
        }, 3000);
      };
      tick(8); // Eight total reads after foreground, not eight per purchase. No permanent polling.
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stopFollowup();
      else if (previous !== 'active') {
        const token = pollToken;
        void sync().then(async (confirmed) => {
          if (!confirmed) await refresh();
          if (token === pollToken && current(session.current.signal)) followup();
        });
      }
      previous = state;
    });
    return () => {
      session.current.abort();
      stopFollowup();
      subscription.remove();
    };
  }, [check, current, refresh, sync]);
  return {
    operations,
    packages,
    wallet,
    movements,
    cursor,
    loading,
    refreshing,
    discovering,
    paging,
    creatingKey,
    creatingPackageId,
    error,
    readErrors,
    purchasesError,
    storageError,
    retryAt,
    refresh,
    sync,
    check,
    more,
    dismiss,
    continuePayment,
    buy: (packageId: string) => checkout(packageId),
    retry: (key: string) => {
      const row = rows.current.find((r) => r.intent.key === key);
      return row ? checkout(row.intent.packageId, key) : Promise.resolve();
    },
  };
}
