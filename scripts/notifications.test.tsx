import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  AuthContext,
  NOTIFICATION_HISTORY_ALL_TYPES,
  OwnershipTransfersContext,
  UnreadContext,
  clearThreadCache,
} from '@discordia/core';
import type {
  AnyNotificationHistoryItem,
  AuthContextValue,
  Channel,
  Message,
  NotificationHistoryItem,
  NotificationHistoryResponse,
  OwnershipHistoryItem,
  OwnershipTransfersContextValue,
  PushPreferences,
  ServerSummary,
  UnreadContextValue,
} from '@discordia/core';

import { setAppState } from './nativeTestHost';
import { PushPreferencesCard } from '../src/components/PushPreferencesCard';
import { NavigationProvider, useNav } from '../src/navigation';
import type { Route } from '../src/navigation';
import { ChannelLinkScreen } from '../src/screens/ChannelLinkScreen';
import { DirectMessageScreen } from '../src/screens/DirectMessageScreen';
import { DirectMessagesScreen } from '../src/screens/DirectMessagesScreen';
import { HomeScreen } from '../src/screens/HomeScreen';
import { NotificationsScreen } from '../src/screens/NotificationsScreen';
import { ServerLinkScreen } from '../src/screens/ServerLinkScreen';
import { ServersProvider } from '../src/servers';

vi.mock('react-native', () => import('./nativeTestHost'));
// El chat directo usa la voz para el boton "Llamar"; aca no se monta el VoiceProvider.
vi.mock('../src/voice/useVoice', () => ({
  useVoice: () => ({ activeCall: null, status: 'idle', startCall: vi.fn() }),
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// Módulo nativo: PushPreferencesCard lee el permiso del sistema (en los tests se inyecta).
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: async () => ({ status: 'undetermined' }),
}));

const PEOPLE: Record<string, { id: string; name: string; avatar_url: null }> = {
  bruno: { id: 'bruno', name: 'Bruno', avatar_url: null },
  carla: { id: 'carla', name: 'Carla', avatar_url: null },
};

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listChannels: vi.fn(),
  getThread: vi.fn(),
  getConversation: vi.fn(),
  history: vi.fn(),
  ownershipHistory: vi.fn(),
  dmMessages: [] as Message[],
  conversations: [] as Array<{ conversationId: string; participantIds: string[]; createdAt: string }>,
}));

// Core real (UnreadContext, useNotificationHistory); solo red y hooks de DM falsos.
vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  // Estable: el hook rehace refresh si cambia la API, y el historial lo pide al montar.
  const historyApi = {
    history: (...args: Parameters<typeof actual.readStatesApi.history>) => mocks.history(...args),
  };
  const ownershipHistoryApi = {
    history: (...args: Parameters<typeof actual.readStatesApi.history>) =>
      mocks.ownershipHistory(...args),
  };
  // Lugares (canal o hilo) y la caché de getThread, con la API falsa: core también los
  // importa por dentro.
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
      getThread: mocks.getThread,
    },
    useChannelPlaces: (...[items, known]: Parameters<typeof actual.useChannelPlaces>) =>
      actual.useChannelPlaces(items, known, { api: placesApi }),
    getThreadCached: (...[serverId, threadId, options]: Parameters<typeof actual.getThreadCached>) =>
      actual.getThreadCached(serverId, threadId, { ...options, api: placesApi }),
    directMessagesApi: { ...actual.directMessagesApi, getConversation: mocks.getConversation },
    // El hook real, con la API de historial falsa (core la importa por dentro, no del índice).
    useNotificationHistory: (options: { limit?: number } = {}) =>
      actual.useNotificationHistory({ ...options, api: historyApi }),
    // El hook real de los avisos sin leer, con su propio historial falso (types=ownership).
    useUnreadOwnershipNotices: () =>
      actual.useUnreadOwnershipNotices({ api: ownershipHistoryApi }),
    useUserProfiles: (ids: readonly string[]) =>
      Object.fromEntries(ids.filter((id) => id in PEOPLE).map((id) => [id, PEOPLE[id]])),
    useServerOrderRealtime: () => undefined,
    useDirectConversation: () => ({
      messages: mocks.dmMessages,
      pending: [],
      isLoading: false,
      error: null,
      syncError: null,
      hasMore: false,
      isLoadingOlder: false,
      olderError: null,
      reactionDetails: {},
      send: vi.fn(),
      edit: vi.fn(),
      remove: vi.fn(),
      retry: vi.fn(),
      reload: vi.fn(),
      loadOlder: vi.fn(),
      loadReactions: vi.fn(),
      toggleReaction: vi.fn(),
    }),
    useDirectBlock: () => ({
      enabled: true,
      blocked: false,
      canSend: true,
      busy: false,
      error: null,
      reload: vi.fn(),
      toggle: vi.fn(),
      markSendUnavailable: vi.fn(),
    }),
  };
});

