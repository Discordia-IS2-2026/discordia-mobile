import { rememberReaction } from '../src/recentReactions';
import { expectInvertedColumn } from './invertedCellAssertions';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  AuthContext,
  configureDiscordia,
  createMemoryStorage,
  messagesApi,
  myTimeoutBlockedAttemptNotice,
  myTimeoutNotice,
  serversApi,
  storeSession,
  resetEmojiCache,
} from '@discordia/core';
import type {
  AuthContextValue,
  Message,
  MessageEvent,
  Poll,
  ServerSummary,
  VisibleChannel,
} from '@discordia/core';

import { Alert, listScrolls, messageListState, scrollList } from './nativeTestHost';
import { messageTooLongNotice, TOO_LONG_NOTICE_MS } from '../src/components/MessageTooLongNotice';
import { NavigationProvider } from '../src/navigation';
import { ChannelScreen } from '../src/screens/ChannelScreen';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const state = vi.hoisted(() => ({
  timeout: { timedOutUntil: null as string | null, isTimedOut: false },
  report: vi.fn(),
  live: null as null | ((event: unknown) => void),
}));

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../src/voice/useVoice', () => ({
  useVoice: () => ({ status: 'idle', activeChannel: null, join: vi.fn() }),
}));
vi.mock('@discordia/core', async (original) => {
  const core = await original<typeof import('@discordia/core')>();
  return {
    ...core,
    // Conversación real (API, reducer, errores); solo se reemplaza el socket: `live`
    // entrega un evento como lo haría messaging.
    useChannelRealtime: (
      id: string | undefined,
      options: import('@discordia/core').ChannelConversationOptions,
    ) => {
      const conversation = core.useChannelConversation(id, options);
      state.live = conversation.applyMessageEvent as (event: unknown) => void;
      return {
        ...conversation,
        isConnected: true,
        connectionError: null,
        typingUserIds: [],
        notifyTyping: () => {},
      };
    },
    useMyMemberTimeout: () => ({
      ...state.timeout,
      isLoading: false,
      error: null,
      reload: vi.fn(),
    }),
    reportMemberTimedOut: state.report,
    useUnread: () => ({
      markChannelRead: vi.fn(),
      setActiveChannel: vi.fn(),
      isChannelUnread: () => false,
      channelMentionCount: () => 0,
      unreadServerIds: new Set(),
      serverMentionCount: () => 0,
      totalMentionCount: 0,
      totalDirectUnreadCount: 0,
    }),
    useServerOrderRealtime: () => undefined,
    useUserProfiles: () => ({
      [OTHER]: { id: OTHER, name: 'Bruno', avatar_url: null },
    }),
    useServerMembers: () => ({ members: [] }),
    useServerRoles: () => ({ roles: [] }),
    useServerPermissions: () => ({ permissions: null }),
    useMentionNotifications: () => ({ mentions: [], dismissAll: vi.fn() }),
  };
});

const auth: AuthContextValue = {
  user: { id: ME, name: 'Ana', email: 'ana@example.test', role: 'user', created_at: '' },
  accessToken: 'token',
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};
const server: ServerSummary = { id: 'server', name: 'Comunidad', ownerId: OTHER, iconUrl: null };
const channelWith = (effectivePermissions: string[]): VisibleChannel => ({
  id: 'channel',
  serverId: server.id,
  name: 'general',
  type: 'TEXT',
  categoryId: null,
  position: 0,
  topic: null,
  createdAt: '',
  effectivePermissions,
});
const message = (messageId: string, authorId: string, content: string): Message => ({
  messageId,
  channelId: 'channel',
  authorId,
  content,
  mentions: [],
  edited: false,
  deleted: false,
  createdAt: `2026-10-20T00:00:0${messageId.at(-1)}Z`,
  reactionsCount: 0,
});
const mine = message('m1', ME, 'mi mensaje');
const theirs = message('m2', OTHER, 'mensaje ajeno');
const UNTIL = new Date(Date.now() + 10 * 60_000).toISOString();

