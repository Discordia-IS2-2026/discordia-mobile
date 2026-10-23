import type { Category, Channel } from '@discordia/core';

export class ReorderError extends Error {}

export function canReorder(ownerId: string, userId: string | null | undefined): boolean {
  return Boolean(userId && ownerId === userId);
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return result;
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

export function byPosition<T extends { id: string; position: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

export const sameOrder = (a: readonly { id: string }[], b: readonly { id: string }[]) =>
  a.length === b.length && a.every((item, index) => item.id === b[index].id);

export interface OrderMove { id: string; position: number }

// The API shifts neighbouring positions after each PATCH. Simulate each move
// so later requests use the updated order, rather than stale positions.
export function planMoves(current: readonly { id: string }[], target: readonly { id: string }[]): OrderMove[] {
  const ids = new Set(current.map((item) => item.id));
  if (ids.size !== current.length || target.length !== current.length ||
      new Set(target.map((item) => item.id)).size !== ids.size || target.some((item) => !ids.has(item.id))) {
    throw new ReorderError('La lista cambio. Cancela la edicion y vuelve a activar Editar orden.');
  }
  let working = [...current];
  const moves: OrderMove[] = [];
  target.forEach((item, position) => {
    const from = working.findIndex((candidate) => candidate.id === item.id);
    if (from !== position) {
      moves.push({ id: item.id, position });
      working = moveItem(working, from, position);
    }
  });
  return moves;
}

export interface OrderSnapshot { categories: Category[]; channels: Channel[] }
export interface OrderPlan { categories: OrderMove[]; channels: Array<OrderMove & { categoryId: string | null }> }

export type OrderRow =
  | { id: string; name: string; heading: true; pinned: boolean; kind: 'category'; category: Category | null }
  | { id: string; name: string; heading: false; pinned: false; kind: 'channel'; channel: Channel };

// Keep the same grouped list in viewing and editing mode, including empty groups.
export function orderRows(snapshot: OrderSnapshot): OrderRow[] {
  const rows: OrderRow[] = [];
  for (const category of [null, ...snapshot.categories]) {
    rows.push({ id: `category:${category?.id ?? 'none'}`, name: category?.name ?? 'Sin categoria',
      heading: true, pinned: category === null, kind: 'category', category });
    for (const channel of snapshot.channels.filter((item) => item.categoryId === (category?.id ?? null))) {
      rows.push({ id: `channel:${channel.id}`, name: `${channel.type === 'VOICE' ? '🔊' : '#'} ${channel.name}`,
        heading: false, pinned: false, kind: 'channel', channel });
    }
  }
  return rows;
}

export function snapshotFromRows(rows: readonly OrderRow[]): OrderSnapshot {
  const snapshot: OrderSnapshot = { categories: [], channels: [] };
  let categoryId: string | null = null;
  let position = 0;
  for (const row of rows) {
    if (row.kind === 'category') {
      categoryId = row.category?.id ?? null;
      position = 0;
      if (row.category) snapshot.categories.push({ ...row.category, position: snapshot.categories.length });
    } else {
      snapshot.channels.push({ ...row.channel, categoryId, position: position++ });
    }
  }
  return snapshot;
}

export function orderBlockEnd(rows: readonly OrderRow[], from: number): number {
  if (rows[from]?.kind !== 'category') return from;
  const next = rows.findIndex((row, index) => index > from && row.kind === 'category');
  return next === -1 ? rows.length - 1 : next - 1;
}

export function accessibleOrderDestination(rows: readonly OrderRow[], from: number, direction: number): number {
  if (rows[from]?.kind === 'category') {
    if (direction > 0) {
      const next = orderBlockEnd(rows, from) + 1;
      return next < rows.length ? next : from;
    }
    for (let index = from - 1; index >= 0; index--) {
      if (rows[index].kind === 'category') return index;
    }
    return from;
  }
  // Moving above one's own heading means joining the previous group.
  if (direction < 0 && rows[from - 1]?.kind === 'category') return Math.max(0, from - 2);
  return from + direction;
}

export function reorderRows(rows: readonly OrderRow[], from: number, to: number): OrderRow[] {
  const source = rows[from];
  const target = rows[to];
  if (!source || !target || source.pinned || from === to) return [...rows];
  if (source.kind === 'channel') {
    // Dropping on a heading puts the channel inside that group, in either direction.
    const destination = target.kind === 'category' && from > to ? to + 1 : Math.max(1, to);
    return moveItem(rows, from, destination);
  }
  const snapshot = snapshotFromRows(rows);
  const targetId = target.kind === 'category' ? target.category?.id : target.channel.categoryId;
  const start = snapshot.categories.findIndex((category) => category.id === source.category?.id);
  const end = targetId ? snapshot.categories.findIndex((category) => category.id === targetId) : 0;
  return orderRows({ ...snapshot, categories: moveItem(snapshot.categories, start, Math.max(0, end)) });
}

export function hasOrderChanges(original: OrderSnapshot, draft: OrderSnapshot): boolean {
  if (!sameOrder(byPosition(original.categories), draft.categories)) return true;
  const groups = new Set([...original.channels, ...draft.channels].map((item) => item.categoryId));
  return [...groups].some((categoryId) => !sameOrder(
    byPosition(original.channels.filter((item) => item.categoryId === categoryId)),
    draft.channels.filter((item) => item.categoryId === categoryId),
  ));
}

export function buildOrderPlan(original: OrderSnapshot, draft: OrderSnapshot, latest: OrderSnapshot): OrderPlan {
  const plan: OrderPlan = { categories: [], channels: [] };
  const baselineCategories = byPosition(original.categories);
  if (!sameOrder(baselineCategories, draft.categories)) {
    if (!sameOrder(baselineCategories, byPosition(latest.categories))) {
      throw new ReorderError('Las categorias cambiaron mientras reordenabas. Cancela la edicion y actualiza la lista.');
    }
    plan.categories = planMoves(byPosition(latest.categories), draft.categories);
  }
  // Validate channel identities before allowing category membership changes.
  planMoves(original.channels, draft.channels);
  const groups = new Set([...original.channels, ...draft.channels].map((channel) => channel.categoryId));
  const changedGroups = new Set<string | null>();
  for (const categoryId of groups) {
    const baseline = byPosition(original.channels.filter((channel) => channel.categoryId === categoryId));
    const desired = draft.channels.filter((channel) => channel.categoryId === categoryId);
    if (sameOrder(baseline, desired)) continue;
    if (categoryId !== null && !latest.categories.some((category) => category.id === categoryId)) {
      throw new ReorderError('La categoria de destino ya no existe. Cancela la edicion y actualiza la lista.');
    }
    const current = byPosition(latest.channels.filter((channel) => channel.categoryId === categoryId));
    if (!sameOrder(baseline, current)) {
      throw new ReorderError('Los canales cambiaron mientras reordenabas. Cancela la edicion y actualiza la lista.');
    }
    changedGroups.add(categoryId);
  }
  const working = new Map<string | null, Channel[]>();
  for (const channel of byPosition(latest.channels)) {
    const group = working.get(channel.categoryId) ?? [];
    group.push(channel);
    working.set(channel.categoryId, group);
  }
  // Simulate moves across groups as well as the shifts within a group.
  for (const categoryId of changedGroups) {
    const desired = draft.channels.filter((channel) => channel.categoryId === categoryId);
    for (const [position, channel] of desired.entries()) {
      const source = [...working.entries()].find(([, items]) => items.some((item) => item.id === channel.id));
      if (!source) throw new ReorderError('Los canales cambiaron. Cancela la edicion y actualiza la lista.');
      const [sourceGroup, sourceItems] = source;
      const from = sourceItems.findIndex((item) => item.id === channel.id);
      if (sourceGroup === categoryId && from === position) continue;
      const [moved] = sourceItems.splice(from, 1);
      const destination = working.get(categoryId) ?? [];
      destination.splice(position, 0, { ...moved, categoryId });
      working.set(categoryId, destination);
      plan.channels.push({ id: channel.id, categoryId, position });
    }
  }
  return plan;
}

export async function persistOrder(
  plan: OrderPlan,
  updateCategory: (move: OrderMove) => Promise<unknown>,
  updateChannel: (move: OrderPlan['channels'][number]) => Promise<unknown>,
): Promise<void> {
  for (const move of plan.categories) await updateCategory(move);
  for (const move of plan.channels) await updateChannel(move);
}