const directMessagesValue = {
  get conversations() {
    return mocks.conversations;
  },
  nextCursor: null,
  loading: false,
  loadingMore: false,
  error: null,
  load: vi.fn(async () => undefined),
  realtime: { isConnected: true, connectionError: null, syncVersion: 0 },
};
vi.mock('../src/directMessages', async () => {
  // Como el provider real: sigue al AppState del host para `isAppActive`.
  const { useAppActive } = await import('../src/appState');
  return {
    DirectMessagesProvider: ({ children }: { children: ReactNode }) => children,
    useDirectMessages: () => ({ ...directMessagesValue, isAppActive: useAppActive() }),
  };
});
vi.mock('../src/useDirectRecipient', () => ({
  useDirectRecipient: () => ({ peer: 'bruno', error: null, retry: vi.fn() }),
}));

const auth: AuthContextValue = {
  user: { id: 'me', name: 'Ana', email: 'ana@test.local', role: 'user', created_at: '2026-01-01T00:00:00.000Z' },
  accessToken: 'token',
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};

const servers: ServerSummary[] = [
  { id: 's1', name: 'Alpha', iconUrl: null, ownerId: 'other' },
  { id: 's2', name: 'Beta', iconUrl: null, ownerId: 'other', status: 'suspended' },
];
const channel = (id: string, name: string): Channel => ({
  id,
  serverId: 's1',
  name,
  type: 'TEXT',
  topic: null,
  categoryId: null,
  position: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
});
const channels = [channel('c1', 'general'), channel('c2', 'random')];

function unreadValue(overrides: Partial<UnreadContextValue> = {}): UnreadContextValue {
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

/** Pantallas reales según la ruta, salvo los destinos, que solo muestran a dónde se fue. */
function Router({ initial }: { initial: Route }) {
  const { route, go } = useNav();
  useEffect(() => go(initial), [go, initial]);
  switch (route.name) {
    case 'notifications':
      return <NotificationsScreen initialTab={route.tab} back={route.back} />;
    case 'channel-link': {
      // Si se llegó desde Notificaciones, a dónde vuelve Notificaciones después.
      const origin = route.back?.name === 'notifications' ? route.back.back?.name : undefined;
      return initial.name === 'channel-link' ? (
        <ChannelLinkScreen
          back={route.back}
          channelId={route.channelId}
          messageId={route.messageId}
          serverId={route.serverId}
        />
      ) : (
        <p>{`link ${route.serverId}/${route.channelId}${route.messageId ? ` mensaje ${route.messageId}` : ''} desde ${route.back?.name}${origin ? ` (origen ${origin})` : ''}`}</p>
      );
    }
    case 'channel':
      return <p>{`canal ${route.channel.name} en ${route.server.name}`}</p>;
    case 'thread':
      return (
        <p>{`hilo ${route.thread.name} de #${route.parent.name} en ${route.server.name}, mensaje ${route.messageId ?? '-'}`}</p>
      );
    case 'server':
      return <p>{`servidor ${route.server.name}`}</p>;
    case 'direct-message':
      return <p>{`dm ${route.conversationId}`}</p>;
    case 'transfers':
      return <p>{`transferencias ${route.serverId ?? '-'}`}</p>;
    case 'server-link':
      return initial.name === 'server-link' ? (
        <ServerLinkScreen back={route.back} serverId={route.serverId} />
      ) : (
        <p>{`servidor por id ${route.serverId} desde ${route.back?.name}`}</p>
      );
    case 'home':
      return <p>inicio</p>;
    default:
      return null;
  }
}

const providers = (children: ReactNode, unread: UnreadContextValue = unreadValue()) => (
  <AuthContext.Provider value={auth}>
    <NavigationProvider>
      <UnreadContext.Provider value={unread}>{children}</UnreadContext.Provider>
    </NavigationProvider>
  </AuthContext.Provider>
);

/** Un DM recibido, completo como lo devuelve messaging. */
const dmMessage = (messageId: string): Message =>
  ({
    conversationId: 'd1',
    messageId,
    authorId: 'bruno',
    content: `hola ${messageId}`,
    edited: false,
    deleted: false,
    reactionsCount: 0,
    createdAt: '2026-10-21T10:00:00.000Z',
  }) as unknown as Message;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue(servers);
  mocks.listChannels.mockResolvedValue(channels);
  mocks.getThread.mockRejectedValue(new ApiError('thread not found', 404, null));
  clearThreadCache();
  mocks.getConversation.mockImplementation(async (conversationId: string) => ({
    conversationId,
    participantIds: ['me', 'bruno'],
    createdAt: '2026-10-01T00:00:00.000Z',
  }));
  mocks.history.mockReset();
  mocks.dmMessages = [];
  mocks.conversations = [];
  setAppState('active');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HomeScreen: DMs y "marcar todo"', () => {
  it('31: badge con los DMs sin leer en "Mensajes directos"; en la campana, el punto (el número son solo menciones)', async () => {
    render(providers(<HomeScreen />, unreadValue({ totalDirectUnreadCount: 3, totalMentionCount: 2 })));

    const directs = await screen.findByRole('button', { name: 'Mensajes directos, 3 mensajes sin leer' });
    expect(within(directs).getByRole('img', { name: '3 mensajes sin leer' })).toHaveTextContent('3');

    // Como la web: el badge de la campana cuenta solo menciones; los DMs encienden el punto.
    const bell = screen.getByRole('button', { name: 'Notificaciones, 2 menciones' });
    expect(within(bell).getByRole('img', { name: '2 menciones' })).toHaveTextContent('2');
    expect(within(bell).getByRole('img', { name: 'tiene mensajes sin leer' })).toBeInTheDocument();
  });

  it('31: sin DMs sin leer no hay badge', async () => {
    render(providers(<HomeScreen />));
    const directs = await screen.findByRole('button', { name: 'Mensajes directos' });
    expect(within(directs).queryByRole('img')).toBeNull();
    expect(within(screen.getByRole('button', { name: 'Notificaciones' })).queryByRole('img')).toBeNull();
  });

  it('32 CA2: "marcar todo" aparece también con solo DMs sin leer', async () => {
    const markAllRead = vi.fn(async () => undefined);
    render(providers(<HomeScreen />, unreadValue({ totalDirectUnreadCount: 1, markAllRead })));

    fireEvent.click(await screen.findByRole('button', { name: 'Marcar todo como leído' }));
    await waitFor(() => expect(markAllRead).toHaveBeenCalledTimes(1));
  });
});