const event = (base: Message, patch: Partial<MessageEvent>): MessageEvent =>
  ({
    type: 'message.updated',
    eventId: 'e1',
    channelId: base.channelId,
    bucket: 1,
    messageId: base.messageId,
    authorId: base.authorId,
    content: base.content,
    edited: base.edited,
    deleted: base.deleted,
    createdAt: base.createdAt,
    ...patch,
  }) as MessageEvent;

const open = (
  messages: Message[],
  permissions = ['VIEW_CHANNEL', 'SEND_MESSAGES'],
) => {
  const channel = channelWith(permissions);
  vi.spyOn(messagesApi, 'getHistory').mockResolvedValue({ items: messages, nextCursor: null });
  vi.spyOn(serversApi, 'listChannels').mockResolvedValue([channel]);
  return render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <ChannelScreen channel={channel} server={server} />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
};

/** Mantener presionado el mensaje: abre la hoja de acciones. */
const openSheet = async (content: string) => {
  fireEvent.contextMenu((await screen.findByText(content)).closest('[role="button"]')!);
  return screen.findByRole('dialog');
};
const action = (name: string) => screen.queryByRole('button', { name });
const editor = () => screen.getByRole('textbox', { name: 'Editar mensaje' });
const startEditing = async (content: string) => {
  await openSheet(content);
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  return editor();
};
const type = (value: string) => fireEvent.change(editor(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
const row = (content: string) =>
  within(screen.getByText(content).closest<HTMLElement>('[role="button"]')!);

type AlertButton = { text: string; style?: string; onPress?: () => void | Promise<void> };
let alert: ReturnType<typeof vi.spyOn>;
const lastAlert = () => alert.mock.calls.at(-1) as unknown as [string, string, AlertButton[]];

beforeEach(() => {
  resetEmojiCache();
  vi.spyOn(serversApi, 'listEmojis').mockResolvedValue({serverId: 'server', emojis: [], capacity: 50, canManage: false});
  configureDiscordia({
    apiUrl: 'https://example.test',
    messagingUrl: 'https://example.test',
    storage: createMemoryStorage(),
  });
  storeSession({
    user: auth.user!,
    access_token: 'token',
    refresh_token: 'refresh',
    expires_in: 3600,
  });
  state.timeout = { timedOutUntil: null, isTimedOut: false };
  state.report.mockReset();
  vi.spyOn(serversApi, 'listThreads').mockResolvedValue([]);
  alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('opens and closes an attachment viewer without changing the channel history or its scroll', async () => {
  open([{ ...mine, attachments: [{ url: 'https://storage.test/history.jpeg', name: 'historial.jpeg', contentType: 'image/jpeg', sizeBytes: 100 }] }]);
  const image = await screen.findByRole('img', { name: 'historial.jpeg' });
  await act(async () => {});
  scrollList(800); // Reading older messages: closing a viewer must not jump down.
  const data = messageListState.data;
  listScrolls.length = 0;
  fireEvent.click(screen.getByRole('button', { name: 'Abrir historial.jpeg' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar visor' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('img', { name: 'historial.jpeg' })).toBe(image);
  expect(messageListState.data).toEqual(data);
  expect(messageListState.props.inverted).toBe(true);
  expect(listScrolls).toEqual([]);
});

it.each([false, true])('keeps date, thread notices, message and thread card in one native column (deleted=%s)', async (deleted) => {
  const first = { ...mine, content: deleted ? '' : 'primero', deleted, createdAt: '2026-10-20T12:00:00Z' };
  const second = { ...message('m2', OTHER, 'segundo'), createdAt: '2026-10-20T14:00:00Z' };
  vi.mocked(serversApi.listThreads).mockResolvedValue(['Hilo uno', 'Hilo dos'].map((name, index) => ({
    ...channelWith(['VIEW_CHANNEL']), id: `thread-${index}`, type: 'THREAD' as const,
    parentChannelId: 'channel', name, ownerId: ME,
    createdAt: `2026-10-20T10:0${index}:00Z`,
    archived: false, archivedAt: null, sourceMessageId: index === 0 ? first.messageId : null,
    resolved: false, resolvedAt: null, acceptedMessageId: null,
    renames: [], resolutionEvents: [],
  })));
  open([first, second]);
  const text = await screen.findByText(deleted ? 'Mensaje eliminado.' : 'primero');
  await screen.findByText('Hilo dos');
  const column = expectInvertedColumn(text);
  const date = within(column as HTMLElement).getByText('20 de octubre de 2026');
  const notices = column.querySelectorAll('[role="text"]');
  expect(notices).toHaveLength(2);
  expect(notices[0]).toHaveTextContent('Hilo uno');
  expect(notices[1]).toHaveTextContent('Hilo dos');
  for (const [before, after] of [[date, notices[0]], [notices[0], notices[1]], [notices[1], text]]) {
    expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  }
  expect(within(column as HTMLElement).getByRole('button', { name: /Hilo uno/ })).toBeInTheDocument();
  const next = expectInvertedColumn(screen.getByText('segundo'));
  expect(within(next as HTMLElement).queryByText('20 de octubre de 2026')).toBeNull();
});

it('keeps pin notices and their date in one native column', async () => {
  open([{ ...mine, content: '', createdAt: '2026-10-20T12:00:00Z', system: { type: 'pin', pinnedMessageId: 'target' } }]);
  const text = await screen.findByText('Ver todos los fijados');
  const column = expectInvertedColumn(text);
  const date = within(column as HTMLElement).getByText('20 de octubre de 2026');
  expect(date.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
});

describe('acciones sobre un mensaje de canal', () => {
  it('el propio ofrece Editar y Eliminar', async () => {
    open([mine, theirs]);
    await openSheet('mi mensaje');
    expect(action('Editar')).toBeInTheDocument();
    expect(action('Eliminar')).toBeInTheDocument();
  });

  it('el ajeno no ofrece ninguna de las dos', async () => {
    open([mine, theirs]);
    await openSheet('mensaje ajeno');
    expect(action('Responder')).toBeInTheDocument();
    expect(action('Editar')).toBeNull();
    expect(action('Eliminar')).toBeNull();
  });

  it('una encuesta o un reenviado propios se eliminan pero no se editan', async () => {
    const poll: Poll = {
      question: '¿Salimos?',
      answers: [{ answerId: 1, text: 'Sí', emoji: null, voterIds: [] }],
      allowMultiselect: false,
      expiresAt: UNTIL,
      endedAt: null,
    };
    open([
      { ...message('m3', ME, '¿Salimos?'), poll },
      { ...message('m4', ME, 'reenviado'), forwarded: { source: null } },
    ]);
    await openSheet('reenviado');
    expect(action('Editar')).toBeNull();
    expect(action('Eliminar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await openSheet('¿Salimos?');
    expect(action('Editar')).toBeNull();
    expect(action('Eliminar')).toBeInTheDocument();
  });

  it('en un canal de solo lectura, lo mismo que la web: se editan y se eliminan los propios', async () => {
    open([mine], ['VIEW_CHANNEL']);
    await openSheet('mi mensaje');
    expect(action('Responder')).toBeNull();
    expect(action('Editar')).toBeInTheDocument();
    expect(action('Eliminar')).toBeInTheDocument();
  });

  it('si el mensaje se elimina en vivo con la hoja abierta, deja de ofrecerlas', async () => {
    open([mine]);
    await openSheet('mi mensaje');
    act(() => state.live!(event(mine, { type: 'message.deleted', deleted: true })));
    expect(action('Editar')).toBeNull();
    expect(action('Eliminar')).toBeNull();
  });
});

describe('eliminar', () => {
  it('confirmar llama a la API y el mensaje queda como eliminado', async () => {
    const remove = vi.spyOn(messagesApi, 'remove').mockResolvedValue(undefined);
    open([mine, theirs]);
    await openSheet('mi mensaje');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

    const [title, , buttons] = lastAlert();
    expect(title).toBe('Eliminar mensaje');
    expect(buttons.map(({ text, style }) => [text, style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Eliminar', 'destructive'],
    ]);
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => buttons[1]!.onPress!());
    expect(remove).toHaveBeenCalledWith('channel', 'm1');
    expect(await screen.findByText('Mensaje eliminado.')).toBeInTheDocument();
    expect(screen.queryByText('mi mensaje')).toBeNull();
    expect(screen.getByText('mensaje ajeno')).toBeInTheDocument();
  });

  it('cancelar no hace nada', async () => {
    const remove = vi.spyOn(messagesApi, 'remove').mockResolvedValue(undefined);
    open([mine]);
    await openSheet('mi mensaje');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    // "Cancelar" no tiene acción propia: solo cierra la confirmación.
    expect(lastAlert()[2][0]!.onPress).toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByText('mi mensaje')).toBeInTheDocument();
  });

  it('si falla, lo dice y el mensaje sigue', async () => {
    vi.spyOn(messagesApi, 'remove').mockRejectedValue(new Error('offline'));
    open([mine]);
    await openSheet('mi mensaje');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await act(async () => lastAlert()[2][1]!.onPress!());
    expect(lastAlert().slice(0, 2)).toEqual([
      'No se pudo eliminar el mensaje',
      'Intentá de nuevo en unos segundos.',
    ]);
    expect(screen.getByText('mi mensaje')).toBeInTheDocument();
  });

  it('el eliminado por otro en vivo se ve igual', async () => {
    open([theirs]);
    await screen.findByText('mensaje ajeno');
    act(() => state.live!(event(theirs, { type: 'message.deleted', deleted: true })));
    expect(screen.getByText('Mensaje eliminado.')).toBeInTheDocument();
  });
});

describe('eliminar mensajes ajenos (MANAGE_MESSAGES)', () => {
  it.each(['MANAGE_MESSAGES', 'ADMINISTRATOR'])(
    'con %s la hoja ofrece Eliminar en uno ajeno, nunca Editar',
    async (permission) => {
      open([theirs], ['VIEW_CHANNEL', 'SEND_MESSAGES', permission]);
      await openSheet('mensaje ajeno');
      expect(action('Eliminar')).toBeInTheDocument();
      expect(action('Editar')).toBeNull();
    },
  );

  it('con otros permisos no lo ofrece', async () => {
    open([theirs], ['VIEW_CHANNEL', 'SEND_MESSAGES', 'PIN_MESSAGES']);
    await openSheet('mensaje ajeno');
    expect(action('Fijar mensaje')).toBeInTheDocument();
    expect(action('Eliminar')).toBeNull();
  });

  it('un moderador aislado puede eliminar, no editar', async () => {
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    open([theirs], ['VIEW_CHANNEL', 'MANAGE_MESSAGES']);
    await openSheet('mensaje ajeno');
    expect(action('Eliminar')).toBeInTheDocument();
    expect(action('Editar')).toBeNull();
  });

  it('la confirmación aclara de quién es y queda como eliminado por un moderador', async () => {
    const remove = vi.spyOn(messagesApi, 'remove').mockResolvedValue(undefined);
    open([theirs], ['VIEW_CHANNEL', 'MANAGE_MESSAGES']);
    await openSheet('mensaje ajeno');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));

    const [title, text, buttons] = lastAlert();
    expect(title).toBe('Eliminar el mensaje de otra persona');
    expect(text).toContain('Es un mensaje de Bruno.');
    expect(buttons.map(({ text: label, style }) => [label, style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Eliminar', 'destructive'],
    ]);
    await act(async () => buttons[1]!.onPress!());
    expect(remove).toHaveBeenCalledWith('channel', 'm2');
    expect(await screen.findByText('Mensaje eliminado por un moderador.')).toBeInTheDocument();
  });

  it('con el permiso, el propio sigue como siempre', async () => {
    vi.spyOn(messagesApi, 'remove').mockResolvedValue(undefined);
    open([mine], ['VIEW_CHANNEL', 'SEND_MESSAGES', 'MANAGE_MESSAGES']);
    await openSheet('mi mensaje');
    expect(action('Editar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(lastAlert()[0]).toBe('Eliminar mensaje');
    await act(async () => lastAlert()[2][1]!.onPress!());
    expect(await screen.findByText('Mensaje eliminado.')).toBeInTheDocument();
  });

  it.each([
    [true, 'Mensaje eliminado por un moderador.'],
    [false, 'Mensaje eliminado.'],
  ])('message.deleted en vivo con byModerator %s', async (byModerator, text) => {
    open([theirs]);
    await screen.findByText('mensaje ajeno');
    act(() =>
      state.live!(event(theirs, { type: 'message.deleted', deleted: true, byModerator })),
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('al recargar, el historial lo conserva', async () => {
    open([{ ...theirs, content: '', deleted: true, byModerator: true }]);
    expect(await screen.findByText('Mensaje eliminado por un moderador.')).toBeInTheDocument();
  });
});

describe('editar', () => {
  it('precarga el texto, guarda el nuevo y aparece (editado)', async () => {
    const edit = vi
      .spyOn(messagesApi, 'edit')
      .mockResolvedValue({ ...mine, content: 'corregido', edited: true });
    open([mine]);
    await screen.findByText('mi mensaje');
    expect(screen.queryByText('(editado)')).toBeNull();

    expect(await startEditing('mi mensaje')).toHaveValue('mi mensaje');
    type('  corregido  ');
    save();

    await waitFor(() => expect(edit).toHaveBeenCalledWith('channel', 'm1', 'corregido'));
    expect(await screen.findByText('corregido')).toBeInTheDocument();
    expect(row('corregido').getByText('(editado)')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('un texto vacío o de más de 2000 caracteres no se guarda', async () => {
    const edit = vi.spyOn(messagesApi, 'edit');
    open([mine]);
    await startEditing('mi mensaje');
    const saveButton = screen.getByRole('button', { name: 'Guardar' });

    type('   ');
    expect(saveButton).toHaveAttribute('aria-disabled', 'true');
    save();
    type('a'.repeat(2001));
    expect(saveButton).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'El mensaje puede tener hasta 2000 caracteres.',
    );
    save();
    expect(edit).not.toHaveBeenCalled();

    type('a'.repeat(2000));
    expect(saveButton).not.toHaveAttribute('aria-disabled');
  });

  it('cancelar o no cambiar nada cierra sin guardar', async () => {
    const edit = vi.spyOn(messagesApi, 'edit');
    open([mine]);
    await startEditing('mi mensaje');
    type('otra cosa');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Al volver a abrir arranca del texto guardado, no del descartado.
    expect(await startEditing('mi mensaje')).toHaveValue('mi mensaje');
    save();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(edit).not.toHaveBeenCalled();
    expect(screen.getByText('mi mensaje')).toBeInTheDocument();
  });

  it('muestra las menciones y los emojis por nombre y los guarda con sus tokens', async () => {
    const emoji = `<:party:${OTHER}>`;
    const content = `hola <@${OTHER}> ${emoji}`;
    const edit = vi
      .spyOn(messagesApi, 'edit')
      .mockResolvedValue({ ...mine, content, edited: true });
    open([{ ...mine, content, mentions: [OTHER] }]);
    await openSheet('@Bruno');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(editor()).toHaveValue('hola @Bruno :party:');
    type('buenas @Bruno :party:');
    save();
    await waitFor(() =>
      expect(edit).toHaveBeenCalledWith('channel', 'm1', `buenas <@${OTHER}> ${emoji}`),
    );
  });

  it('si falla, muestra el motivo y conserva lo escrito', async () => {
    vi.spyOn(messagesApi, 'edit')
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(
        new ApiError('blocked', 422, {
          error: { code: 'blocked_words', message: 'x', words: ['troll'] },
        }),
      );
    open([mine]);
    await startEditing('mi mensaje');
    type('sos un troll');
    save();
    expect(await screen.findByText('No se pudo editar el mensaje.')).toBeInTheDocument();
    save();
    expect(
      await screen.findByText('El mensaje tiene una palabra prohibida en este servidor: «troll».'),
    ).toBeInTheDocument();
    expect(editor()).toHaveValue('sos un troll');
  });

  it('un mensaje editado por otro, en vivo, muestra el texto nuevo y (editado)', async () => {
    open([mine, theirs]);
    await screen.findByText('mensaje ajeno');
    act(() => state.live!(event(theirs, { content: 'ajeno corregido', edited: true })));
    expect(row('ajeno corregido').getByText('(editado)')).toBeInTheDocument();
    expect(row('mi mensaje').queryByText('(editado)')).toBeNull();
  });

  it('los ya editados del historial muestran (editado); los eliminados, no', async () => {
    open([
      { ...mine, edited: true },
      { ...theirs, edited: true, deleted: true, content: '' },
    ]);
    await screen.findByText('mi mensaje');
    expect(screen.getAllByText('(editado)')).toHaveLength(1);
  });

  it('si eliminan el mensaje mientras lo edito, la hoja se cierra', async () => {
    open([mine]);
    await startEditing('mi mensaje');
    act(() => state.live!(event(mine, { type: 'message.deleted', deleted: true })));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('aislado', () => {
  it('no ofrece Editar; Eliminar sí', async () => {
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    open([mine], ['VIEW_CHANNEL']);
    await openSheet('mi mensaje');
    expect(screen.getByText(myTimeoutNotice(UNTIL))).toBeInTheDocument();
    expect(action('Editar')).toBeNull();
    expect(action('Eliminar')).toBeInTheDocument();
  });

  it('el 403 member_timed_out al guardar muestra el aviso de aislamiento', async () => {
    vi.spyOn(messagesApi, 'edit').mockRejectedValue(
      new ApiError('member is timed out', 403, {
        error: { code: 'member_timed_out', message: 'x', until: UNTIL },
      }),
    );
    open([mine]);
    await startEditing('mi mensaje');
    type('corregido');
    save();
    expect(await screen.findByText(myTimeoutNotice(UNTIL))).toBeInTheDocument();
    expect(state.report).toHaveBeenCalledWith(server.id, UNTIL);
    expect(editor()).toHaveValue('corregido');
  });
});

describe('composer del canal: límite de 2000 caracteres (CA4)', () => {
  const composer = () => screen.getByRole('textbox', { name: 'Mensaje para #general' });
  const write = (value: string) => fireEvent.change(composer(), { target: { value } });
  const sendButton = () => screen.getByRole('button', { name: 'Enviar' });

  it('sin el 80 % no hay contador; desde el 80 % aparece, y se puede enviar', async () => {
    open([]);
    await waitFor(() => expect(composer()).toBeEnabled());
    write('a'.repeat(1599));
    expect(screen.queryByText(/\/2000$/)).not.toBeInTheDocument();
    write('a'.repeat(1600));
    expect(screen.getByRole('img', { name: '1600 de 2000 caracteres' })).toHaveTextContent(
      '1600/2000',
    );
    expect(sendButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('pegar 2500 no se trunca: el contador en rojo y no se puede enviar', async () => {
    const send = vi.spyOn(messagesApi, 'send');
    open([]);
    await waitFor(() => expect(composer()).toBeEnabled());
    expect(composer()).not.toHaveAttribute('maxlength');

    write('a'.repeat(2500));
    expect(composer()).toHaveValue('a'.repeat(2500));
    expect(
      screen.getByRole('img', { name: '2500 de 2000 caracteres: el mensaje es demasiado largo' }),
    ).toHaveTextContent('2500/2000');
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(sendButton());
    expect(send).not.toHaveBeenCalled();
    // Emojis sigue a mano (como en la web), aunque el texto esté pasado del límite.
    expect(screen.getByRole('button', { name: 'Emojis y GIFs' })).toBeEnabled();

    write('a'.repeat(2000));
    expect(sendButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  const notice = () => screen.queryByText(messageTooLongNotice());

  it('tocar Enviar pasado del límite avisa (anunciado) y no envía; al volver a 2000 se va y se envía', async () => {
    const send = vi.spyOn(messagesApi, 'send').mockResolvedValue(mine);
    open([]);
    await waitFor(() => expect(composer()).toBeEnabled());
    expect(messageTooLongNotice()).toBe('No podés enviar mensajes de más de 2000 caracteres.');

    write('a'.repeat(2001));
    // Se anuncia deshabilitado (accessibilityState) pero se puede tocar.
    expect(sendButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(sendButton());
    expect(notice()).toBeInTheDocument();
    expect(notice()!.closest('[role="alert"]')).not.toBeNull();
    expect(send).not.toHaveBeenCalled();

    write('a'.repeat(2000));
    expect(notice()).not.toBeInTheDocument();
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(send.mock.calls[0])).toContain(`"${'a'.repeat(2000)}"`);
    expect(notice()).not.toBeInTheDocument();
  });

  it('dentro del límite el aviso nunca aparece', async () => {
    const send = vi.spyOn(messagesApi, 'send').mockResolvedValue(mine);
    open([]);
    await waitFor(() => expect(composer()).toBeEnabled());
    write('Hola');
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    write('a'.repeat(2000));
    fireEvent.click(sendButton());
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(notice()).not.toBeInTheDocument();
  });

  it('aislado y pasado del límite: tocar Enviar muestra solo "Estás aislado", sin el aviso de largo ni envío', async () => {
    const send = vi.spyOn(messagesApi, 'send').mockResolvedValue(mine);
    const channel = channelWith(['VIEW_CHANNEL', 'SEND_MESSAGES']);
    vi.spyOn(messagesApi, 'getHistory').mockResolvedValue({ items: [], nextCursor: null });
    vi.spyOn(serversApi, 'listChannels').mockResolvedValue([channel]);
    const view = () => (
      <AuthContext.Provider value={auth}>
        <NavigationProvider>
          <ChannelScreen channel={channel} server={server} />
        </NavigationProvider>
      </AuthContext.Provider>
    );
    const { rerender } = render(view());
    await waitFor(() => expect(composer()).toBeEnabled());
    write('a'.repeat(2001));

    // Lo aíslan con el borrador largo escrito (como al llegar member.timeout.changed).
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    rerender(view());
    fireEvent.click(sendButton());

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('Estás aislado', myTimeoutBlockedAttemptNotice(UNTIL));
    expect(notice()).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it('el aviso se va solo a los 3 s aunque el texto siga largo', async () => {
    open([]);
    await waitFor(() => expect(composer()).toBeEnabled());
    write('a'.repeat(2001));
    vi.useFakeTimers();
    try {
      fireEvent.click(sendButton());
      expect(notice()).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(TOO_LONG_NOTICE_MS));
      expect(notice()).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('filters stale custom recents and rolls back a rejected current-server reaction with a transient notice', async () => {
  const id = 'aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa';
  const token = `<a:dance:${id}>`;
  rememberReaction('<:deleted:bbbbbbbb-0000-4000-8000-bbbbbbbbbbbb>');
  rememberReaction(token);
  vi.mocked(serversApi.listEmojis).mockResolvedValue({ serverId: 'server', capacity: 50, canManage: false,
    emojis: [{id, name: 'dance', serverId: 'server', url: 'https://media.test/dance.gif', animated: true, createdAt: '', createdBy: OTHER}] });
  const add = vi.spyOn(messagesApi, 'addReaction').mockRejectedValue(new ApiError('unknown', 422, {error: {code: 'unknown_emoji'}}));
  open([mine, theirs]);
  await openSheet('mi mensaje');
  const quick = await screen.findByRole('button', {name: 'Reaccionar con :dance:'});
  expect(screen.queryByRole('button', {name: 'Reaccionar con :deleted:'})).toBeNull();
  fireEvent.click(quick);
  expect(await screen.findByRole('alert')).toHaveTextContent('no está disponible');
  expect(add).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', {name: 'Quitar reacción :dance:, 1'})).toBeNull();
  await openSheet('mi mensaje');
  expect(screen.queryByRole('button', {name: 'Reaccionar con :dance:'})).toBeNull();
});

it.each([false, true])('keeps inline emoji metrics in channels (animated=%s)', async (animated) => {
  const id = 'cccccccc-0000-4000-8000-cccccccccccc';
  const token = `<${animated ? 'a' : ''}:dance:${id}>`;
  const content = `primera 😀\n${token} final`;
  const url = `https://media.test/dance.${animated ? 'gif' : 'png'}`;
  vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({emojis: [{id, serverId: 'server', name: 'dance', url, animated, available: true}]});
  open([{...mine, content}]);
  const image = await screen.findByRole('img', {name: ':dance:'});
  expect(image).toHaveAttribute('src', url);
  const paragraph = image.closest('[data-native-style]')!;
  const style = JSON.parse(paragraph.getAttribute('data-native-style')!);
  expect(style.lineHeight).toBeUndefined();
  expect(style.fontSize).toBe(13);
  expect(style.includeFontPadding).toBe(true);
});
