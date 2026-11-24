import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  emptyMentionDraft,
  insertMentionIntoDraft,
  mentionDraftFromContent,
  serializeMentionDraft,
  updateMentionDraft,
} from '../src/mentionDraft.ts';

const ANA = { userId: '11111111-1111-1111-1111-111111111111', name: 'Ana' };
const BETO = { userId: '33333333-3333-3333-3333-333333333333', name: 'Beto' };
const MODS = { roleId: '22222222-2222-2222-2222-222222222222', name: 'Mods' };
const USER_TOKEN = `<@${ANA.userId}>`;
const BETO_TOKEN = `<@${BETO.userId}>`;
const ROLE_TOKEN = `<@&${MODS.roleId}>`;

test('inserts the visible name but serializes the wire token', () => {
  const inserted = insertMentionIntoDraft({ text: 'hola @an', mentions: [] }, 5, 8, {
    kind: 'user',
    candidate: ANA,
  });

  assert.equal(inserted.draft.text, 'hola @Ana ');
  assert.equal(inserted.caret, 'hola @Ana '.length);
  assert.equal(serializeMentionDraft(inserted.draft), `hola ${USER_TOKEN} `);
});

test('inserts roles and @everyone without showing their ids', () => {
  const role = insertMentionIntoDraft({ text: '@mo', mentions: [] }, 0, 3, {
    kind: 'role',
    candidate: MODS,
  });
  assert.equal(role.draft.text, '@Mods ');
  assert.equal(serializeMentionDraft(role.draft), `${ROLE_TOKEN} `);

  const everyone = insertMentionIntoDraft({ text: '@ev', mentions: [] }, 0, 3, {
    kind: 'everyone',
  });
  assert.equal(everyone.draft.text, '@everyone ');
  assert.equal(serializeMentionDraft(everyone.draft), '@everyone ');
});

test('does not duplicate the space that was already after the query', () => {
  const inserted = insertMentionIntoDraft({ text: '@an y @mo', mentions: [] }, 0, 3, {
    kind: 'user',
    candidate: ANA,
  });

  assert.equal(inserted.draft.text, '@Ana y @mo');
});

test('edits before or after a mention keep it, edits inside drop it', () => {
  const first = insertMentionIntoDraft({ text: '', mentions: [] }, 0, 0, {
    kind: 'user',
    candidate: ANA,
  });
  const withBoth = insertMentionIntoDraft(first.draft, 0, 0, {
    kind: 'user',
    candidate: BETO,
  });

  const prepended = updateMentionDraft(withBoth.draft, `> ${withBoth.draft.text}`);
  assert.equal(serializeMentionDraft(prepended), `> ${BETO_TOKEN} ${USER_TOKEN} `);

  const appended = updateMentionDraft(withBoth.draft, `${withBoth.draft.text}chau`);
  assert.equal(serializeMentionDraft(appended), `${BETO_TOKEN} ${USER_TOKEN} chau`);

  // Insertar justo después del nombre deja la mención y el texto extra al lado
  // (`<@Beto>2` se ve como `@Beto2`), sin cambiar a quién menciona.
  const edited = updateMentionDraft(withBoth.draft, withBoth.draft.text.replace('@Beto', '@Beto2'));
  assert.equal(serializeMentionDraft(edited), `${BETO_TOKEN}2 ${USER_TOKEN} `);
});

test('an empty draft serializes to an empty message', () => {
  assert.equal(serializeMentionDraft(emptyMentionDraft()), '');
});

test('rebuilds the visible draft from a sent message and serializes it back unchanged', () => {
  const emoji = `<a:party:${ANA.userId}>`;
  const content = `${USER_TOKEN} y ${ROLE_TOKEN}: ${emoji} <@roto> @everyone`;
  const draft = mentionDraftFromContent(content, { user: () => 'Ana', role: () => 'Mods' });

  assert.equal(draft.text, '@Ana y @Mods: :party: <@roto> @everyone');
  assert.equal(serializeMentionDraft(draft), content);
  // Editar alrededor conserva los tokens; tocar una mención la deja como texto.
  assert.equal(
    serializeMentionDraft(updateMentionDraft(draft, `hola ${draft.text}`)),
    `hola ${content}`,
  );
  assert.equal(
    serializeMentionDraft(updateMentionDraft(draft, draft.text.replace('@Ana', '@An'))),
    content.replace(USER_TOKEN, '@An'),
  );
});
