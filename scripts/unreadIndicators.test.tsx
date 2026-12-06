import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  AuthContext,
  UnreadContext,
  clearThreadCache,
  UnreadProvider,
  configureDiscordia,
  createMemoryStorage,
  useUnread,
} from '@discordia/core';
import type {
  AuthContextValue,
  Channel,
  NotificationsSocket,
  ReadStatesResponse,
  MentionNotification,
  ServerSummary,
  ThreadChannel,
  UnreadContextValue,
} from '@discordia/core';

import { setAppState } from './nativeTestHost';
import { MentionBadge } from '../src/components/MentionBadge';
import { formatMentionCount, mentionCountLabel } from '../src/mentionCount';
import { MessageThreadCard } from '../src/components/ThreadNotices';
import { ThreadsSheet } from '../src/components/ThreadsSheet';
import { NavigationProvider, useNav } from '../src/navigation';
import { ChannelScreen } from '../src/screens/ChannelScreen';
import { HomeScreen } from '../src/screens/HomeScreen';
import { ServersProvider } from '../src/servers';
import { ServerScreen } from '../src/screens/ServerScreen';

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// ServerScreen entra a canales de voz: sin llamada activa alcanza para estos tests.
vi.mock('../src/voice/useVoice', () => ({
  useVoice: () => ({
    status: 'idle',
    activeChannel: null,
    isMuted: false,
    liveMuted: {},
    speaking: {},
    error: null,
    micError: null,
    join: vi.fn(),
    leave: vi.fn(),
    toggleMute: vi.fn(),
    dismissError: vi.fn(),
  }),
}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listChannels: vi.fn(),
  listCategories: vi.fn(),
  getThread: vi.fn(),
  lastMessageId: 'm1' as string | null,
  mentions: [] as MentionNotification[],
  dismissMention: vi.fn(),
  dismissAllMentions: vi.fn(),
}));
// Core real (UnreadContext, UnreadProvider, reducer); solo red y sockets falsos.
vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  // Lugares (canal o hilo) con la API falsa: core los resuelve por dentro.
  const placesApi = {
    listChannels: (...args: Parameters<typeof actual.serversApi.listChannels>) => mocks.listChannels(...args),
    getThread: (...args: Parameters<typeof actual.serversApi.getThread>) => mocks.getThread(...args),
  };
  return {
    ...actual,
    serversApi: {
      ...actual.serversApi,
      list: mocks.list,
      listChannels: mocks.listChannels,
      listCategories: mocks.listCategories,
    },
    useServerOrderRealtime: () => undefined,
    useUserProfiles: () => ({}),
    useVoicePresence: () => ({ presence: {} }),
    useMentionNotifications: () => ({
      mentions: mocks.mentions,
      dismiss: mocks.dismissMention,
      dismissAll: mocks.dismissAllMentions,
    }),
    useChannelPlaces: (...[items, known]: Parameters<typeof actual.useChannelPlaces>) =>
      actual.useChannelPlaces(items, known, { api: placesApi }),
    useChannelUnreadWithThreads: (
      ...[serverId, known]: Parameters<typeof actual.useChannelUnreadWithThreads>
    ) => actual.useChannelUnreadWithThreads(serverId, known, { api: placesApi }),
    useServerMembers: () => ({ members: [] }),
    useServerRoles: () => ({ roles: [] }),
    useServerPermissions: () => ({ permissions: null }),
    useChannelRealtime: () => ({
      messages: [],
      pending: [],
      isLoading: false,
      error: null,
      isLoadingOlder: false,
      olderError: null,
      hasMore: false,
      isConnected: true,
      connectionError: null,
      typingUserIds: [],
      notifyTyping: () => {},
      send: vi.fn(),
      retry: vi.fn(),
      reload: vi.fn(),
      loadOlder: vi.fn(),
      lastMessageId: mocks.lastMessageId,
    }),
  };
});

const auth: AuthContextValue = {
  user: {
    id: 'me',
    name: 'Ana',
    email: 'ana@test.local',
    role: 'user',
    created_at: '2026-01-01T00:00:00.000Z',
  },
  accessToken: 'token',
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};

