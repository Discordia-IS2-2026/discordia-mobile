import type { MentionCandidate, RoleMentionCandidate } from '@discordia/core';

/**
 * Borrador del composer mobile.
 *
 * React Native no tiene un editor enriquecido como el `contenteditable` de la web,
 * así que el `TextInput` guarda el **texto visible** (`@Ana`) y por separado los
 * tramos que corresponden a una mención real. Al enviar se serializan a los tokens
 * de alambre (`<@userId>` / `<@&roleId>`), que es lo que valida el backend.
 */

/**
 * Tramo del texto visible asociado a un usuario o rol (`@Nombre`) o a un emoji
 * personalizado (`:nombre:`, que se envía como `<:nombre:id>`).
 */
export type DraftMention =
  | { kind: 'user'; start: number; end: number; userId: string }
  | { kind: 'role'; start: number; end: number; roleId: string }
  | { kind: 'emoji'; start: number; end: number; token: string };

export interface MentionDraft {
  text: string;
  mentions: DraftMention[];
}

export type DraftMentionSuggestion =
  | { kind: 'user'; candidate: MentionCandidate }
  | { kind: 'role'; candidate: RoleMentionCandidate }
  | { kind: 'everyone' };

export const emptyMentionDraft = (): MentionDraft => ({ text: '', mentions: [] });

/** Nombre visible que se inserta en el composer (`@everyone` no lleva token). */
const labelFor = (suggestion: DraftMentionSuggestion): string =>
  suggestion.kind === 'everyone' ? '@everyone' : `@${suggestion.candidate.name}`;

const sortMentions = (mentions: DraftMention[]): DraftMention[] =>
  [...mentions].sort((first, second) => first.start - second.start);

/**
 * Ajusta los tramos cuando el usuario edita el texto.
 *
 * Se calcula el prefijo/sufijo común entre el texto anterior y el nuevo para saber
 * qué rango se reemplazó. Las menciones anteriores al cambio se desplazan; las que
 * se editaron (total o parcialmente) dejan de ser menciones y quedan como texto.
 */
export const updateMentionDraft = (draft: MentionDraft, nextText: string): MentionDraft => {
  const previousText = draft.text;
  if (nextText === previousText) return draft;

  let prefix = 0;
  const limit = Math.min(previousText.length, nextText.length);
  while (prefix < limit && previousText[prefix] === nextText[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < limit - prefix &&
    previousText[previousText.length - 1 - suffix] === nextText[nextText.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removedStart = prefix;
  const removedEnd = previousText.length - suffix;
  const delta = nextText.length - previousText.length;

  const mentions = draft.mentions.flatMap((mention): DraftMention[] => {
    if (removedEnd <= mention.start) {
      return [{ ...mention, start: mention.start + delta, end: mention.end + delta }];
    }
    if (removedStart >= mention.end) return [mention];
    // El cambio toca la mención: ya no representa el mismo usuario/rol.
    return [];
  });

  return { text: nextText, mentions: sortMentions(mentions) };
};

/**
 * Reemplaza la consulta activa (`start`..`cursor`) por la etiqueta visible de la
 * sugerencia y registra el tramo de mención. Devuelve el texto y la posición del
 * caret para dejarlo después del espacio insertado.
 */
export const insertMentionIntoDraft = (
  draft: MentionDraft,
  start: number,
  cursor: number,
  suggestion: DraftMentionSuggestion,
): { draft: MentionDraft; caret: number } => {
  const label = labelFor(suggestion);
  const before = draft.text.slice(0, start);
  const after = draft.text.slice(cursor);
  // Si ya hay un espacio después de la consulta no agregamos otro.
  const separator = after.length > 0 && /\s/.test(after[0]!) ? '' : ' ';
  const text = `${before}${label}${separator}${after}`;
  const caret = before.length + label.length + separator.length;
  const delta = text.length - draft.text.length;

  const mentions = draft.mentions
    .filter((mention) => mention.end <= start || mention.start >= cursor)
    .map((mention): DraftMention => {
      if (mention.start < cursor) return mention;
      return { ...mention, start: mention.start + delta, end: mention.end + delta };
    });

  if (suggestion.kind === 'user') {
    mentions.push({
      kind: 'user',
      start: before.length,
      end: before.length + label.length,
      userId: suggestion.candidate.userId,
    });
  } else if (suggestion.kind === 'role') {
    mentions.push({
      kind: 'role',
      start: before.length,
      end: before.length + label.length,
      roleId: suggestion.candidate.roleId,
    });
  }

  return { draft: { text, mentions: sortMentions(mentions) }, caret };
};

/**
 * Agrega un emoji personalizado al final: se ve `:nombre:` y se envía el token
 * `<:nombre:id>` (o `<a:...>`), que valida messaging.
 */
export const appendEmojiToDraft = (draft: MentionDraft, token: string, name: string): MentionDraft => {
  const label = `:${name}:`;
  const start = draft.text.length;
  return {
    text: `${draft.text}${label}`,
    mentions: sortMentions([
      ...draft.mentions,
      { kind: 'emoji', start, end: start + label.length, token },
    ]),
  };
};

/** Convierte el borrador visible a la representación de alambre que espera el backend. */
export const serializeMentionDraft = (draft: MentionDraft): string => {
  let output = '';
  let lastIndex = 0;
  for (const mention of sortMentions(draft.mentions)) {
    if (mention.start < lastIndex || mention.end > draft.text.length) continue;
    output += draft.text.slice(lastIndex, mention.start);
    output +=
      mention.kind === 'user'
        ? `<@${mention.userId}>`
        : mention.kind === 'role'
          ? `<@&${mention.roleId}>`
          : mention.token;
    lastIndex = mention.end;
  }
  output += draft.text.slice(lastIndex);
  return output;
};

const UUID_SOURCE = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** `<@userId>`, `<@&roleId>` y `<:nombre:id>` / `<a:nombre:id>`. */
const wireTokenPattern = (): RegExp =>
  new RegExp(`<@(&)?(${UUID_SOURCE})>|<a?:([A-Za-z0-9_]{2,32}):${UUID_SOURCE}>`, 'g');

/**
 * Inversa de `serializeMentionDraft`, para editar un mensaje ya enviado: el usuario ve
 * `@Ana` y `:nombre:` en lugar de los tokens. Sin tocar el texto, serializarlo devuelve
 * el mismo contenido.
 */
export const mentionDraftFromContent = (
  content: string,
  labels: { user: (userId: string) => string; role: (roleId: string) => string },
): MentionDraft => {
  const mentions: DraftMention[] = [];
  let text = '';
  let lastIndex = 0;
  for (const match of content.matchAll(wireTokenPattern())) {
    const [token, roleMark, id, emojiName] = match;
    text += content.slice(lastIndex, match.index);
    const start = text.length;
    if (id === undefined) {
      text += `:${emojiName}:`;
      mentions.push({ kind: 'emoji', start, end: text.length, token });
    } else if (roleMark) {
      text += `@${labels.role(id.toLowerCase())}`;
      mentions.push({ kind: 'role', start, end: text.length, roleId: id });
    } else {
      text += `@${labels.user(id.toLowerCase())}`;
      mentions.push({ kind: 'user', start, end: text.length, userId: id });
    }
    lastIndex = match.index + token.length;
  }
  return { text: text + content.slice(lastIndex), mentions };
};
