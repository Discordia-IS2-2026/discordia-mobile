import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endNotice, callErrorFromCode, missedCallNotice } from '../src/voice/callLogic.ts';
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

test('locallyMuted sale de la preferencia local y no afecta al resto', () => {
  const views = toParticipantViews([person('a', 'Ana'), person('b', 'Beto')], undefined, undefined, undefined, { b: true });
  assert.deepEqual(views.map((view) => view.locallyMuted), [false, true]);
  assert.deepEqual(toParticipantViews([person('a', 'Ana')]).map((view) => view.locallyMuted), [false]);
});

test('silenciar localmente NO cambia lo que se muestra de los demas: mute en vivo y aro siguen iguales', () => {
  const views = toParticipantViews([person('a', 'Ana')], { a: false }, { a: true }, undefined, { a: true });
  assert.equal(views[0].locallyMuted, true);
  assert.equal(views[0].muted, false);
  assert.equal(views[0].speaking, true);
});

test('endNotice: rechazo, no respondio, corte y desconexion (CA3/CA4)', () => {
  assert.equal(endNotice({ reason: 'rejected', endedBy: 'beto' }, 'me', 'Beto'), 'Beto rechazó la llamada.');
  assert.equal(endNotice({ reason: 'rejected', endedBy: 'me' }, 'me', 'Beto'), null);
  assert.equal(endNotice({ reason: 'missed', endedBy: null }, 'me', 'Beto'), 'Beto no respondió.');
  assert.equal(endNotice({ reason: 'hangup', endedBy: 'beto' }, 'me', 'Beto'), 'Beto terminó la llamada.');
  assert.equal(endNotice({ reason: 'hangup', endedBy: 'me' }, 'me', 'Beto'), null);
  assert.equal(endNotice({ reason: 'cancelled', endedBy: 'beto' }, 'me', 'Beto'), 'Beto terminó la llamada.');
  assert.equal(endNotice({ reason: 'disconnected', endedBy: 'beto' }, 'me', 'Beto'), 'Se cortó la conexión de la llamada.');
  assert.equal(endNotice({ reason: 'error', endedBy: null }, 'me', 'Beto'), 'No se pudo completar la llamada.');
});

test('endNotice: un endedBy nulo nunca cuenta como "yo"', () => {
  assert.equal(endNotice({ reason: 'hangup', endedBy: null }, undefined, 'Beto'), 'Beto terminó la llamada.');
});

test('callErrorFromCode traduce los codigos del servidor y deja el resto al mensaje generico', () => {
  assert.equal(callErrorFromCode('caller_busy', 409), 'Ya estás en otra llamada.');
  assert.equal(callErrorFromCode('callee_busy', 409), 'Esa persona está en otra llamada.');
  assert.equal(callErrorFromCode('call_blocked', 403), 'No podés llamar a este usuario.');
  assert.equal(callErrorFromCode('call_ended', 409), 'La llamada ya terminó.');
  assert.equal(callErrorFromCode(undefined, 503), 'El servicio de llamadas no está disponible.');
  assert.equal(callErrorFromCode(undefined, 500), null);
});

test('missedCallNotice solo avisa si la llamada se perdio o la cancelaron', () => {
  assert.equal(missedCallNotice('missed', 'Beto'), 'Llamada perdida de Beto.');
  assert.equal(missedCallNotice('cancelled', 'Beto'), 'Llamada perdida de Beto.');
  assert.equal(missedCallNotice('rejected', 'Beto'), null);
});