const servers: ServerSummary[] = [
  { id: 's1', name: 'Alpha', iconUrl: null, ownerId: 'other' },
  { id: 's2', name: 'Beta', iconUrl: null, ownerId: 'other' },
  { id: 's3', name: 'Gamma', iconUrl: null, ownerId: 'other' },
];
const channel = (
  id: string,
  name: string,
  type: 'TEXT' | 'VOICE' = 'TEXT',
  position = 0,
): Channel => ({
  id,
  serverId: 's1',
  name,
  type,
  topic: null,
  categoryId: null,
  position,
  createdAt: '2026-01-01T00:00:00.000Z',
});
const channels = [
  channel('c1', 'general', 'TEXT', 0),
  channel('c2', 'random', 'TEXT', 1),
  channel('c3', 'charla', 'VOICE', 2),
  channel('c4', 'tranquilo', 'TEXT', 3),
];

function unreadValue(
  overrides: Partial<UnreadContextValue> = {},
): UnreadContextValue {
  return {
    isChannelUnread: () => false,
    unreadServerIds: new Set(),
    unreadByServer: [],
    channelMentionCount: () => 0,
    serverMentionCount: () => 0,
    totalMentionCount: 0,
    directUnreadCount: () => 0,
    totalDirectUnreadCount: 0,
    unreadDirects: [],
    markChannelRead: vi.fn(),
    markDirectRead: vi.fn(),
    markAllRead: vi.fn(async () => undefined),
    setActiveChannel: vi.fn(),
    setActiveConversation: vi.fn(),
    ...overrides,
  };
}

const providers = (children: ReactNode, unread?: UnreadContextValue) => (
  <AuthContext.Provider value={auth}>
    <NavigationProvider>
      <ServersProvider>
        {unread ? <UnreadContext.Provider value={unread}>{children}</UnreadContext.Provider> : children}
      </ServersProvider>
    </NavigationProvider>
  </AuthContext.Provider>
);

