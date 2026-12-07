import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Core from '@discordia/core';
import {
  AuthProvider,
  clearServerMembersCache,
  clearServerRolesCache,
  clearServerPermissionsCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  serversApi,
  storeSession,
  usersApi,
} from '@discordia/core';
import { NavigationProvider, useNav } from '../src/navigation';
import { ChannelScreen } from '../src/screens/ChannelScreen';

const conversation = vi.hoisted(() => ({
  messages: [] as Core.Message[],
  pending: [] as Core.PendingMessage[],
  isLoading: false,
  hasMore: false,
  loadOlder: vi.fn(),
  send: vi.fn(async () => undefined),
  retry: vi.fn(async () => undefined),
  discard: vi.fn(),
}));

/**
 * Registra los comandos nativos para detectar regresiones hacia scrollToEnd
 * estimado. En la lista invertida, el final exacto es offset 0 sin animación.
 */
const list = vi.hoisted(() => ({
  scrolls: [] as string[],
  offsetAnimations: [] as (boolean | undefined)[],
  props: {} as Record<string, unknown>,
  data: [] as Core.Message[],
  contentSizeChanged: undefined as undefined | ((width: number, height: number) => void),
  viewableChanged: undefined as undefined | ((info: { viewableItems: unknown[] }) => void),
  onScroll: undefined as
    | undefined
    | ((event: {
        nativeEvent: {
          contentOffset: { y: number };
          contentSize: { height: number };
          layoutMeasurement: { height: number };
        };
      }) => void),
}));

vi.mock('@discordia/core', async (importOriginal) => ({
  ...(await importOriginal<typeof Core>()),
  // Las funciones de menciones se importan del core real: este test reproduce
  // el cierre si una integración vuelve a omitir sus exports.
  useChannelRealtime: () => ({
    messages: conversation.messages,
    pending: conversation.pending,
    isLoading: conversation.isLoading,
    error: null,
    isLoadingOlder: false,
    olderError: null,
    hasMore: conversation.hasMore,
    isConnected: true,
    connectionError: null,
    typingUserIds: [],
    notifyTyping: () => {},
    send: conversation.send,
    retry: conversation.retry,
    discard: conversation.discard,
    reload: vi.fn(),
    loadOlder: conversation.loadOlder,
    reactionDetails: {},
    toggleReaction: vi.fn(),
    loadReactions: vi.fn(),
  }),
}));

