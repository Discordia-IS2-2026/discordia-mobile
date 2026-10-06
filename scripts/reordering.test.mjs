import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessibleOrderDestination, buildOrderPlan, byPosition, canReorder, hasOrderChanges, moveItem, orderBlockEnd, orderRows,
  persistOrder, planMoves, reorderRows, snapshotFromRows } from '../src/reordering.ts';

const category = (id, position) => ({ id, position, name: id, serverId: 'server', createdAt: '2026-10-05' });
const channel = (id, position, categoryId) => ({ ...category(id, position), categoryId, type: 'TEXT', topic: null });
const original = {
  categories: [category('A', 0), category('B', 1), category('empty', 2)],
  channels: [channel('one', 0, 'A'), channel('two', 1, 'A'), channel('three', 2, 'A'),
    channel('four', 0, 'B'), channel('five', 0, null), channel('six', 1, null)],
};

function permutations(items) {
  if (!items.length) return [[]];
  return items.flatMap((item, index) => permutations(items.filter((_, i) => i !== index)).map((rest) => [item, ...rest]));
}

test('all moves produce the requested order against an API that shifts neighbouring positions', () => {
  const current = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
  for (const target of permutations(current)) {
    let actual = [...current];
    for (const move of planMoves(actual, target)) {
      actual = moveItem(actual, actual.findIndex((item) => item.id === move.id), move.position);
    }
    assert.deepEqual(actual, target);
  }
});

test('unchanged lists make no requests, regardless of API response order', () => {
  const latest = { categories: [...original.categories].reverse(), channels: [...original.channels].reverse() };
  assert.deepEqual(buildOrderPlan(original, original, latest), { categories: [], channels: [] });
});

test('plans categories (including empty ones), grouped channels and uncategorized channels independently', async () => {
  const draft = { categories: moveItem(original.categories, 2, 0), channels: [
    original.channels[2], original.channels[0], original.channels[1], original.channels[3],
    original.channels[5], original.channels[4],
  ] };
  const plan = buildOrderPlan(original, draft, original);
  assert.deepEqual(plan.categories, [{ id: 'empty', position: 0 }]);
  assert.deepEqual(plan.channels, [{ id: 'three', position: 0, categoryId: 'A' }, { id: 'six', position: 0, categoryId: null }]);
  let saved = structuredClone(original);
  await persistOrder(plan, async (move) => {
    saved.categories = moveItem(byPosition(saved.categories), saved.categories.findIndex((c) => c.id === move.id), move.position)
      .map((c, position) => ({ ...c, position }));
  }, async (move) => {
    const group = byPosition(saved.channels.filter((c) => c.categoryId === move.categoryId));
    const changed = moveItem(group, group.findIndex((c) => c.id === move.id), move.position).map((c, position) => ({ ...c, position }));
    saved.channels = [...saved.channels.filter((c) => c.categoryId !== move.categoryId), ...changed];
  });
  assert.deepEqual(byPosition(saved.categories).map((c) => c.id), draft.categories.map((c) => c.id));
  for (const group of ['A', 'B', null]) {
    assert.deepEqual(byPosition(saved.channels.filter((c) => c.categoryId === group)).map((c) => c.id),
      draft.channels.filter((c) => c.categoryId === group).map((c) => c.id));
  }
});

test('rejects conflicting orders, deleted channels and changes of category before saving', () => {
  const draft = { ...original, channels: moveItem(original.channels, 0, 2) };
  for (const channels of [original.channels.slice(1), original.channels.map((c) => c.id === 'one' ? { ...c, categoryId: 'B' } : c),
    original.channels.map((c) => ({ ...c, position: c.categoryId === 'A' ? 2 - c.position : c.position }))]) {
    assert.throws(() => buildOrderPlan(original, draft, { ...original, channels }), /canales cambiaron/);
  }
  const categoryDraft = { ...original, categories: moveItem(original.categories, 0, 2) };
  assert.throws(() => buildOrderPlan(original, categoryDraft, { ...original, categories: original.categories.slice(1) }), /categorias cambiaron/);
});

test('invalid permutations are rejected', () => {
  assert.throws(() => planMoves([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'a' }]));
  assert.throws(() => planMoves([{ id: 'a' }], [{ id: 'b' }]));
});

test('stops a failed batch immediately; requests never overlap', async () => {
  const calls = [];
  const plan = { categories: [{ id: 'A', position: 1 }, { id: 'B', position: 0 }], channels: [{ id: 'one', position: 1, categoryId: 'A' }] };
  await assert.rejects(persistOrder(plan, async (move) => {
    calls.push(move.id);
    throw new Error('403');
  }, async (move) => { calls.push(move.id); }), /403/);
  assert.deepEqual(calls, ['A']);
  let active = false;
  const sequential = async (move) => {
    assert.equal(active, false);
    active = true;
    await Promise.resolve();
    calls.push(move.id);
    active = false;
  };
  calls.length = 0;
  await persistOrder(plan, sequential, sequential);
  assert.deepEqual(calls, ['A', 'B', 'one']);
});

test('management permission matches the backend and denies members or missing sessions', () => {
  assert.equal(canReorder('owner', 'owner'), true);
  for (const user of ['member', null, undefined, '']) assert.equal(canReorder('owner', user), false);
  assert.equal(canReorder('', undefined), false);
});