beforeEach(() => {
  // El provider real de core lee la sesión del storage configurado.
  configureDiscordia({
    apiUrl: 'https://example.test',
    messagingUrl: 'https://example.test',
    storage: createMemoryStorage(),
  });
  mocks.list.mockResolvedValue(servers);
  mocks.listChannels.mockResolvedValue(channels);
  mocks.listCategories.mockResolvedValue([]);
  mocks.lastMessageId = 'm1';
  mocks.mentions = [];
  mocks.getThread.mockRejectedValue(new ApiError('thread not found', 404, null));
  clearThreadCache();
  setAppState('active');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('MentionBadge', () => {
  it('is hidden at 0 and shows the count in red with a singular or plural label', () => {
    const { rerender } = render(<MentionBadge count={0} />);
    expect(screen.queryByRole('img')).toBeNull();

    rerender(<MentionBadge count={1} />);
    expect(screen.getByRole('img', { name: '1 mención' })).toHaveTextContent(
      '1',
    );

    rerender(<MentionBadge count={7} />);
    expect(screen.getByRole('img', { name: '7 menciones' })).toHaveTextContent(
      '7',
    );
  });

  it('caps at 99+ keeping the real number in the label', () => {
    render(<MentionBadge count={120} />);
    expect(
      screen.getByRole('img', { name: '120 menciones' }),
    ).toHaveTextContent('99+');
    expect(formatMentionCount(99)).toBe('99');
    expect(formatMentionCount(100)).toBe('99+');
    expect(mentionCountLabel(2)).toBe('2 menciones');
  });
});

describe('HomeScreen (servers)', () => {
  const mentions: Record<string, number> = { s1: 0, s2: 3, s3: 0 };
  const renderHome = (unread: UnreadContextValue) =>
    render(providers(<HomeScreen />, unread));

  it('31 CA2 + CA3: dot alone for activity, dot + red badge with mentions, nothing when read', async () => {
    renderHome(
      unreadValue({
        unreadServerIds: new Set(['s1', 's2']),
        serverMentionCount: (serverId) => mentions[serverId] ?? 0,
      }),
    );

    const alpha = await screen.findByRole('button', {
      name: 'Alpha, Servidor, tiene mensajes sin leer',
    });
    expect(
      within(alpha).getByRole('img', { name: 'tiene mensajes sin leer' }),
    ).toBeInTheDocument();
    expect(within(alpha).queryByRole('img', { name: /menci/ })).toBeNull();

    const beta = screen.getByRole('button', {
      name: 'Beta, Servidor, tiene mensajes sin leer, 3 menciones',
    });
    expect(
      within(beta).getByRole('img', { name: 'tiene mensajes sin leer' }),
    ).toBeInTheDocument();
    expect(
      within(beta).getByRole('img', { name: '3 menciones' }),
    ).toHaveTextContent('3');

    // Leído y sin menciones: ni punto ni badge (y sin label extra).
    const gamma = screen.getByRole('button', { name: /Gamma/ });
    expect(gamma).not.toHaveAttribute('aria-label');
    expect(within(gamma).queryByRole('img')).toBeNull();
  });

  it('32 CA2: "Marcar todo como leído" only with something unread, and it calls the ack-all', async () => {
    const markAllRead = vi.fn(async () => undefined);
    renderHome(unreadValue({ unreadServerIds: new Set(['s1']), markAllRead }));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Marcar todo como leído' }),
    );

    await waitFor(() => expect(markAllRead).toHaveBeenCalledTimes(1));
    cleanup();

    renderHome(unreadValue());
    await screen.findByText('Alpha');
    expect(
      screen.queryByRole('button', { name: 'Marcar todo como leído' }),
    ).toBeNull();
  });
});

describe('ServerScreen (channels)', () => {
  const renderServer = (unread?: UnreadContextValue) =>
    render(providers(<ServerScreen server={servers[0]!} />, unread));

  it('a channel adds its threads: counter with their mentions, unread mark without them', async () => {
    mocks.getThread.mockImplementation(async (_serverId: string, id: string) => {
      if (id === 't1' || id === 't2') return { ...channel(id, `hilo ${id}`), type: 'THREAD', parentChannelId: id === 't1' ? 'c1' : 'c2' };
      throw new ApiError('thread not found', 404, null);
    });
    // Los hilos tienen su propia entrada (por id); c1 y c2 están leídos.
    const entries: Record<string, number> = { t1: 3, t2: 0, oculto: 4 };
    renderServer(
      unreadValue({
        unreadByServer: [
          {
            serverId: 's1',
            channels: Object.entries(entries).map(([channelId, mentionCount]) => ({
              channelId,
              lastMessageId: 'm',
              lastMessageAt: '2026-11-30T10:00:00.000Z',
              mentionCount,
            })),
          },
        ],
        isChannelUnread: (id) => id in entries,
        channelMentionCount: (id) => entries[id] ?? 0,
      }),
    );

    const general = await screen.findByRole('button', {
      name: '# general, tiene mensajes sin leer, 3 menciones',
    });
    expect(within(general).getByRole('img', { name: '3 menciones' })).toHaveTextContent('3');
    const random = await screen.findByRole('button', { name: '# random, tiene mensajes sin leer' });
    expect(within(random).queryByRole('img', { name: /menci/ })).toBeNull();
    // Un id que no es un hilo no se suma a nadie.
    expect(within(screen.getByRole('button', { name: /tranquilo/ })).queryByRole('img')).toBeNull();
    expect(mocks.getThread).toHaveBeenCalledTimes(3);
  });

  it('31 CA1 + CA3: unread mark per channel, red badge on channels with mentions (voice chat too)', async () => {
    const unread = new Set(['c1', 'c2', 'c3']);
    const mentions: Record<string, number> = { c1: 2, c3: 5 };
    renderServer(
      unreadValue({
        isChannelUnread: (id) => unread.has(id),
        channelMentionCount: (id) => mentions[id] ?? 0,
      }),
    );

    // Las filas llevan el símbolo del canal en el nombre ("# general", "🔊 charla").
    const general = await screen.findByRole('button', {
      name: '# general, tiene mensajes sin leer, 2 menciones',
    });
    expect(
      within(general).getByRole('img', { name: '2 menciones' }),
    ).toHaveTextContent('2');
    expect(
      within(general).getByRole('img', { name: 'tiene mensajes sin leer' }),
    ).toBeInTheDocument();

    const random = screen.getByRole('button', {
      name: '# random, tiene mensajes sin leer',
    });
    expect(within(random).queryByRole('img', { name: /menci/ })).toBeNull();

    // Voz: su chat de texto también marca las menciones.
    const voice = screen.getByRole('button', {
      name: '🔊 charla, tiene mensajes sin leer, 5 menciones',
    });
    expect(within(voice).getByRole('img', { name: '5 menciones' })).toHaveTextContent('5');

    // Leído y sin menciones: ni marca ni badge (y sin label extra).
    const quiet = screen.getByRole('button', { name: /tranquilo/ });
    expect(quiet).not.toHaveAttribute('aria-label');
    expect(within(quiet).queryByRole('img')).toBeNull();
  });

  it('hides the badge of the open channel, with the real core provider', async () => {
    const snapshot: ReadStatesResponse = {
      servers: [
        {
          serverId: 's1',
          channels: [
            {
              channelId: 'c1',
              lastMessageId: 'm9',
              lastMessageAt: '2026-10-19T12:00:00.000Z',
              mentionCount: 2,
            },
          ],
        },
      ],
      directs: [],
    };
    const api = {
      list: vi.fn(async () => snapshot),
      ack: vi.fn(async () => undefined),
      ackAll: vi.fn(async () => undefined),
      ackDirect: vi.fn(async () => undefined),
    };
    const handlers = new Map<string, (payload?: unknown) => void>();
    const socket = {
      active: true,
      on: (event: string, handler: (payload?: unknown) => void) =>
        handlers.set(event, handler),
      off: () => socket,
      connect: () => socket,
      disconnect: () => socket,
    };
    let openChannel: (id: string | null) => void = () => undefined;
    function ActiveChannelProbe() {
      const { setActiveChannel } = useUnread();
      openChannel = setActiveChannel;
      return null;
    }

    render(
      providers(
        <UnreadProvider
          api={api}
          createSocket={() => socket as unknown as NotificationsSocket}
          isVisible={() => true}
        >
          <ActiveChannelProbe />
          <ServerScreen server={servers[0]!} />
        </UnreadProvider>,
      ),
    );
    act(() => handlers.get('connect')?.());

    // El badge de la fila del canal (la campana también cuenta menciones: se mira la fila).
    const generalRow = () =>
      screen.getByText('# general').closest('[tabindex]') as HTMLElement;
    await screen.findByText('# general');
    expect(
      await within(generalRow()).findByRole('img', { name: '2 menciones' }),
    ).toBeInTheDocument();

    // El canal queda abierto (como lo registra ChannelScreen): sin badge.
    act(() => openChannel('c1'));
    expect(
      within(generalRow()).queryByRole('img', { name: '2 menciones' }),
    ).toBeNull();

    act(() => openChannel(null));
    expect(
      within(generalRow()).getByRole('img', { name: '2 menciones' }),
    ).toBeInTheDocument();
  });
});

describe('Campana de notificaciones (como la web)', () => {
  const dot = (bell: HTMLElement) =>
    within(bell).queryByRole('img', { name: 'tiene mensajes sin leer' });
  const badge = (bell: HTMLElement) =>
    within(bell).queryByRole('img', { name: /menci/ });

  it('no leídos sin menciones: solo el punto blanco', async () => {
    render(
      providers(<HomeScreen />, unreadValue({ unreadServerIds: new Set(['s1']) })),
    );
    const bell = await screen.findByRole('button', {
      name: 'Notificaciones, tiene mensajes sin leer',
    });
    expect(dot(bell)).toBeInTheDocument();
    expect(badge(bell)).toBeNull();
  });

  it('DMs sin leer sin menciones: también el punto, sin número', async () => {
    render(providers(<HomeScreen />, unreadValue({ totalDirectUnreadCount: 3 })));
    const bell = await screen.findByRole('button', {
      name: 'Notificaciones, tiene mensajes sin leer',
    });
    expect(dot(bell)).toBeInTheDocument();
    expect(badge(bell)).toBeNull();
  });

  it('con menciones: el badge con las menciones, junto con el punto', async () => {
    render(
      providers(
        <HomeScreen />,
        unreadValue({
          unreadServerIds: new Set(['s1']),
          totalMentionCount: 2,
          totalDirectUnreadCount: 3,
        }),
      ),
    );
    const bell = await screen.findByRole('button', {
      name: 'Notificaciones, 2 menciones',
    });
    expect(badge(bell)).toHaveAccessibleName('2 menciones');
    expect(badge(bell)).toHaveTextContent('2');
    expect(dot(bell)).toBeInTheDocument();
  });

  it('el número tiene tope 9+, como la web (el label dice el número real)', async () => {
    render(
      providers(
        <HomeScreen />,
        unreadValue({ unreadServerIds: new Set(['s1']), totalMentionCount: 12 }),
      ),
    );
    const bell = await screen.findByRole('button', {
      name: 'Notificaciones, 12 menciones',
    });
    expect(badge(bell)).toHaveTextContent('9+');
  });

  it('todo leído: ni punto ni badge', async () => {
    render(providers(<HomeScreen />, unreadValue()));
    const bell = await screen.findByRole('button', { name: 'Notificaciones' });
    expect(within(bell).queryByRole('img')).toBeNull();
  });

  it('el servidor y el canal usan la misma campana', async () => {
    const totals = () =>
      unreadValue({
        unreadServerIds: new Set(['s1']),
        totalMentionCount: 2,
        totalDirectUnreadCount: 3,
      });
    const { unmount } = render(
      providers(<ServerScreen server={servers[0]!} />, totals()),
    );
    let bell = await screen.findByRole('button', {
      name: 'Notificaciones, 2 menciones',
    });
    expect(badge(bell)).toHaveTextContent('2');
    expect(dot(bell)).toBeInTheDocument();
    unmount();

    render(
      providers(
        <ChannelScreen channel={channels[0]!} server={servers[0]!} />,
        totals(),
      ),
    );
    bell = await screen.findByRole('button', {
      name: 'Notificaciones, 2 menciones',
    });
    expect(badge(bell)).toHaveTextContent('2');
    expect(dot(bell)).toBeInTheDocument();
  });
});

describe('ChannelScreen (32 CA1)', () => {
  const renderChannel = (unread: UnreadContextValue) =>
    render(
      providers(
        <ChannelScreen channel={channels[0]!} server={servers[0]!} />,
        unread,
      ),
    );

  it('registers the open channel and acks its last message after the debounce', async () => {
    vi.useFakeTimers();
    const unread = unreadValue();
    const { unmount } = renderChannel(unread);
    await act(async () => {});

    expect(unread.setActiveChannel).toHaveBeenCalledWith('c1');
    expect(unread.markChannelRead).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(500));
    expect(unread.markChannelRead).toHaveBeenCalledWith('c1', 'm1');

    unmount();
    expect(unread.setActiveChannel).toHaveBeenLastCalledWith(null);
  });

  it('does not ack while the app is in the background, and does when it comes back', async () => {
    vi.useFakeTimers();
    setAppState('background');
    const unread = unreadValue();
    renderChannel(unread);
    await act(async () => {});

    act(() => vi.advanceTimersByTime(2000));
    expect(unread.markChannelRead).not.toHaveBeenCalled();

    act(() => setAppState('active'));
    act(() => vi.advanceTimersByTime(500));
    expect(unread.markChannelRead).toHaveBeenCalledWith('c1', 'm1');
  });

  it('does not ack an empty channel', async () => {
    vi.useFakeTimers();
    mocks.lastMessageId = null;
    const unread = unreadValue();
    renderChannel(unread);
    await act(async () => {});

    act(() => vi.advanceTimersByTime(2000));
    expect(unread.markChannelRead).not.toHaveBeenCalled();
  });
});

