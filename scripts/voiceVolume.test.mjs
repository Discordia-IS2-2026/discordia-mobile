import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampVolume,
  effectiveVolume,
  parseVolumes,
  volumeOf,
  volumePercent,
  withVolume,
} from '../src/voice/voiceVolume.ts';

test('clampVolume deja el valor entre 0 y 1 con dos decimales', () => {
  assert.equal(clampVolume(0.456), 0.46);
  assert.equal(clampVolume(-1), 0);
  assert.equal(clampVolume(4), 1);
  assert.equal(clampVolume(Number.NaN), 1);
});

test('quien no tiene volumen elegido suena al 100%', () => {
  assert.equal(volumeOf({}, 'bot'), 1);
  assert.equal(volumeOf({ bot: 0.3 }, 'bot'), 0.3);
});

test('silenciado gana sobre el volumen elegido', () => {
  assert.equal(effectiveVolume({ bot: 0.3 }, { bot: true }, 'bot'), 0);
  assert.equal(effectiveVolume({ bot: 0.3 }, {}, 'bot'), 0.3);
});

test('withVolume no guarda el 100% y no muta el original', () => {
  const original = { bot: 0.3 };
  assert.deepEqual(withVolume(original, 'bot', 1), {});
  assert.deepEqual(withVolume(original, 'beto', 0.5), { bot: 0.3, beto: 0.5 });
  assert.deepEqual(original, { bot: 0.3 });
});

test('parseVolumes descarta JSON roto y valores que no son números', () => {
  assert.deepEqual(parseVolumes(null), {});
  assert.deepEqual(parseVolumes('{roto'), {});
  assert.deepEqual(parseVolumes('[1,2]'), {});
  assert.deepEqual(parseVolumes('{"a":"x","b":0.2,"c":9}'), { b: 0.2, c: 1 });
});

test('volumePercent redondea para mostrar', () => {
  assert.equal(volumePercent(0.333), 33);
  assert.equal(volumePercent(1), 100);
});
