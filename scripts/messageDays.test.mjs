import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dayKey, formatDayKey, startsDay } from '../src/messageDays.ts';

// Mediodía local: el mismo día en cualquier zona horaria del que corre el test.
const at = (year, month, day, hour = 12) => new Date(year, month - 1, day, hour).toISOString();

test('uses the local day of the message', () => {
  assert.equal(dayKey(at(2026, 10, 30)), '2026-10-30');
  assert.equal(dayKey(at(2026, 10, 30, 0)), '2026-10-30');
  assert.equal(dayKey(at(2026, 10, 30, 23)), '2026-10-30');
});

test('a pending message (no date yet) goes in today', () => {
  const now = new Date(2026, 11, 6, 9);
  assert.equal(dayKey(null, now), '2026-12-06');
  assert.equal(dayKey(undefined, now), '2026-12-06');
});

test('an invalid date has no day', () => {
  assert.equal(dayKey('no es una fecha'), '');
});

test('formats the full date like the web, without Hoy/Ayer', () => {
  assert.equal(formatDayKey('2026-10-30'), '30 de octubre de 2026');
  assert.equal(formatDayKey('2027-01-01'), '1 de enero de 2027');
  assert.equal(formatDayKey(''), '');
});

test('a row starts a day when it is the first or the day changes', () => {
  assert.equal(startsDay('2026-10-30', null), true);
  assert.equal(startsDay('2026-10-30', '2026-10-29'), true);
  assert.equal(startsDay('2026-10-30', '2026-10-30'), false);
  assert.equal(startsDay('', '2026-10-30'), false);
});
