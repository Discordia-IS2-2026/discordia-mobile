import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fitPlaceholder, isGrown } from '../src/composerLayout.ts';

test('keeps the placeholder whole until the field is measured', () => {
  assert.equal(fitPlaceholder('Mensaje en #general', null, 13), 'Mensaje en #general');
  assert.equal(fitPlaceholder('Mensaje en #general', 0, 13), 'Mensaje en #general');
});

test('keeps a placeholder that fits in one line', () => {
  // Celular angosto (360dp): al campo le quedan unos 200 de ancho.
  assert.equal(fitPlaceholder('Mensaje en #general', 200, 13), 'Mensaje en #general');
});

test('cuts a placeholder that would wrap with an ellipsis', () => {
  const fitted = fitPlaceholder('Mensaje en #un-canal-con-un-nombre-muy-largo', 200, 13);
  assert.ok(fitted.endsWith('…'));
  assert.ok(fitted.startsWith('Mensaje en #un-canal'));
  assert.ok(fitted.length <= Math.floor(200 / (13 * 0.58)));
});

test('the old long placeholder no longer fits a narrow phone', () => {
  assert.notEqual(
    fitPlaceholder('Mandale un mensaje a #general', 200, 13),
    'Mandale un mensaje a #general',
  );
});

test('grows only past one line of the empty field', () => {
  assert.equal(isGrown(32, null), false);
  assert.equal(isGrown(32, 32), false);
  assert.equal(isGrown(52, 32), true);
});
