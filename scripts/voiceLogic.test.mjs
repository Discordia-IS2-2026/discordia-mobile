import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decorateVoiceRows, toParticipantViews, withParticipantCount } from '../src/voice/voiceLogic.ts';

const person = (userId, name, extra = {}) => ({ userId, name, avatarUrl: null, muted: false, joinedAt: '2026-10-17', ...extra });

test('el icono de silenciado sale SOLO de datos en vivo, no del snapshot', () => {
  // El snapshot dice muted:true (dato viejo de cuando todavia no tenia pista de microfono).
  const views = toParticipantViews([person('a', 'Ana', { muted: true })], undefined, undefined);
  assert.equal(views[0].muted, false);
});

test('con datos en vivo, muestra silenciado a quien el SFU dice que lo esta', () => {
  const views = toParticipantViews([person('a', 'Ana'), person('b', 'Beto')], { a: true, b: false }, {});
  assert.deepEqual(views.map((view) => view.muted), [true, false]);
});

test('aro verde: habla quien el SFU marca, y nunca alguien silenciado', () => {
  const views = toParticipantViews([person('a', 'Ana'), person('b', 'Beto'), person('c', 'Cris')],
    { b: true }, { a: true, b: true });
  assert.deepEqual(views.map((view) => view.speaking), [true, false, false]);
});

test('sin datos en vivo nadie esta hablando', () => {
  const views = toParticipantViews([person('a', 'Ana')]);
  assert.equal(views[0].speaking, false);
});

test('la inicial se arma del nombre (y no rompe con nombres vacios)', () => {
  const views = toParticipantViews([person('a', ' ana'), person('b', '   ')]);
  assert.deepEqual(views.map((view) => view.initial), ['A', '?']);
});

test('EN VIVO sale de la presencia, y en el canal activo del dato en vivo del SFU', () => {
  const people = [person('a', 'Ana', { streaming: true }), person('b', 'Beto')];
  assert.deepEqual(toParticipantViews(people).map((view) => view.streaming), [true, false]);
  assert.deepEqual(toParticipantViews(people, {}, {}, { b: true }).map((view) => view.streaming), [false, true]);
});

test('withParticipantCount solo agrega el numero si hay gente', () => {
  assert.equal(withParticipantCount('🔊 General', 0), '🔊 General');
  assert.equal(withParticipantCount('🔊 General', 3), '🔊 General · 3');
});

test('decorateVoiceRows cuenta conectados solo en canales de voz y no muta las filas', () => {
  const voiceRow = { id: 'channel:v', name: '🔊 Sala', kind: 'channel', channel: { id: 'v', type: 'VOICE' } };
  const emptyVoice = { id: 'channel:e', name: '🔊 Vacia', kind: 'channel', channel: { id: 'e', type: 'VOICE' } };
  const textRow = { id: 'channel:t', name: '# general', kind: 'channel', channel: { id: 't', type: 'TEXT' } };
  const heading = { id: 'category:none', name: 'Sin categoria', kind: 'category' };
  const rows = [heading, voiceRow, emptyVoice, textRow];

  const result = decorateVoiceRows(rows, { v: [1, 2], t: [1] });

  assert.deepEqual(result.map((row) => row.name), ['Sin categoria', '🔊 Sala · 2', '🔊 Vacia', '# general']);
  assert.equal(voiceRow.name, '🔊 Sala'); // original intacto
  assert.equal(result[2], emptyVoice); // sin gente: misma referencia
});