/** Muestra la ruta actual (a dónde navegó la pantalla). */
function RouteProbe() {
  const { route } = useNav();
  return <p data-testid="route">{JSON.stringify(route)}</p>;
}

describe('Banner de mención en vivo', () => {
  const thread = {
    ...channel('t1', 'Plan de release'),
    type: 'THREAD',
    parentChannelId: 'c1',
  } as unknown as ThreadChannel;
  const mentionIn = (channelId: string): MentionNotification => ({
    serverId: 's1',
    channelId,
    messageId: 'mt',
    authorId: 'bruno',
    createdAt: '2026-10-21T10:00:00.000Z',
  });

  it('dice "Hilo · #padre" y navega como el centro y el push (channel-link con el mensaje)', async () => {
    mocks.getThread.mockResolvedValue(thread);
    mocks.mentions = [mentionIn('t1')];
    render(
      providers(
        <>
          <ChannelScreen channel={channels[1]!} server={servers[0]!} />
          <RouteProbe />
        </>,
        unreadValue(),
      ),
    );

    const banner = await screen.findByRole('button', {
      name: /Te mencionó Usuario desconocido en Plan de release · #general/,
    });
    fireEvent.click(banner);
    expect(mocks.dismissMention).toHaveBeenCalledWith('mt');
    const route = JSON.parse(screen.getByTestId('route').textContent ?? '{}');
    expect(route).toMatchObject({
      name: 'channel-link',
      serverId: 's1',
      channelId: 't1',
      messageId: 'mt',
      back: { name: 'channel', channel: { id: 'c2' } },
    });
  });

  it('en un canal dice "#canal"; un hilo que no se puede resolver, "un hilo"', async () => {
    mocks.mentions = [mentionIn('c1')];
    const { unmount } = render(
      providers(<ChannelScreen channel={channels[1]!} server={servers[0]!} />, unreadValue()),
    );
    expect(await screen.findByRole('button', { name: /Te mencionó Usuario desconocido en #general/ })).toBeInTheDocument();
    unmount();

    mocks.mentions = [mentionIn('t-borrado')];
    render(providers(<ChannelScreen channel={channels[1]!} server={servers[0]!} />, unreadValue()));
    expect(await screen.findByRole('button', { name: /Te mencionó Usuario desconocido en un hilo/ })).toBeInTheDocument();
  });
});

describe('Hilos: indicador de no leídos (como los canales)', () => {
  const thread = (id: string, name: string) =>
    ({
      ...channel(id, name),
      type: 'THREAD',
      parentChannelId: 'c1',
      archived: false,
      resolved: false,
    }) as unknown as ThreadChannel;
  /** Menciones por hilo; ausente = leído (o abierto: isChannelUnread da false). */
  const unreadOf = (state: Record<string, number>) =>
    unreadValue({
      isChannelUnread: (id) => id in state,
      channelMentionCount: (id) => state[id] ?? 0,
    });

  it('la tarjeta del hilo en el chat: contador con menciones, punto sin menciones, nada leído; en vivo', () => {
    const card = (state: Record<string, number>) =>
      providers(
        <MessageThreadCard archived={false} name="Plan" onOpen={vi.fn()} threadId="t1" />,
        unreadOf(state),
      );
    const { rerender } = render(card({ t1: 2 }));
    const button = screen.getByRole('button', { name: 'Abrir el hilo Plan, 2 menciones' });
    expect(within(button).getByRole('img', { name: '2 menciones' })).toHaveTextContent('2');

    rerender(card({ t1: 0 }));
    expect(
      within(screen.getByRole('button', { name: 'Abrir el hilo Plan, tiene mensajes sin leer' })).getByRole(
        'img',
        { name: 'tiene mensajes sin leer' },
      ),
    ).toBeInTheDocument();

    rerender(card({}));
    expect(within(screen.getByRole('button', { name: 'Abrir el hilo Plan' })).queryByRole('img')).toBeNull();
  });

  it('la lista de hilos del canal muestra el estado de cada uno', () => {
    render(
      providers(
        <ThreadsSheet
          error={null}
          loading={false}
          onClose={vi.fn()}
          onRetry={vi.fn()}
          onSelect={vi.fn()}
          threads={[thread('t1', 'Con mención'), thread('t2', 'Sin mención'), thread('t3', 'Leído')]}
          visible
        />,
        unreadOf({ t1: 1, t2: 0 }),
      ),
    );
    expect(
      within(screen.getByRole('button', { name: 'Con mención, 1 mención' })).getByRole('img', { name: '1 mención' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sin mención, tiene mensajes sin leer' })).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: 'Leído' })).queryByRole('img')).toBeNull();
  });
});