test('a channel can be dropped on a category heading in either direction, including empty and uncategorized groups', () => {
  for (const [channelId, categoryId] of [['one', 'B'], ['one', 'empty'], ['four', 'A'], ['four', null], ['five', 'empty']]) {
    const rows = orderRows(original);
    const from = rows.findIndex((row) => row.kind === 'channel' && row.channel.id === channelId);
    const to = rows.findIndex((row) => row.kind === 'category' && (row.category?.id ?? null) === categoryId);
    const draft = snapshotFromRows(reorderRows(rows, from, to));
    assert.equal(draft.channels.find((c) => c.id === channelId).categoryId, categoryId);
    assert.equal(draft.channels.find((c) => c.id === channelId).position, 0);
    assert.equal(hasOrderChanges(original, draft), true);
    assert.deepEqual(draft.categories.map((c) => c.id), original.categories.map((c) => c.id));
  }
});

test('dragging categories carries their channels as a block and preserves memberships', () => {
  const rows = orderRows(original);
  const from = rows.findIndex((row) => row.kind === 'category' && row.category?.id === 'A');
  const to = rows.findIndex((row) => row.kind === 'category' && row.category?.id === 'B');
  assert.equal(orderBlockEnd(rows, from), from + 3);
  const moved = reorderRows(rows, from, to);
  const draft = snapshotFromRows(moved);
  assert.deepEqual(draft.categories.map((c) => c.id), ['B', 'A', 'empty']);
  assert.deepEqual(draft.channels.filter((c) => c.categoryId === 'A').map((c) => c.id), ['one', 'two', 'three']);
  for (const c of draft.channels) assert.equal(c.categoryId, original.channels.find((item) => item.id === c.id).categoryId);
  assert.equal(hasOrderChanges(original, snapshotFromRows(rows)), false);
  assert.deepEqual(reorderRows(rows, 0, rows.length - 1), rows); // Sin categoria stays pinned.
});

function applyChannelMove(snapshot, move) {
  const source = snapshot.channels.find((c) => c.id === move.id);
  const sourceGroup = byPosition(snapshot.channels.filter((c) => c.categoryId === source.categoryId));
  const destination = source.categoryId === move.categoryId ? sourceGroup :
    byPosition(snapshot.channels.filter((c) => c.categoryId === move.categoryId));
  const sourceIndex = sourceGroup.findIndex((c) => c.id === move.id);
  sourceGroup.splice(sourceIndex, 1);
  assert.ok(move.position >= 0 && move.position <= destination.length, 'valid destination position');
  destination.splice(move.position, 0, { ...source, categoryId: move.categoryId });
  const changedGroups = new Set([source.categoryId, move.categoryId]);
  snapshot.channels = snapshot.channels.filter((c) => !changedGroups.has(c.categoryId));
  if (source.categoryId !== move.categoryId) {
    snapshot.channels.push(...sourceGroup.map((c, position) => ({ ...c, position })));
  }
  snapshot.channels.push(...destination.map((c, position) => ({ ...c, position })));
}

test('persists all cross-category assignments and permutations against shifting backend positions', () => {
  const base = { categories: original.categories, channels: [channel('x', 0, 'A'), channel('y', 0, 'B'), channel('z', 0, null)] };
  const groups = ['A', 'B', 'empty', null];
  for (const first of groups) for (const second of groups) for (const third of groups) {
    const assigned = base.channels.map((c, index) => ({ ...c, categoryId: [first, second, third][index] }));
    for (const permutation of permutations(assigned)) {
      const draft = { categories: base.categories, channels: permutation };
      const plan = buildOrderPlan(base, draft, base);
      const saved = structuredClone(base);
      for (const move of plan.channels) applyChannelMove(saved, move);
      for (const group of groups) {
        assert.deepEqual(byPosition(saved.channels.filter((c) => c.categoryId === group)).map((c) => c.id),
          draft.channels.filter((c) => c.categoryId === group).map((c) => c.id));
      }
    }
  }
});

test('rejects a deleted destination category before making any moves', () => {
  const draft = { ...original, channels: original.channels.map((c) => c.id === 'one' ? { ...c, categoryId: 'empty' } : c) };
  assert.throws(() => buildOrderPlan(original, draft, { ...original, categories: original.categories.filter((c) => c.id !== 'empty') }),
    /categoria de destino ya no existe/);
});

test('screen-reader actions move whole categories and cross headings for channels', () => {
  const rows = orderRows(original);
  const from = rows.findIndex((row) => row.kind === 'category' && row.category?.id === 'A');
  const destination = accessibleOrderDestination(rows, from, 1);
  assert.equal(rows[destination].category.id, 'B');
  const draft = snapshotFromRows(reorderRows(rows, from, destination));
  assert.deepEqual(draft.categories.map((c) => c.id), ['B', 'A', 'empty']);
  const channelIndex = rows.findIndex((row) => row.kind === 'channel' && row.channel.id === 'one');
  const previousGroup = snapshotFromRows(reorderRows(rows, channelIndex, accessibleOrderDestination(rows, channelIndex, -1)));
  assert.equal(previousGroup.channels.find((c) => c.id === 'one').categoryId, null);
});