describe('DirectMessagesScreen (31)', () => {
  it('muestra el badge de DMs sin leer por conversación', async () => {
    mocks.conversations = [
      { conversationId: 'd1', participantIds: ['me', 'bruno'], createdAt: '2026-10-01T00:00:00.000Z' },
      { conversationId: 'd2', participantIds: ['me', 'carla'], createdAt: '2026-10-01T00:00:00.000Z' },
    ];
    render(providers(<DirectMessagesScreen />, unreadValue({ directUnreadCount: (id) => (id === 'd1' ? 2 : 0) })));

    const bruno = await screen.findByRole('button', { name: 'Conversación con Bruno, 2 mensajes sin leer' });
    expect(within(bruno).getByRole('img', { name: '2 mensajes sin leer' })).toHaveTextContent('2');

    const carla = screen.getByRole('button', { name: 'Conversación con Carla' });
    expect(within(carla).queryByRole('img')).toBeNull();
  });
});

describe('DirectMessageScreen (32 CA1)', () => {
  it('registra la conversación abierta y hace ack del último DM después del debounce', () => {
    vi.useFakeTimers();
    mocks.dmMessages = [dmMessage('m1'), dmMessage('m2')];
    const unread = unreadValue();
    const { unmount } = render(providers(<DirectMessageScreen conversationId="d1" />, unread));

    expect(unread.setActiveConversation).toHaveBeenCalledWith('d1');
    act(() => vi.advanceTimersByTime(499));
    expect(unread.markDirectRead).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(unread.markDirectRead).toHaveBeenCalledWith('d1', 'm2');

    unmount();
    expect(unread.setActiveConversation).toHaveBeenLastCalledWith(null);
  });

  it('no hace ack en segundo plano, y sí al volver', () => {
    vi.useFakeTimers();
    setAppState('background');
    mocks.dmMessages = [dmMessage('m1')];
    const unread = unreadValue();
    render(providers(<DirectMessageScreen conversationId="d1" />, unread));

    act(() => vi.advanceTimersByTime(2000));
    expect(unread.markDirectRead).not.toHaveBeenCalled();

    act(() => setAppState('active'));
    act(() => vi.advanceTimersByTime(500));
    expect(unread.markDirectRead).toHaveBeenCalledWith('d1', 'm1');
  });

  it('una conversación vacía no hace ack', () => {
    vi.useFakeTimers();
    const unread = unreadValue();
    render(providers(<DirectMessageScreen conversationId="d1" />, unread));
    act(() => vi.advanceTimersByTime(2000));

    // With no visible message, new activity must still count as unread.
    expect(unread.setActiveConversation).not.toHaveBeenCalledWith('d1');
    expect(unread.markDirectRead).not.toHaveBeenCalled();
  });

  it('una conversación nueva (sin id todavía) no se registra ni hace ack', () => {
    vi.useFakeTimers();
    mocks.dmMessages = [dmMessage('m1')];
    const unread = unreadValue();
    render(providers(<DirectMessageScreen recipientId="bruno" />, unread));
    act(() => vi.advanceTimersByTime(2000));

    expect(unread.setActiveConversation).not.toHaveBeenCalledWith(expect.any(String));
    expect(unread.markDirectRead).not.toHaveBeenCalled();
  });
});