vi.mock('react-native', async () => {
  const { createElement: h, useEffect, useImperativeHandle } = await import('react');
  const container = ({ children }: { children?: React.ReactNode }) =>
    h('div', null, children);
  return {
    View: container,
    KeyboardAvoidingView: container,
    ScrollView: container,
    Text: ({ children }: { children?: React.ReactNode }) =>
      h('span', null, children),
    Image: ({ source }: { source: { uri: string } }) =>
      h('img', { src: source.uri, alt: '' }),
    Pressable: ({
      children,
      onPress,
      onLongPress,
      disabled,
      accessibilityLabel,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      onLongPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
    }) =>
      h(
        'button',
        {
          type: 'button',
          onClick: onPress,
          // Mantener presionado: en jsdom, el menú contextual.
          onContextMenu: (event: React.MouseEvent) => {
            event.preventDefault();
            onLongPress?.();
          },
          disabled,
          'aria-label': accessibilityLabel,
        },
        children,
      ),
    // Silenciar servidor, en la hoja de opciones del servidor.
    Switch: ({
      accessibilityLabel,
      value,
      onValueChange,
    }: {
      accessibilityLabel?: string;
      value?: boolean;
      onValueChange?: (value: boolean) => void;
    }) =>
      h('input', {
        type: 'checkbox',
        role: 'switch',
        'aria-label': accessibilityLabel,
        checked: Boolean(value),
        onChange: () => onValueChange?.(!value),
      }),
    TextInput: ({
      value,
      placeholder,
      accessibilityLabel,
      onChangeText,
      onSelectionChange,
    }: {
      value: string;
      placeholder: string;
      accessibilityLabel?: string;
      onChangeText: (value: string) => void;
      onSelectionChange?: (event: {
        nativeEvent: { selection: { start: number } };
      }) => void;
    }) =>
      h('textarea', {
        value,
        placeholder,
        'aria-label': accessibilityLabel,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
          onChangeText(event.target.value);
          onSelectionChange?.({
            nativeEvent: { selection: { start: event.target.value.length } },
          });
        },
      }),
    FlatList: function FlatList({
      data,
      renderItem,
      ListEmptyComponent,
      keyExtractor,
      onContentSizeChange,
      onScroll,
      ref,
      onViewableItemsChanged,
      ...positionProps
    }: {
      [key: string]: unknown;
      data: unknown[];
      renderItem: (row: { item: unknown; index: number }) => React.ReactNode;
      ListEmptyComponent: React.ReactNode;
      keyExtractor?: (item: unknown, index: number) => string;
      onContentSizeChange?: (width: number, height: number) => void;
      onScroll?: typeof list.onScroll;
      ref?: React.Ref<unknown>;
      onViewableItemsChanged?: (info: { viewableItems: unknown[] }) => void;
    }) {
      useImperativeHandle(ref, () => ({
        scrollToEnd: () => list.scrolls.push('estimated'),
        scrollToIndex: ({ index }: { index: number }) => list.scrolls.push(`index:${index}`),
        scrollToOffset: ({ offset, animated }: { offset: number; animated?: boolean }) => {
          list.offsetAnimations.push(animated);
          list.scrolls.push(`offset:${offset}`);
        },
        getNativeScrollRef: () => ({ scrollToEnd: () => list.scrolls.push('end') }),
      }));
      list.onScroll = onScroll;
      list.props = positionProps;
      list.data = data as Core.Message[];
      list.contentSizeChanged = onContentSizeChange;
      list.viewableChanged = onViewableItemsChanged;
      // Cambian las filas (llega, se confirma o se va un mensaje): cambia el contenido.
      const keys = data.map((item, index) => keyExtractor?.(item, index) ?? index).join('|');
      useEffect(() => {
        onContentSizeChange?.(390, data.length * 60);
      }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
      return h(
        'div',
        null,
        data.length
          ? data.map((item, index) =>
              h('div', { key: index }, renderItem({ item, index })),
            )
          : ListEmptyComponent,
      );
    },
    Modal: ({
      children,
      visible,
    }: {
      children?: React.ReactNode;
      visible?: boolean;
    }) => (visible ? h('div', { role: 'dialog' }, children) : null),
    // ChannelScreen los usa a través de sus hojas (hilos, fijados, editar) y avisos.
    ActivityIndicator: () => null,
    Alert: { alert: vi.fn() },
    useWindowDimensions: () => ({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    }),
    Platform: { OS: 'android' },
    Keyboard: {
      dismiss: vi.fn(),
      addListener: () => ({ remove: vi.fn() }),
    },
    BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
    AppState: {
      currentState: 'active',
      addEventListener: () => ({ remove: vi.fn() }),
    },
    StyleSheet: { create: (styles: unknown) => styles },
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const server = { id: 'server', name: 'Servidor', ownerId: ME, iconUrl: null };
const channel = {
  id: 'channel',
  serverId: server.id,
  name: 'general',
  type: 'TEXT' as const,
  categoryId: null,
  position: 0,
  topic: null,
  createdAt: '2026-10-20T00:00:00Z',
  effectivePermissions: ['VIEW_CHANNEL', 'SEND_MESSAGES'],
};

beforeEach(() => {
  configureDiscordia({
    apiUrl: 'https://example.test',
    messagingUrl: 'https://example.test',
    storage: createMemoryStorage(),
  });
  clearUserProfilesCache();
  clearServerMembersCache();
  clearServerRolesCache();
  clearServerPermissionsCache();
  conversation.messages = [];
  storeSession({
    user: {
      id: ME,
      name: 'Ana',
      email: 'ana@example.test',
      role: 'user',
      created_at: '',
    },
    access_token: 'test-token',
    refresh_token: 'test-refresh',
    expires_in: 3600,
  });
  vi.spyOn(serversApi, 'listMembers').mockResolvedValue({
    data: [{ userId: OTHER, membershipId: 'member', joinedAt: '' }],
    nextCursor: null,
  });
  vi.spyOn(serversApi, 'listChannels').mockResolvedValue([channel]);
  vi.spyOn(usersApi, 'getByIds').mockResolvedValue([
    { id: OTHER, name: 'Bruno', avatar_url: null },
  ]);
  vi.spyOn(serversApi, 'listRoles').mockResolvedValue({
    data: [
      {
        id: OTHER,
        name: 'Equipo',
        serverId: server.id,
        permissions: [],
        position: 1,
        createdAt: '',
        updatedAt: '',
      },
    ],
  });
  vi.spyOn(serversApi, 'getDefaultPermissions').mockResolvedValue({
    serverId: server.id,
    permissions: [],
    canManage: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  conversation.send.mockClear();
  conversation.retry.mockClear();
  conversation.discard.mockClear();
  conversation.pending = [];
  conversation.isLoading = false;
  conversation.hasMore = false;
  conversation.loadOlder.mockClear();
  list.scrolls = [];
  list.offsetAnimations = [];
  list.onScroll = undefined;
  clearUserProfilesCache();
  clearServerMembersCache();
});

const openChannel = () =>
  render(
    <AuthProvider>
      <NavigationProvider>
        <ChannelScreen channel={channel} server={server} />
      </NavigationProvider>
    </AuthProvider>,
  );

/** La ruta actual, para ver a dónde lleva la cabecera. */
function RouteProbe() {
  const { route } = useNav();
  return <span data-testid="route">{JSON.stringify(route)}</span>;
}

const openChannelWithRoute = () =>
  render(
    <AuthProvider>
      <NavigationProvider>
        <RouteProbe />
        <ChannelScreen channel={channel} server={server} />
      </NavigationProvider>
    </AuthProvider>,
  );

const currentRoute = () => JSON.parse(screen.getByTestId('route').textContent ?? '{}');

describe('ChannelScreen: cabecera con un chat abierto (opciones del canal)', () => {
  /** La hoja de "Opciones de general", la misma que en la lista de canales. */
  const expectChannelSheet = async () => {
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Opciones de general')).toBeInTheDocument();
    expect(within(sheet).getByRole('switch', { name: 'Silenciar canal' })).toBeInTheDocument();
    // canManage (getDefaultPermissions del beforeEach): también Editar permisos.
    expect(
      await within(sheet).findByRole('button', { name: 'Editar permisos' }),
    ).toBeInTheDocument();
    // Nada del servidor.
    expect(within(sheet).queryByText('Opciones de Servidor')).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'Ajustes del servidor' })).toBeNull();
    return sheet;
  };

  it('mantener apretado el nombre abre las opciones del canal', async () => {
    openChannelWithRoute();
    fireEvent.contextMenu((await screen.findByText('general')).closest('button')!);

    await expectChannelSheet();
    expect(currentRoute().name).not.toBe('server');
  });

  it('la flechita abre la misma hoja del canal', async () => {
    openChannelWithRoute();
    await screen.findByText('general');

    fireEvent.click(screen.getByRole('button', { name: 'Opciones del canal' }));

    const sheet = await expectChannelSheet();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByText('Opciones de general')).toBeNull();
  });

  it('Editar permisos de la hoja lleva a los permisos del canal, como desde la lista', async () => {
    openChannelWithRoute();
    fireEvent.click(await screen.findByRole('button', { name: 'Opciones del canal' }));
    const sheet = await expectChannelSheet();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Editar permisos' }));

    expect(currentRoute()).toMatchObject({
      name: 'channel-permissions',
      channel: { id: channel.id },
      server: { id: server.id },
    });
  });

  it('un toque en el nombre sigue llevando a la lista de canales', async () => {
    openChannelWithRoute();
    fireEvent.click(await screen.findByText('general'));

    expect(currentRoute()).toMatchObject({ name: 'server', server: { id: server.id } });
    expect(currentRoute().openSettings).toBeUndefined();
  });
});

describe('ChannelScreen con el core compartido', () => {
  it('conserva el texto de roles y @everyone al usar el core actualizado', async () => {
    conversation.messages = [
      {
        messageId: 'message-role',
        channelId: channel.id,
        authorId: OTHER,
        content: `Hola <@&${OTHER}> @everyone`,
        mentions: [],
        mentionedRoles: [OTHER],
        mentionsEveryone: true,
        edited: false,
        deleted: false,
        createdAt: '2026-10-20T00:00:00Z',
        reactionsCount: 0,
      },
    ];
    openChannel();
    expect(await screen.findByText('@Equipo')).toBeVisible();
    expect(screen.getByText(/@everyone/)).toBeVisible();
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());
  });

  it('abre un canal de texto sin invocar funciones inexistentes', async () => {
    openChannel();
    expect(
      await screen.findByPlaceholderText('Mensaje en #general'),
    ).toBeVisible();
    await waitFor(() =>
      expect(serversApi.listMembers).toHaveBeenCalledWith(server.id, undefined),
    );
  });

  it('autocompleta una mención real y envía el token del usuario seleccionado', async () => {
    openChannel();
    const input = await screen.findByPlaceholderText(
      'Mensaje en #general',
    );
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: '@bru' } });
    fireEvent.click(await screen.findByRole('button', { name: '@Bruno' }));
    expect(input).toHaveValue('@Bruno ');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(conversation.send).toHaveBeenCalledWith(`<@${OTHER}>`, { attachments: [] }));
  });

  it('con el bot de música en el servidor, ! sugiere sus comandos y los completa', async () => {
    const BOT = 'b0b0b0b0-0000-4000-8000-000000000001';
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [
        { userId: OTHER, membershipId: 'member', joinedAt: '' },
        { userId: BOT, membershipId: 'bot', joinedAt: '' },
      ],
      nextCursor: null,
    });
    vi.mocked(usersApi.getByIds).mockResolvedValue([
      { id: OTHER, name: 'Bruno', avatar_url: null },
      { id: BOT, name: 'MusicBot', avatar_url: null, is_bot: true },
    ]);
    openChannel();
    const input = await screen.findByPlaceholderText('Mensaje en #general');
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());

    fireEvent.change(input, { target: { value: '!' } });
    expect(await screen.findByRole('button', { name: '!play' })).toBeVisible();
    expect(screen.getByRole('button', { name: '!skip' })).toBeVisible();

    fireEvent.change(input, { target: { value: '!sk' } });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '!play' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '!skip' }));
    expect(input).toHaveValue('!skip ');
    expect(screen.queryByRole('button', { name: '!skip' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(conversation.send).toHaveBeenCalledWith('!skip', { attachments: [] }));
  });

  it('sin el bot en el servidor, ! no sugiere comandos', async () => {
    openChannel();
    const input = await screen.findByPlaceholderText('Mensaje en #general');
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: '!' } });
    expect(screen.queryByRole('button', { name: '!play' })).not.toBeInTheDocument();
  });

  it('muestra el nombre en las menciones de los mensajes recibidos', async () => {
    conversation.messages = [
      {
        messageId: 'message',
        channelId: channel.id,
        authorId: OTHER,
        content: `Hola <@${OTHER}>`,
        mentions: [OTHER],
        edited: false,
        deleted: false,
        createdAt: '2026-10-20T00:00:00Z',
        reactionsCount: 0,
      },
    ];
    openChannel();
    expect(await screen.findByText('@Bruno')).toBeVisible();
    expect(screen.queryByText(`<@${OTHER}>`)).not.toBeInTheDocument();
  });

  describe('responder mensajes', () => {
    const fromBruno: Core.Message = {
      messageId: 'original',
      channelId: channel.id,
      authorId: OTHER,
      content: '¿quién juega hoy?',
      mentions: [],
      edited: false,
      deleted: false,
      createdAt: '2026-10-20T00:00:00Z',
      reactionsCount: 0,
    };
    const openSheet = async () => {
      fireEvent.contextMenu(
        (await screen.findAllByText('¿quién juega hoy?'))[0]!.closest('button')!,
      );
    };

    it('desde la hoja: Responder abre la barra y el envío lleva la cita con mención', async () => {
      conversation.messages = [fromBruno];
      openChannel();
      await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());
      await openSheet();
      fireEvent.click(screen.getByRole('button', { name: 'Responder' }));

      expect(screen.getByText(/Respondiendo a/)).toHaveTextContent('Respondiendo a Bruno');
      const input = screen.getByPlaceholderText('Mensaje en #general');
      fireEvent.change(input, { target: { value: 'yo!' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

      await waitFor(() =>
        expect(conversation.send).toHaveBeenCalledWith('yo!', {
          replyTo: {
            messageId: 'original',
            authorId: OTHER,
            content: '¿quién juega hoy?',
            mentions: [],
            deleted: false,
          },
          mentionReplied: true,
          attachments: [],
        }),
      );
      expect(screen.queryByText(/Respondiendo a/)).not.toBeInTheDocument();
    });

    it('se puede apagar la mención y cancelar la respuesta', async () => {
      conversation.messages = [fromBruno];
      openChannel();
      await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());
      await openSheet();
      fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
      fireEvent.click(screen.getByRole('button', { name: 'Mención a Bruno activada' }));
      expect(screen.getByRole('button', { name: 'Mención a Bruno desactivada' })).toBeVisible();

      const input = screen.getByPlaceholderText('Mensaje en #general');
      fireEvent.change(input, { target: { value: 'sin avisar' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
      await waitFor(() =>
        expect(conversation.send).toHaveBeenCalledWith(
          'sin avisar',
          expect.objectContaining({ mentionReplied: false }),
        ),
      );

      await openSheet();
      fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar respuesta' }));
      expect(screen.queryByText(/Respondiendo a/)).not.toBeInTheDocument();
      fireEvent.change(input, { target: { value: 'normal' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
      await waitFor(() => expect(conversation.send).toHaveBeenLastCalledWith('normal', { attachments: [] }));
    });

    it('muestra la cita de una respuesta, prefiriendo el original cargado', async () => {
      conversation.messages = [
        fromBruno,
        {
          ...fromBruno,
          messageId: 'respuesta',
          authorId: ME,
          content: 'yo juego',
          replyTo: {
            messageId: 'original',
            authorId: OTHER,
            content: 'texto viejo',
            mentions: [],
            deleted: false,
          },
        },
      ];
      openChannel();
      expect(
        await screen.findByRole('button', { name: 'Responde a Bruno: ¿quién juega hoy?' }),
      ).toBeVisible();
    });

    it('si el original se borró, la cita lo dice y no es tocable', async () => {
      conversation.messages = [
        {
          ...fromBruno,
          messageId: 'respuesta',
          authorId: ME,
          content: 'yo juego',
          replyTo: {
            messageId: 'original',
            authorId: OTHER,
            content: '',
            mentions: [],
            deleted: true,
          },
        },
      ];
      openChannel();
      expect(await screen.findByText('Mensaje original eliminado')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Responde a un mensaje eliminado' }),
      ).toBeDisabled();
    });
  });

  it('reporta el mensaje de otro miembro desde la hoja de mantener presionado', async () => {
    const createReport = vi
      .spyOn(serversApi, 'createReport')
      .mockResolvedValue({} as Core.ServerReport);
    conversation.messages = [
      {
        messageId: 'message',
        channelId: channel.id,
        authorId: OTHER,
        content: 'mensaje ofensivo',
        mentions: [],
        edited: false,
        deleted: false,
        createdAt: '2026-10-20T00:00:00Z',
        reactionsCount: 0,
      },
    ];
    openChannel();
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());

    fireEvent.contextMenu(
      (await screen.findAllByText('mensaje ofensivo'))[0]!.closest('button')!,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reportar mensaje' }));
    fireEvent.change(screen.getByLabelText('Motivo del reporte'), {
      target: { value: 'insultos' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }));

    await waitFor(() =>
      expect(createReport).toHaveBeenCalledWith(server.id, {
        targetType: 'MESSAGE',
        messageId: 'message',
        reason: 'insultos',
      }),
    );
    expect(await screen.findByText(/Enviamos tu reporte/)).toBeVisible();
  });

  it('informa el motivo de un mensaje bloqueado por palabras prohibidas y deja descartarlo', async () => {
    conversation.pending = [
      {
        clientMsgId: 'blocked-1',
        content: 'sos un troll',
        status: 'failed',
        error: 'El mensaje tiene una palabra prohibida en este servidor: «troll».',
        blocked: true,
      },
    ];
    openChannel();

    expect(
      await screen.findByText(
        'El mensaje tiene una palabra prohibida en este servidor: «troll».',
      ),
    ).toBeVisible();
    // Reintentar el mismo texto volvería a fallar: solo se ofrece descartarlo.
    expect(screen.queryByText('Reintentar envío')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar mensaje no enviado' }));
    expect(conversation.discard).toHaveBeenCalledWith('blocked-1');
    expect(conversation.retry).not.toHaveBeenCalled();
  });

  it('un envío fallido por otro motivo sigue ofreciendo reintentar', async () => {
    conversation.pending = [
      { clientMsgId: 'failed-1', content: 'hola', status: 'failed', error: 'offline' },
    ];
    openChannel();

    expect(await screen.findByText('Reintentar envío')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Descartar mensaje no enviado' }),
    ).not.toBeInTheDocument();
  });

  it('no ofrece reportar un mensaje propio', async () => {
    conversation.messages = [
      {
        messageId: 'mine',
        channelId: channel.id,
        authorId: ME,
        content: 'mi mensaje',
        mentions: [],
        edited: false,
        deleted: false,
        createdAt: '2026-10-20T00:00:00Z',
        reactionsCount: 0,
      },
    ];
    openChannel();
    await waitFor(() => expect(usersApi.getByIds).toHaveBeenCalled());

    fireEvent.contextMenu((await screen.findAllByText('mi mensaje'))[0]!.closest('button')!);
    expect(screen.getByText('Reaccionar')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Reportar mensaje' })).not.toBeInTheDocument();
  });
});

describe('ChannelScreen: scroll al enviar', () => {
  const message = (index: number, authorId = OTHER): Core.Message => ({
    messageId: `old-${index}`,
    channelId: channel.id,
    authorId,
    content: `mensaje viejo ${index}`,
    mentions: [],
    edited: false,
    deleted: false,
    createdAt: `2026-10-20T00:${String(index).padStart(2, '0')}:00Z`,
    reactionsCount: 0,
  });
  const history = Array.from({ length: 30 }, (_, index) => message(index));
  const tree = () => (
    <AuthProvider>
      <NavigationProvider>
        <ChannelScreen channel={channel} server={server} />
      </NavigationProvider>
    </AuthProvider>
  );

  /** El usuario se fue a leer arriba: lejos del final. */
  const scrollUp = () =>
    list.onScroll?.({
      nativeEvent: {
        contentOffset: { y: 200 },
        contentSize: { height: 3000 },
        layoutMeasurement: { height: 600 },
      },
    });

  /** Manda "hola" y lo devuelve como pendiente, como hace el core. */
  const sendHola = async (rerender: (ui: React.ReactElement) => void) => {
    fireEvent.change(screen.getByPlaceholderText('Mensaje en #general'), {
      target: { value: 'hola' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(conversation.send).toHaveBeenCalled());
    conversation.pending = [
      { clientMsgId: 'client-1', content: 'hola', status: 'pending', error: null },
    ];
    rerender(tree());
  };

  /** El servidor lo confirma: sale de pendientes y entra al historial con su id. */
  const confirmHola = (rerender: (ui: React.ReactElement) => void) => {
    conversation.pending = [];
    conversation.messages = [
      ...history,
      { ...message(99, ME), messageId: 'mine', clientMsgId: 'client-1', content: 'hola' },
    ];
    rerender(tree());
  };

  it('abre en los mensajes recientes sin recorrer ni estimar alturas del historial', async () => {
    conversation.isLoading = true;
    conversation.messages = [];
    const { rerender } = render(tree());
    await screen.findByPlaceholderText('Mensaje en #general');
    expect(list.props.maintainVisibleContentPosition).toBeUndefined();
    conversation.isLoading = false;
    conversation.messages = history;
    rerender(tree());
    await screen.findByText('mensaje viejo 29');
    expect(list.props.inverted).toBe(true);
    expect(list.data[0].messageId).toBe('old-29');
    expect(list.data.at(-1)?.messageId).toBe('old-0');
    expect(list.scrolls.every((scroll) => scroll === 'offset:0')).toBe(true);
    expect(list.offsetAnimations.every((animated) => animated === false)).toBe(true);
    expect(list.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0 });
    expect(list.props.ListFooterComponent).toBeTruthy();
  });

  it('conserva el ancla leyendo mensajes viejos al paginar hacia arriba', async () => {
    conversation.messages = history;
    conversation.hasMore = true;
    const { rerender } = render(tree());
    await screen.findByText('mensaje viejo 29');
    scrollUp();
    list.scrolls = [];
    (list.props.onEndReached as () => void)();
    expect(conversation.loadOlder).toHaveBeenCalledOnce();
    conversation.messages = [{ ...message(0), messageId: 'older' }, ...history];
    rerender(tree());
    expect(list.data.at(-1)?.messageId).toBe('older');
    expect(list.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0 });
    expect(list.scrolls).toEqual([]);
  });

  it('sigue cambios de altura de imágenes y emojis solo estando cerca del final', async () => {
    conversation.messages = history;
    render(tree());
    await screen.findByText('mensaje viejo 29');
    list.scrolls = [];
    list.contentSizeChanged?.(390, 5000);
    expect(list.scrolls).toEqual(['offset:0']);
    scrollUp();
    list.scrolls = [];
    list.contentSizeChanged?.(390, 8000);
    expect(list.scrolls).toEqual([]);
  });

  it('oculta el historial hasta ubicar el mensaje específico y reintenta con medidas reales', async () => {
    conversation.messages = history;
    const targetTree = (id: string) => (
      <AuthProvider><NavigationProvider>
        <ChannelScreen channel={channel} server={server} initialMessageId={id} />
      </NavigationProvider></AuthProvider>
    );
    const { rerender } = render(targetTree('old-4'));
    await screen.findByText('mensaje viejo 29');
    expect(list.props.style).toEqual({ opacity: 0 });
    expect(list.scrolls).toContain('index:25');
    list.scrolls = [];
    (list.props.onScrollToIndexFailed as (info: unknown) => void)({ index: 25, averageItemLength: 90 });
    expect(list.scrolls).toEqual(['offset:2250']);
    act(() => list.viewableChanged?.({ viewableItems: [
      { item: history[4], index: 25, isViewable: true },
    ] }));
    expect(list.props.style).toBeUndefined();
    expect(list.scrolls.at(-1)).toBe('index:25');
    list.scrolls = [];
    list.contentSizeChanged?.(390, 9000);
    expect(list.scrolls).toEqual([]);
    // La callback estable debe usar el nuevo destino y no el del primer render.
    rerender(targetTree('old-8'));
    expect(list.props.style).toEqual({ opacity: 0 });
    act(() => list.viewableChanged?.({ viewableItems: [
      { item: history[8], index: 21, isViewable: true },
    ] }));
    expect(list.props.style).toBeUndefined();
    expect(list.scrolls.at(-1)).toBe('index:21');
  });

  it('al enviar y al confirmarse queda al final real, sin saltar a una posición estimada', async () => {
    conversation.messages = history;
    const { rerender } = render(tree());
    await screen.findByText('mensaje viejo 29');

    list.scrolls = [];
    await sendHola(rerender);
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));

    list.scrolls = [];
    confirmHola(rerender);
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));
    expect(list.scrolls).not.toContain('estimated');
  });

  it('leyendo mensajes viejos, enviar baja hasta el mensaje propio', async () => {
    conversation.messages = history;
    const { rerender } = render(tree());
    await screen.findByText('mensaje viejo 29');
    scrollUp();

    list.scrolls = [];
    await sendHola(rerender);
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));
    confirmHola(rerender);
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));
  });

  it('leyendo mensajes viejos, un mensaje de otro no mueve la lista', async () => {
    conversation.messages = history;
    const { rerender } = render(tree());
    await screen.findByText('mensaje viejo 29');
    scrollUp();

    list.scrolls = [];
    conversation.messages = [...history, { ...message(40), content: 'de Bruno' }];
    rerender(tree());
    await screen.findByText('de Bruno');
    expect(list.scrolls).toEqual([]);
  });

  it('abajo de todo, un mensaje de otro se ve sin scrollear', async () => {
    conversation.messages = history;
    const { rerender } = render(tree());
    await screen.findByText('mensaje viejo 29');

    list.scrolls = [];
    conversation.messages = [...history, { ...message(40), content: 'de Bruno' }];
    rerender(tree());
    await screen.findByText('de Bruno');
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));
  });
});

