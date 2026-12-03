import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPointUuid } from './api';
import type { PointIntent } from './state';

const prefix = (actor: string) => `discordia.points.intents.v1:${encodeURIComponent(actor)}:`;
const noticePrefix = (actor: string) =>
  `discordia.points.dismissed.v1:${encodeURIComponent(actor)}:`;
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
    (key) => key.startsWith(prefix(actor)) || key.startsWith(noticePrefix(actor)),
  );
  const entries = await AsyncStorage.multiGet(keys);
  const intents: PointIntent[] = [];
  const dismissed = new Set<string>();
  for (const [key, raw] of entries) {
    if (raw === null) continue;
    if (key.startsWith(noticePrefix(actor))) {
      const id = key.slice(noticePrefix(actor).length);
      if (raw !== '1' || !isPointUuid(id)) throw new Error('Preferencia inválida');
      dismissed.add(id);
    } else {
      const value: unknown = JSON.parse(raw);
      if (!valid(value) || keyFor(actor, value.key) !== key) throw new Error('Intención inválida');
      intents.push(value);
    }
  }
  return { intents, dismissed };
}
/** UI preference only. Never removes an intention or changes a financial fact. */
export async function dismissPointNotice(actor: string, purchaseId: string) {
  if (!isPointUuid(purchaseId)) throw new Error('Compra inválida');
  await AsyncStorage.setItem(noticePrefix(actor) + purchaseId, '1');
}