describe('ChannelLinkScreen (navegación por ids)', () => {
  const open = (serverId: string, channelId: string) =>
    render(
      providers(
        <Router initial={{ name: 'channel-link', serverId, channelId, back: { name: 'home' } }} />,
      ),
    );

  it('resuelve el servidor y el canal y abre el canal', async () => {
    open('s1', 'c2');
    expect(await screen.findByText('canal random en Alpha')).toBeInTheDocument();
    expect(mocks.listChannels).toHaveBeenCalledWith('s1', expect.anything());
  });

  it('canal que ya no existe: error, "Ir a" su servidor y "Volver"', async () => {
    open('s1', 'borrado');
    expect(await screen.findByRole('alert')).toHaveTextContent('Este canal ya no existe o no tenés acceso.');

    fireEvent.click(screen.getByRole('button', { name: 'Ir a Alpha' }));
    expect(await screen.findByText('servidor Alpha')).toBeInTheDocument();
  });

  it('403 de los canales cuenta como sin acceso, no como fallo de red', async () => {
    mocks.listChannels.mockRejectedValue(new ApiError('forbidden', 403, null));
    open('s1', 'c1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Este canal ya no existe o no tenés acceso.');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('servidor que ya no está entre los tuyos, o suspendido: sin entrar, con "Volver"', async () => {
    open('s9', 'c1');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Ya no estás en este servidor o fue eliminado.');
    // El "Volver" del cuerpo, junto al mensaje (no la flecha del header, que se llama igual).
    fireEvent.click(within(alert.parentElement!).getByRole('button', { name: 'Volver' }));
    expect(await screen.findByText('inicio')).toBeInTheDocument();
    cleanup();

    open('s2', 'c1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Beta está suspendido por el staff de Discordia.');
    expect(mocks.listChannels).not.toHaveBeenCalled();
  });

  it('fallo de red: "Reintentar" vuelve a buscar', async () => {
    mocks.list.mockRejectedValueOnce(new TypeError('Network request failed'));
    open('s1', 'c1');
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('canal general en Alpha')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });
});

describe('NotificationsScreen: historial (82)', () => {
  const mention = (id: string, createdAt: string, read = false): NotificationHistoryItem => ({
    id: `mention:${id}`,
    type: 'mention',
    createdAt,
    read,
    serverId: 's1',
    channelId: 'c1',
    messageId: id,
    authorId: 'bruno',
  });
  const dm = (id: string, createdAt: string): NotificationHistoryItem => ({
    id: `dm:${id}`,
    type: 'dm',
    createdAt,
    read: true,
    conversationId: 'd1',
    messageId: id,
    senderId: 'carla',
  });
  const page = (items: NotificationHistoryItem[], nextCursor: string | null = null): NotificationHistoryResponse => ({
    items,
    nextCursor,
  });
  const openHistory = () => render(providers(<Router initial={{ name: 'notifications', tab: 'history' }} />));
  const rowNames = () =>
    screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? '')
      .filter((name) => / te (mencionó|mandó)/.test(name));

  it('CA1: lista menciones y DMs en el orden del backend (más nuevo primero), con "Cargar más"', async () => {
    mocks.history
      .mockResolvedValueOnce(page([mention('m3', '2026-10-21T10:00:00.000Z'), dm('m2', '2026-10-20T10:00:00.000Z')], 'next'))
      .mockResolvedValueOnce(page([mention('m1', '2026-10-19T10:00:00.000Z', true)]));
    openHistory();

    await screen.findByRole('button', { name: /Bruno te mencionó en #general, Alpha, .*sin leer/ });
    expect(rowNames()).toHaveLength(2);
    expect(rowNames()[1]).toMatch(/^Carla te mandó un mensaje directo/);
    expect(mocks.history).toHaveBeenLastCalledWith(
      { limit: undefined, types: NOTIFICATION_HISTORY_ALL_TYPES },
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    expect(mocks.history).toHaveBeenLastCalledWith(
      { limit: undefined, cursor: 'next', types: NOTIFICATION_HISTORY_ALL_TYPES },
      expect.anything(),
    );
    // El leído no dice "sin leer"; ya no hay más páginas.
    expect(rowNames()[2]).not.toMatch(/sin leer/);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
  });

  it('CA1: tocar una mención abre su canal por ids; tocar un DM, la conversación', async () => {
    mocks.history.mockResolvedValue(page([mention('m3', '2026-10-21T10:00:00.000Z'), dm('m2', '2026-10-20T10:00:00.000Z')]));
    openHistory();

    fireEvent.click(await screen.findByRole('button', { name: /Bruno te mencionó/ }));
    expect(await screen.findByText('link s1/c1 mensaje m3 desde notifications')).toBeInTheDocument();
    cleanup();

    openHistory();
    fireEvent.click(await screen.findByRole('button', { name: /Carla te mandó/ }));
    expect(await screen.findByText('dm d1')).toBeInTheDocument();
  });

  it('CA2: estado vacío explícito', async () => {
    mocks.history.mockResolvedValue(page([]));
    openHistory();
    expect(await screen.findByText('No tenés notificaciones de los últimos 30 días.')).toBeInTheDocument();
  });

  it('error con "Reintentar"', async () => {
    mocks.history.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(page([]));
    openHistory();
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('No tenés notificaciones de los últimos 30 días.')).toBeInTheDocument();
  });

  it('las pestañas cambian entre "No leídos" e "Historial"', async () => {
    mocks.history.mockResolvedValue(page([]));
    render(providers(<Router initial={{ name: 'notifications' }} />));

    expect(await screen.findByRole('tab', { name: 'No leídos' })).toHaveAttribute('aria-selected', 'true');
    expect(mocks.history).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }));
    expect(screen.getByRole('tab', { name: 'Historial' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(mocks.history).toHaveBeenCalledTimes(1));
  });
});

describe('NotificationsScreen: transferencias de propiedad en el historial', () => {
  const ownership = (
    id: string,
    kind: OwnershipHistoryItem['kind'],
    status: OwnershipHistoryItem['status'],
    serverId = 's1',
  ): OwnershipHistoryItem => ({
    id: `ownership:${id}`,
    type: 'ownership',
    kind,
    createdAt: '2026-12-05T10:00:00.000Z',
    read: false,
    serverId,
    transferId: id,
    actorId: 'bruno',
    status,
    resolvedAt: status === 'PENDING' ? null : '2026-12-05T11:00:00.000Z',
  });
  const ownershipValue = (): OwnershipTransfersContextValue => ({
    transfers: [],
    loading: false,
    loadError: false,
    pendingCount: 0,
    unreadCount: 1,
    reload: vi.fn(),
    markRead: vi.fn(async () => undefined),
    onUpdated: () => () => undefined,
  });
  const openHistory = (items: AnyNotificationHistoryItem[]) => {
    mocks.history.mockResolvedValue({ items, nextCursor: null });
    const value = ownershipValue();
    render(
      providers(
        <OwnershipTransfersContext.Provider value={value}>
          <Router initial={{ name: 'notifications', tab: 'history' }} />
        </OwnershipTransfersContext.Provider>,
      ),
    );
    return value;
  };

  it('muestra solicitudes y resultados con los textos y estados de la web', async () => {
    openHistory([
      ownership('t1', 'request', 'PENDING'),
      ownership('t2', 'request', 'CANCELLED'),
      ownership('t3', 'accepted', 'ACCEPTED'),
      ownership('t4', 'rejected', 'REJECTED', 'desconocido'),
      ownership('t5', 'request', 'PENDING', 'desconocido'),
    ]);

    expect(
      await screen.findByRole('button', {
        name: /^Bruno te pidió que aceptes la propiedad de Alpha, Pendiente, .*sin leer/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Bruno te pidió que aceptes la propiedad de Alpha, Cancelada,/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Bruno aceptó la transferencia de Alpha, / })).toBeInTheDocument();
    // Sin el servidor en tu lista: textos genéricos, como la web.
    expect(screen.getByRole('button', { name: /^Bruno rechazó la transferencia de tu servidor, / })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Bruno te pidió que aceptes la propiedad de un servidor, Pendiente,/ }),
    ).toBeInTheDocument();
    // El historial no ofrece aceptar: solo navega.
    expect(screen.queryByRole('button', { name: 'Aceptar' })).toBeNull();
  });

  it('una solicitud pendiente abre las transferencias de su servidor y marca leído', async () => {
    const value = openHistory([ownership('t1', 'request', 'PENDING')]);

    fireEvent.click(await screen.findByRole('button', { name: /te pidió que aceptes/ }));

    expect(await screen.findByText('transferencias s1')).toBeInTheDocument();
    expect(value.markRead).toHaveBeenCalledTimes(1);
  });

  it('una solicitud resuelta o un resultado abren el servidor (sin aceptar nada)', async () => {
    let value = openHistory([ownership('t2', 'request', 'CANCELLED')]);
    fireEvent.click(await screen.findByRole('button', { name: /Cancelada/ }));
    expect(await screen.findByText('servidor por id s1 desde notifications')).toBeInTheDocument();
    expect(value.markRead).toHaveBeenCalledTimes(1);
    cleanup();

    value = openHistory([ownership('t3', 'accepted', 'ACCEPTED')]);
    fireEvent.click(await screen.findByRole('button', { name: /aceptó la transferencia/ }));
    expect(await screen.findByText('servidor por id s1 desde notifications')).toBeInTheDocument();
    expect(value.markRead).toHaveBeenCalledTimes(1);
  });
});