describe('ChannelScreen: orden de la caja de mensajes', () => {
  it('como en la web: Emojis siempre y Enviar solo con algo para mandar', async () => {
    openChannel();
    const input = await screen.findByPlaceholderText('Mensaje en #general');
    expect(screen.getByRole('button', { name: 'Emojis y GIFs' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();

    fireEvent.change(input, { target: { value: 'hola' } });
    expect(screen.getByRole('button', { name: 'Emojis y GIFs' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeVisible();

    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();
  });

  it('como en la web: +, el campo, Emojis y Enviar', async () => {
    openChannel();
    const input = await screen.findByPlaceholderText('Mensaje en #general');
    fireEvent.change(input, { target: { value: 'hola' } });
    const order = [
      screen.getByRole('button', { name: 'Más opciones' }),
      input,
      screen.getByRole('button', { name: 'Emojis y GIFs' }),
      screen.getByRole('button', { name: 'Enviar' }),
    ];
    order.slice(1).forEach((element, index) =>
      expect(order[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(),
    );
  });
});

describe('ChannelScreen: mensajes eliminados y "Tú", como en la web', () => {
  const base: Core.Message = {
    messageId: 'm1',
    channelId: channel.id,
    authorId: OTHER,
    content: '',
    mentions: [],
    edited: false,
    deleted: false,
    createdAt: '2026-10-20T15:30:00Z',
    reactionsCount: 0,
  };
  const timeOf = (iso: string) =>
    new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  it('un eliminado muestra el autor y la hora, con el texto en cursiva y sin acciones', async () => {
    conversation.messages = [{ ...base, deleted: true, edited: true }];
    openChannel();

    const text = await screen.findByText('Mensaje eliminado.');
    const row = text.closest('button')!;
    expect(await within(row).findByText('Bruno')).toBeInTheDocument();
    expect(within(row).getByText(timeOf(base.createdAt))).toBeInTheDocument();
    // Sin marcas de editado ni menú al mantener presionado.
    expect(within(row).queryByText('(editado)')).toBeNull();
    fireEvent.contextMenu(row);
    expect(screen.queryByText('Reaccionar')).toBeNull();
  });

  it('varios eliminados seguidos del mismo autor llevan cada uno su autor, como los normales', async () => {
    conversation.messages = [
      { ...base, messageId: 'm1', deleted: true },
      { ...base, messageId: 'm2', deleted: true, createdAt: '2026-10-20T15:31:00Z' },
      { ...base, messageId: 'm3', content: 'sigo acá', createdAt: '2026-10-20T15:32:00Z' },
    ];
    openChannel();
    await screen.findByText('sigo acá');
    expect(screen.getAllByText('Mensaje eliminado.')).toHaveLength(2);
    await waitFor(() => expect(screen.getAllByText('Bruno')).toHaveLength(3));
  });

  it('los mensajes propios dicen "Tú" (también eliminados y pendientes); los ajenos, el nombre', async () => {
    conversation.messages = [
      { ...base, messageId: 'mine', authorId: ME, content: 'hola, soy yo' },
      { ...base, messageId: 'mine-deleted', authorId: ME, deleted: true },
      { ...base, messageId: 'other', content: 'hola, soy Bruno' },
    ];
    conversation.pending = [
      { clientMsgId: 'c1', content: 'enviando esto', status: 'pending', error: null },
    ];
    openChannel();

    const own = (await screen.findByText('hola, soy yo')).closest('button')!;
    expect(within(own).getByText('Tú')).toBeInTheDocument();
    expect(within(own).queryByText('Ana')).toBeNull();
    const ownDeleted = screen.getByText('Mensaje eliminado.').closest('button')!;
    expect(within(ownDeleted).getByText('Tú')).toBeInTheDocument();
    const pending = screen.getByText('enviando esto').closest('button')!;
    expect(within(pending).getByText('Tú')).toBeInTheDocument();
    const other = screen.getByText('hola, soy Bruno').closest('button')!;
    await waitFor(() => expect(within(other).getByText('Bruno')).toBeInTheDocument());
    expect(within(other).queryByText('Tú')).toBeNull();
  });

  it('la cita de un mensaje propio dice "@Tú"', async () => {
    conversation.messages = [
      { ...base, messageId: 'mine', authorId: ME, content: 'original mío' },
      {
        ...base,
        messageId: 'reply',
        content: 'te respondo',
        replyTo: {
          messageId: 'mine',
          authorId: ME,
          content: 'original mío',
          mentions: [],
          deleted: false,
        },
      } as Core.Message,
    ];
    openChannel();
    const reply = (await screen.findByText('te respondo')).closest('button')!;
    expect(within(reply).getByText('@Tú')).toBeInTheDocument();
  });
});

describe('ChannelScreen: separadores por día', () => {
  // Mediodía local: el mismo día en cualquier zona horaria.
  const at = (month: number, day: number, hour = 12) =>
    new Date(2026, month - 1, day, hour).toISOString();
  const message = (id: string, createdAt: string, content: string): Core.Message => ({
    messageId: id,
    channelId: channel.id,
    authorId: OTHER,
    content,
    mentions: [],
    edited: false,
    deleted: false,
    createdAt,
    reactionsCount: 0,
  });
  const follows = (before: Element, after: Element) =>
    Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);
  const tree = () => (
    <AuthProvider>
      <NavigationProvider>
        <ChannelScreen channel={channel} server={server} />
      </NavigationProvider>
    </AuthProvider>
  );

  it('una línea con la fecha entre días distintos y ninguna entre mensajes del mismo día', async () => {
    conversation.messages = [
      message('a', at(10, 29, 10), 'del 29 a la mañana'),
      message('b', at(10, 29, 18), 'del 29 a la tarde'),
      message('c', at(10, 30), 'del 30'),
    ];
    openChannel();
    await screen.findByText('del 30');

    expect(screen.getAllByText('29 de octubre de 2026')).toHaveLength(1);
    expect(screen.getAllByText('30 de octubre de 2026')).toHaveLength(1);
    const day29 = screen.getByText('29 de octubre de 2026');
    const day30 = screen.getByText('30 de octubre de 2026');
    expect(follows(day29, screen.getByText('del 29 a la mañana'))).toBe(true);
    // Entre los dos del 29 no hay otra línea; la del 30 va justo antes de su mensaje.
    expect(follows(day30, screen.getByText('del 29 a la tarde'))).toBe(true);
    expect(follows(day30, screen.getByText('del 30'))).toBe(true);
  });

  it('cargar mensajes viejos del mismo día no duplica la línea', async () => {
    conversation.messages = [message('b', at(10, 29, 18), 'del 29 a la tarde')];
    const { rerender } = render(tree());
    await screen.findByText('del 29 a la tarde');
    expect(screen.getAllByText('29 de octubre de 2026')).toHaveLength(1);

    conversation.messages = [
      message('a', at(10, 29, 10), 'del 29 a la mañana'),
      message('b', at(10, 29, 18), 'del 29 a la tarde'),
    ];
    rerender(tree());
    await screen.findByText('del 29 a la mañana');
    expect(screen.getAllByText('29 de octubre de 2026')).toHaveLength(1);
  });

  it('tocar una cita sigue yendo al índice del mensaje citado, no a un separador', async () => {
    conversation.messages = [
      message('x', at(10, 28), 'del 28'),
      message('target', at(10, 29), 'el original'),
      message('y', at(10, 30), 'del 30'),
      {
        ...message('reply', at(10, 30, 15), 'te respondo'),
        replyTo: {
          messageId: 'target',
          authorId: OTHER,
          content: 'el original',
          mentions: [],
          deleted: false,
        },
      } as Core.Message,
    ];
    openChannel();
    await screen.findByText('te respondo');
    list.scrolls = [];

    fireEvent.click(await screen.findByRole('button', { name: /^Responde a .*el original$/ }));
    expect(list.scrolls.at(-1)).toBe('index:2');
  });

  it('el mensaje que se envía va en el día de hoy y la lista queda al final', async () => {
    conversation.messages = [message('old', at(10, 29), 'de otro día')];
    const { rerender } = render(tree());
    await screen.findByText('de otro día');
    list.scrolls = [];

    fireEvent.change(screen.getByPlaceholderText('Mensaje en #general'), {
      target: { value: 'hola' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(conversation.send).toHaveBeenCalled());
    conversation.pending = [
      { clientMsgId: 'client-1', content: 'hola', status: 'pending', error: null },
    ];
    rerender(tree());

    const now = new Date();
    const today = `${now.getDate()} de ${now.toLocaleDateString('es', { month: 'long' })} de ${now.getFullYear()}`;
    expect(await screen.findByText(today)).toBeInTheDocument();
    expect(follows(screen.getByText(today), screen.getByText('hola'))).toBe(true);
    await waitFor(() => expect(list.scrolls.at(-1)).toBe('offset:0'));
    expect(list.scrolls).not.toContain('estimated');
  });
});
