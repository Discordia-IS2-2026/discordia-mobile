import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext, OwnershipTransfersContext, UnreadContext } from '@discordia/core';
import type {
  AuthContextValue,
  OwnershipTransferUpdatedEvent,
  OwnershipTransfersContextValue,
  ServerSummary,
  UnreadContextValue,
  UserOwnershipTransfer,
} from '@discordia/core';

import { Alert } from './nativeTestHost';
import { NotificationBell } from '../src/components/NotificationBell';
import { NavigationProvider } from '../src/navigation';
import { OwnershipTransfersScreen } from '../src/screens/OwnershipTransfersScreen';
import { ServersProvider } from '../src/servers';

// Avisos de transferencia de propiedad: el punto de la campana y la pantalla de
// transferencias (marca leído, se refresca sola y recarga el contador).

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listMine: vi.fn(),
  accept: vi.fn(),
  reject: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  return {
    ...actual,
    serversApi: { ...actual.serversApi, list: mocks.list },
    ownershipTransfersApi: {
      listMine: mocks.listMine,
      accept: mocks.accept,
      reject: mocks.reject,
      cancel: mocks.cancel,
    },
    useUserProfiles: () => ({ owner: { id: 'owner', name: 'Olga', avatar_url: null } }),
    useServerUpdates: () => undefined,
  };
});

const auth: AuthContextValue = {
  user: { id: 'me', name: 'Ana', email: 'ana@test.local', role: 'user', created_at: '2026-01-01T00:00:00.000Z' },
  accessToken: 'token',
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};

const alpha: ServerSummary = { id: 's1', name: 'Alpha', iconUrl: null, ownerId: 'owner' };

const transfer = (overrides: Partial<UserOwnershipTransfer> = {}): UserOwnershipTransfer => ({
  id: 't1',
  serverId: 's1',
  serverName: 'Alpha',
  serverIconUrl: null,
  fromOwnerId: 'owner',
  toUserId: 'me',
  status: 'PENDING',
  createdAt: '2026-12-05T10:00:00.000Z',
  resolvedAt: null,
  ...overrides,
});

function unreadValue(): UnreadContextValue {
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
  };
}

function ownershipValue(overrides: Partial<OwnershipTransfersContextValue> = {}) {
  const listeners = new Set<(event: OwnershipTransferUpdatedEvent) => void>();
  const value: OwnershipTransfersContextValue = {
    transfers: [],
    loading: false,
    loadError: false,
    pendingCount: 0,
    unreadCount: 0,
    reload: vi.fn(),
    markRead: vi.fn(async () => undefined),
    onUpdated: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ...overrides,
  };
  const emit = (event: OwnershipTransferUpdatedEvent) =>
    act(() => listeners.forEach((listener) => listener(event)));
  return { value, listeners, emit };
}

const renderWith = (value: OwnershipTransfersContextValue, children: ReactNode) =>
  render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <UnreadContext.Provider value={unreadValue()}>
          <ServersProvider>
            <OwnershipTransfersContext.Provider value={value}>{children}</OwnershipTransfersContext.Provider>
          </ServersProvider>
        </UnreadContext.Provider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );

/** Toca el botón de la última alerta (Alert.alert(title, message, buttons)). */
const pressAlertButton = (alert: ReturnType<typeof vi.spyOn>, text: string) => {
  const buttons = alert.mock.calls.at(-1)?.[2] as Array<{ text: string; onPress?: () => void }>;
  act(() => buttons.find((button) => button.text === text)?.onPress?.());
};

beforeEach(() => {
  mocks.list.mockResolvedValue([alpha]);
  mocks.listMine.mockResolvedValue({ data: [transfer()] });
  mocks.accept.mockResolvedValue({ ...transfer(), status: 'ACCEPTED' });
  mocks.reject.mockResolvedValue({ ...transfer(), status: 'REJECTED' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('NotificationBell: avisos de transferencia', () => {
  it('solo prenden el punto: el número sigue siendo de menciones', () => {
    renderWith(ownershipValue({ unreadCount: 2 }).value, <NotificationBell back={{ name: 'home' }} />);

    const bell = screen.getByRole('button', { name: 'Notificaciones, tiene mensajes sin leer' });
    expect(within(bell).getByRole('img', { name: 'tiene mensajes sin leer' })).toBeInTheDocument();
    expect(bell).not.toHaveTextContent(/\d/);
  });

  it('sin avisos ni nada sin leer, la campana queda apagada', () => {
    renderWith(ownershipValue().value, <NotificationBell back={{ name: 'home' }} />);
    const bell = screen.getByRole('button', { name: 'Notificaciones' });
    expect(within(bell).queryByRole('img')).toBeNull();
  });
});

describe('OwnershipTransfersScreen: avisos', () => {
  it('desde un push (solo el id) filtra a ese servidor, toma su nombre y marca leído al abrir', async () => {
    mocks.listMine.mockResolvedValue({
      data: [transfer(), transfer({ id: 't2', serverId: 's9', serverName: 'Otro' })],
    });
    const { value } = ownershipValue();
    renderWith(value, <OwnershipTransfersScreen serverId="s1" />);

    expect(await screen.findByText('Transferencias · Alpha')).toBeInTheDocument();
    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Otro')).toBeNull();
    expect(value.markRead).toHaveBeenCalledTimes(1);
  });

  it('se refresca sola con ownership_transfer.updated (p. ej. cancelada al expulsar) y se da de baja', async () => {
    const { value, emit, listeners } = ownershipValue();
    const view = renderWith(value, <OwnershipTransfersScreen server={alpha} serverId="s1" />);
    expect(await screen.findByRole('button', { name: 'Aceptar' })).toBeInTheDocument();

    mocks.listMine.mockResolvedValue({ data: [] });
    emit({ transferId: 't1', serverId: 's1', status: 'CANCELLED', reason: 'RECIPIENT_KICKED', unreadCount: 0 });

    expect(await screen.findByText('No tenes transferencias pendientes por ahora.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aceptar' })).toBeNull();
    view.unmount();
    expect(listeners.size).toBe(0);
  });

  it('después de aceptar recarga el contador de pendientes', async () => {
    const alert = vi.spyOn(Alert, 'alert');
    const { value } = ownershipValue();
    renderWith(value, <OwnershipTransfersScreen server={alpha} serverId="s1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar' }));
    pressAlertButton(alert, 'Aceptar');

    await waitFor(() => expect(mocks.accept).toHaveBeenCalledWith('s1', 't1'));
    await waitFor(() => expect(value.reload).toHaveBeenCalledTimes(1));
  });
});