describe('ServerLinkScreen (servidor por id: push de una transferencia resuelta)', () => {
  const open = (serverId: string) =>
    render(
      providers(
        <ServersProvider>
          <Router initial={{ name: 'server-link', serverId }} />
        </ServersProvider>,
      ),
    );

  it('recarga tus servidores y abre el servidor', async () => {
    open('s1');
    expect(await screen.findByText('servidor Alpha')).toBeInTheDocument();
  });

  it('suspendido o que ya no está entre los tuyos: sin entrar, con "Volver"', async () => {
    open('s2');
    expect(await screen.findByRole('alert')).toHaveTextContent('Beta está suspendido');
    cleanup();

    open('nope');
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya no estás en este servidor');
    // El "‹" de la cabecera y el "Volver" del mensaje: los dos vuelven.
    fireEvent.click(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!);
    expect(await screen.findByText('inicio')).toBeInTheDocument();
  });

  it('fallo de red: "Reintentar" vuelve a buscar', async () => {
    mocks.list.mockRejectedValueOnce(new TypeError('Network request failed'));
    open('s1');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar tus servidores.');

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('servidor Alpha')).toBeInTheDocument();
  });
});

describe('NotificationsScreen: volver', () => {
  it('"Volver" regresa a la pantalla que abrió la campana', async () => {
    mocks.history.mockResolvedValue({ items: [], nextCursor: null });
    render(
      providers(<Router initial={{ name: 'notifications', back: { name: 'server', server: servers[0]! } }} />),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Volver' }));
    expect(await screen.findByText('servidor Alpha')).toBeInTheDocument();
  });

  it('sin pantalla de origen vuelve al inicio', async () => {
    render(providers(<Router initial={{ name: 'notifications' }} />));
    fireEvent.click(await screen.findByRole('button', { name: 'Volver' }));
    expect(await screen.findByText('inicio')).toBeInTheDocument();
  });

  it('al abrir un canal desde el historial se conserva el origen para volver después', async () => {
    mocks.history.mockResolvedValue({
      items: [
        {
          id: 'mention:m1',
          type: 'mention',
          createdAt: '2026-10-21T10:00:00.000Z',
          read: false,
          serverId: 's1',
          channelId: 'c1',
          messageId: 'm1',
          authorId: 'bruno',
        },
      ],
      nextCursor: null,
    });
    render(
      providers(
        <Router
          initial={{ name: 'notifications', tab: 'history', back: { name: 'server', server: servers[0]! } }}
        />,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Bruno te mencionó/ }));
    expect(await screen.findByText('link s1/c1 mensaje m1 desde notifications (origen server)')).toBeInTheDocument();
  });
});

