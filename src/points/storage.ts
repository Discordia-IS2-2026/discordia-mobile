import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPointUuid } from './api';
import type { PointIntent } from './state';
import { credited } from './state';
import type { PointPurchase } from './api';

const prefix = (actor: string) => `discordia.points.intents.v1:${encodeURIComponent(actor)}:`;
const noticePrefix = (actor: string) =>
  `discordia.points.dismissed.v1:${encodeURIComponent(actor)}:`;
const receiptPrefix = (actor: string) =>
  `discordia.points.notices.v1:${encodeURIComponent(actor)}:`;
const successPrefix = (actor: string) =>
  `discordia.points.dismissed-success.v1:${encodeURIComponent(actor)}:`;
const keyFor = (actor: string, key: string) => prefix(actor) + encodeURIComponent(key);
const valid = (v: unknown): v is PointIntent =>
  !!v &&
  typeof v === 'object' &&
  'packageId' in v &&
  isPointUuid(v.packageId) &&
  'key' in v &&
  typeof v.key === 'string' &&
  /^[a-zA-Z0-9._:-]{1,128}$/.test(v.key) &&
  (!('purchaseId' in v) || isPointUuid(v.purchaseId));
// AsyncStorage's read/modify/write is not atomic; serialize writes to each intention.
const writes = new Map<string, Promise<unknown>>();
export async function savePointIntent(actor: string, intent: PointIntent): Promise<void> {
  if (!valid(intent)) throw new Error('Intención inválida');
  const key = keyFor(actor, intent.key);
  const work = (writes.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const raw = await AsyncStorage.getItem(key);
      let next = intent;
      if (raw !== null) {
        const previous: unknown = JSON.parse(raw);
        if (
          !valid(previous) ||
          previous.key !== intent.key ||
          previous.packageId !== intent.packageId ||
          (previous.purchaseId && intent.purchaseId && previous.purchaseId !== intent.purchaseId)
        )
          throw new Error('Intención inconsistente');
        if (previous.purchaseId && !intent.purchaseId)
          next = { ...intent, purchaseId: previous.purchaseId };
      }
      const serialized = JSON.stringify(next);
      if (serialized !== raw) await AsyncStorage.setItem(key, serialized);
    });
  writes.set(key, work);
  try {
    await work;
  } finally {
    if (writes.get(key) === work) writes.delete(key);
  }
}
export async function readPointState(actor: string) {
  const keys = (await AsyncStorage.getAllKeys()).filter(
    (key) =>
      key.startsWith(prefix(actor)) ||
      key.startsWith(noticePrefix(actor)) ||
      key.startsWith(successPrefix(actor)) ||
      key.startsWith(receiptPrefix(actor) + 'intent:') ||
      key.startsWith(receiptPrefix(actor) + 'created:'),
  );
  const entries = await AsyncStorage.multiGet(keys);
  const intents: PointIntent[] = [];
  const dismissed = new Set<string>();
  const dismissedSuccess = new Set<string>();
  const started = new Map<string, number>();
  for (const [key, raw] of entries) {
    if (raw === null) continue;
    if (
      key.startsWith(receiptPrefix(actor) + 'intent:') ||
      key.startsWith(receiptPrefix(actor) + 'created:')
    ) {
      const created = key.startsWith(receiptPrefix(actor) + 'created:');
      const intentKey = key.slice(
        (receiptPrefix(actor) + (created ? 'created:' : 'intent:')).length,
      );
      if (created || !started.has(intentKey)) started.set(intentKey, Number(raw));
    } else if (key.startsWith(noticePrefix(actor)) || key.startsWith(successPrefix(actor))) {
      const success = key.startsWith(successPrefix(actor));
      const id = key.slice((success ? successPrefix(actor) : noticePrefix(actor)).length);
      if (raw !== '1' || !isPointUuid(id)) throw new Error('Preferencia inválida');
      (success ? dismissedSuccess : dismissed).add(id);
    } else {
      const value: unknown = JSON.parse(raw);
      if (!valid(value) || keyFor(actor, value.key) !== key) throw new Error('Intención inválida');
      intents.push(value);
    }
  }
  return { intents, dismissed, dismissedSuccess, started };
}
/** UI preference only. Never removes an intention or changes a financial fact. */
export async function dismissPointNotice(
  actor: string,
  purchaseId: string,
  type: 'pending' | 'success' = 'pending',
) {
  if (!isPointUuid(purchaseId)) throw new Error('Compra inválida');
  await AsyncStorage.setItem(
    (type === 'pending' ? noticePrefix(actor) : successPrefix(actor)) + purchaseId,
    '1',
  );
}
export async function registerPointNoticeIntent(actor: string, key: string) {
  const entry = receiptPrefix(actor) + 'intent:' + key;
  const existing = await AsyncStorage.getItem(entry);
  if (existing !== null) return Number(existing);
  const timestamp = Date.now();
  await AsyncStorage.setItem(entry, String(timestamp));
  return timestamp;
}
/** Notification receipt only: first-seen paid snapshots do not announce historical purchases. */
export async function observePointNotice(actor: string, key: string, purchase: PointPurchase) {
  const entry = receiptPrefix(actor) + 'purchase:' + purchase.id;
  const work = (writes.get(entry) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const previous = await AsyncStorage.getItem(entry);
      const own = await AsyncStorage.getItem(receiptPrefix(actor) + 'intent:' + key);
      const paid = credited(purchase);
      const eligible = previous === 'waiting' || previous === 'success' || Number(own) > 0;
      const next = paid ? (eligible ? 'success' : 'historical') : (previous ?? 'waiting');
      if (previous !== next) await AsyncStorage.setItem(entry, next);
      // Preserve ordering, not financial state, when a detail fails after a restart.
      const created = receiptPrefix(actor) + 'created:' + key;
      if ((await AsyncStorage.getItem(created)) === null)
        await AsyncStorage.setItem(created, String(Date.parse(purchase.createdAt)));
      return paid && next === 'success';
    });
  writes.set(entry, work);
  try {
    return await work;
  } finally {
    if (writes.get(entry) === work) writes.delete(entry);
  }
}