describe('NotificationsScreen: no leídos', () => {
  it('estado vacío y "marcar todo" deshabilitado', async () => {
    render(providers(<Router initial={{ name: 'notifications' }} />));
    expect(await screen.findByText('No tenés mensajes sin leer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar todo como leído' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('lista canales y DMs sin leer, navega y marca todo', async () => {
    const markAllRead = vi.fn(async () => undefined);
    const unread = unreadValue({
      unreadByServer: [
        {
          serverId: 's1',
          channels: [{ channelId: 'c1', lastMessageId: 'm9', lastMessageAt: '2026-10-21T10:00:00.000Z', mentionCount: 2 }],
        },
      ],
      unreadDirects: [{ conversationId: 'd1', lastMessageAt: '2026-10-21T09:00:00.000Z', unreadCount: 3 }],
      markAllRead,
    });
    render(providers(<Router initial={{ name: 'notifications' }} />, unread));

    const general = await screen.findByRole('button', { name: '# general, 2 menciones' });
    expect(within(general).getByRole('img', { name: '2 menciones' })).toBeInTheDocument();
    const bruno = await screen.findByRole('button', { name: 'Bruno, 3 mensajes sin leer' });
    expect(await screen.findByText('Alpha')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar todo como leído' }));
    await waitFor(() => expect(markAllRead).toHaveBeenCalledTimes(1));

    fireEvent.click(bruno);
    expect(await screen.findByText('dm d1')).toBeInTheDocument();
  });
});

describe('NotificationsScreen: avisos de transferencia en "No leídos"', () => {
  const notice = (
    id: string,
    overrides: Partial<OwnershipHistoryItem> = {},
  ): OwnershipHistoryItem => ({
    id: `ownership:${id}`,
    type: 'ownership',
    kind: 'request',
    createdAt: '2026-12-05T10:00:00.000Z',
    read: false,
    serverId: 's1',
    transferId: id,
    actorId: 'bruno',
    status: 'PENDING',
    resolvedAt: null,
    ...overrides,
  });

  let setOwnershipUnread: (count: number) => void = () => undefined;
  let markRead: ReturnType<typeof vi.fn>;
  /** Provider falso con el contador manejable (el real lo mueven el socket y el ack). */
  function OwnershipHost({ initial, children }: { initial: number; children: ReactNode }) {
    const [unreadCount, setUnreadCount] = useState(initial);
    setOwnershipUnread = setUnreadCount;
    const value: OwnershipTransfersContextValue = {
      transfers: [],
      loading: false,
      loadError: false,
      pendingCount: 0,
      unreadCount,
      reload: vi.fn(),
      markRead: markRead as unknown as () => Promise<void>,
      onUpdated: () => () => undefined,
    };
    return (
      <OwnershipTransfersContext.Provider value={value}>{children}</OwnershipTransfersContext.Provider>
    );
  }
  const openUnread = (unreadCount: number, items: OwnershipHistoryItem[]) => {
    mocks.ownershipHistory.mockResolvedValue({ items, nextCursor: null });
    // Como el provider real: el ack apaga el contador.
    markRead = vi.fn(async () => {
      act(() => setOwnershipUnread(0));
    });
    render(
      providers(
        <OwnershipHost initial={unreadCount}>
          <Router initial={{ name: 'notifications' }} />
        </OwnershipHost>,
      ),
    );
  };

  beforeEach(() => {
    mocks.ownershipHistory.mockReset();
  });

  it('lista solicitudes y resultados sin leer con los textos y estados del historial', async () => {
    openUnread(2, [
      notice('t1'),
      notice('t2', { kind: 'accepted', status: 'ACCEPTED' }),
      // Leído: no va en "No leídos".
      notice('t3', { read: true, kind: 'rejected', status: 'REJECTED' }),
    ]);

    expect(await screen.findByText('Transferencias de propiedad')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', {
        name: /^Bruno te pidió que aceptes la propiedad de Alpha, Pendiente, .*sin leer$/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Bruno aceptó la transferencia de Alpha, / })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /rechazó/ })).toBeNull();
    expect(screen.queryByText('No tenés mensajes sin leer.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Marcar todo como leído' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(mocks.ownershipHistory).toHaveBeenCalledWith(
      expect.objectContaining({ types: ['ownership'] }),
      expect.anything(),
    );
  });

  it('una solicitud abre las transferencias de su servidor y marca leído', async () => {
    openUnread(1, [notice('t1')]);

    fireEvent.click(await screen.findByRole('button', { name: /te pidió que aceptes/ }));

    expect(await screen.findByText('transferencias s1')).toBeInTheDocument();
    expect(markRead).toHaveBeenCalledTimes(1);
  });

  it('un resultado abre el servidor (volviendo a Notificaciones) y marca leído', async () => {
    openUnread(1, [notice('t2', { kind: 'rejected', status: 'REJECTED' })]);

    fireEvent.click(await screen.findByRole('button', { name: /rechazó la transferencia/ }));

    expect(await screen.findByText('servidor por id s1 desde notifications')).toBeInTheDocument();
    expect(markRead).toHaveBeenCalledTimes(1);
  });

  it('un aviso que pasa a leído (ack, transferencias, "marcar todo") sale sin recargar', async () => {
    openUnread(1, [notice('t1')]);
    await screen.findByRole('button', { name: /te pidió que aceptes/ });
    const calls = mocks.ownershipHistory.mock.calls.length;

    act(() => setOwnershipUnread(0));

    expect(screen.queryByRole('button', { name: /te pidió que aceptes/ })).toBeNull();
    expect(screen.getByText('No tenés mensajes sin leer.')).toBeInTheDocument();
    expect(mocks.ownershipHistory).toHaveBeenCalledTimes(calls);
  });

  it('sin estado vacío mientras cargan los avisos', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    mocks.ownershipHistory.mockReturnValue(new Promise((done) => (resolve = done)));
    markRead = vi.fn();
    render(
      providers(
        <OwnershipHost initial={1}>
          <Router initial={{ name: 'notifications' }} />
        </OwnershipHost>,
      ),
    );
    await screen.findByRole('button', { name: 'Marcar todo como leído' });
    expect(screen.queryByText('No tenés mensajes sin leer.')).toBeNull();

    await act(async () => resolve({ items: [notice('t1')], nextCursor: null }));
    expect(await screen.findByRole('button', { name: /te pidió que aceptes/ })).toBeInTheDocument();
  });

  it('con solo avisos ya leídos, el estado vacío de siempre', async () => {
    openUnread(0, [notice('t1', { read: true })]);

    expect(await screen.findByText('No tenés mensajes sin leer.')).toBeInTheDocument();
    expect(screen.queryByText('Transferencias de propiedad')).toBeNull();
    expect(screen.getByRole('button', { name: 'Marcar todo como leído' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(mocks.ownershipHistory).not.toHaveBeenCalled();
  });
});

describe('PushPreferencesCard (81 CA2)', () => {
  const fakeApi = (enabled: boolean) => ({
    getPreferences: vi.fn(async (): Promise<PushPreferences> => ({ enabled })),
    setPreferences: vi.fn(async (preferences: PushPreferences) => preferences),
  });
  const label = 'Notificaciones push de menciones y mensajes directos';

  it('con el permiso del sistema denegado avisa y abre los ajustes; con el permiso, no', async () => {
    const openSettings = vi.fn();
    render(
      <PushPreferencesCard
        api={fakeApi(true)}
        getPermission={async () => 'denied'}
        openSettings={openSettings}
      />,
    );
    expect(
      await screen.findByText('Las notificaciones están bloqueadas para Discordia en este teléfono.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir ajustes' }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    // El switch sigue manejando solo la preferencia de la cuenta.
    expect(screen.getByRole('switch', { name: label })).toBeChecked();
    cleanup();

    render(<PushPreferencesCard api={fakeApi(true)} getPermission={async () => 'granted'} />);
    await screen.findByRole('switch', { name: label });
    expect(screen.queryByRole('button', { name: 'Abrir ajustes' })).toBeNull();
  });

  it('carga la preferencia y la guarda al cambiar el switch', async () => {
    const api = fakeApi(false);
    render(<PushPreferencesCard api={api} />);
    expect(screen.getByText('Cargando preferencias...')).toBeInTheDocument();

    const toggle = await screen.findByRole('switch', { name: label });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);

    await waitFor(() => expect(api.setPreferences).toHaveBeenCalledWith({ enabled: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: label })).toBeChecked());
  });

  it('si no se guarda, vuelve al valor anterior y avisa', async () => {
    const api = fakeApi(true);
    api.setPreferences.mockRejectedValueOnce(new TypeError('Network request failed'));
    render(<PushPreferencesCard api={api} />);

    fireEvent.click(await screen.findByRole('switch', { name: label }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: label })).toBeChecked();
  });

  it('error al cargar con "Reintentar"', async () => {
    const api = fakeApi(true);
    api.getPreferences.mockRejectedValueOnce(new TypeError('Network request failed'));
    render(<PushPreferencesCard api={api} />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('switch', { name: label })).toBeChecked();
  });
});

describe('menciones en hilos', () => {
  const thread = {
    ...channel('t1', 'Plan de release'),
    type: 'THREAD' as const,
    parentChannelId: 'c1',
  };
  const threadMention: NotificationHistoryItem = {
    id: 'mention:mt',
    type: 'mention',
    createdAt: '2026-10-21T10:00:00.000Z',
    read: false,
    serverId: 's1',
    channelId: 't1',
    messageId: 'mt',
    authorId: 'bruno',
  };

  it('el historial dice "Hilo · #padre" y al tocarla pasa el mensaje', async () => {
    mocks.getThread.mockResolvedValue(thread);
    mocks.history.mockResolvedValue({ items: [threadMention], nextCursor: null });
    render(providers(<Router initial={{ name: 'notifications', tab: 'history' }} />));

    fireEvent.click(
      await screen.findByRole('button', { name: /Bruno te mencionó en Plan de release · #general/ }),
    );
    expect(await screen.findByText('link s1/t1 mensaje mt desde notifications')).toBeInTheDocument();
    expect(mocks.getThread).toHaveBeenCalledTimes(1);
  });

  it('un hilo que no se puede resolver dice "un hilo"', async () => {
    mocks.history.mockResolvedValue({ items: [threadMention], nextCursor: null });
    render(providers(<Router initial={{ name: 'notifications', tab: 'history' }} />));
    expect(await screen.findByRole('button', { name: /Bruno te mencionó en un hilo/ })).toBeInTheDocument();
  });

  it('no leídos: un hilo se lista como "Hilo · #padre"', async () => {
    mocks.getThread.mockResolvedValue(thread);
    const unread = unreadValue({
      unreadByServer: [
        {
          serverId: 's1',
          channels: [{ channelId: 't1', lastMessageId: 'm9', lastMessageAt: '2026-10-21T10:00:00.000Z', mentionCount: 1 }],
        },
      ],
    });
    render(providers(<Router initial={{ name: 'notifications' }} />, unread));
    expect(
      await screen.findByRole('button', { name: 'Plan de release · #general, 1 mención' }),
    ).toBeInTheDocument();
  });

  it('ChannelLinkScreen abre el hilo desde su canal padre, con scroll al mensaje', async () => {
    mocks.getThread.mockResolvedValue(thread);
    render(
      providers(
        <Router
          initial={{ name: 'channel-link', serverId: 's1', channelId: 't1', messageId: 'mt', back: { name: 'home' } }}
        />,
      ),
    );
    expect(
      await screen.findByText('hilo Plan de release de #general en Alpha, mensaje mt'),
    ).toBeInTheDocument();
  });

  it('ChannelLinkScreen: un hilo cuyo padre no ves, o que ya no existe, es el error de siempre', async () => {
    mocks.getThread.mockResolvedValue({ ...thread, parentChannelId: 'oculto' });
    render(
      providers(
        <Router initial={{ name: 'channel-link', serverId: 's1', channelId: 't1', back: { name: 'home' } }} />,
      ),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Este canal ya no existe o no tenés acceso.');
  });
});
