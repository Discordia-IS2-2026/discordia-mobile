import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Core from '@discordia/core';
import {
  ApiError,
  AuthProvider,
  clearServerMembersCache,
  clearServerPermissionsCache,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  myTimeoutBlockedAttemptNotice,
  myTimeoutComposerNotice,
  myTimeoutNotice,
  notifyChannelAccessChanged,
  serversApi,
  storeSession,
  usersApi,
} from '@discordia/core';
import { NavigationProvider } from '../src/navigation';
import { ChannelScreen } from '../src/screens/ChannelScreen';
import { colors } from '../src/theme';

const state = vi.hoisted(() => ({
  timeout: { timedOutUntil: null as string | null, isTimedOut: false },
  report: vi.fn(),
  options: {} as { onMemberTimedOut?: (until: string) => void },
  messages: [] as Core.Message[],
  reactionDetails: {} as Record<string, Record<string, string[]>>,
  toggleReaction: vi.fn(async () => undefined),
}));

vi.mock('@discordia/core', async (importOriginal) => ({
  ...(await importOriginal<typeof Core>()),
  useMyMemberTimeout: () => ({ ...state.timeout, isLoading: false, error: null, reload: vi.fn() }),
  reportMemberTimedOut: state.report,
  useChannelRealtime: (_channelId: string, options: typeof state.options) => {
    state.options = options;
    return {
      messages: state.messages,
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
      send: vi.fn(async () => undefined),
      retry: vi.fn(),
      reload: vi.fn(),
      loadOlder: vi.fn(),
      reactionDetails: state.reactionDetails,
      toggleReaction: state.toggleReaction,
      loadReactions: vi.fn(async () => undefined),
    };
  },
}));

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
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
    // ChannelScreen lo usa a través de sus hojas (hilos, fijados).
    ActivityIndicator: () => null,
    Pressable: ({
      children,
      onPress,
      onLongPress,
      disabled,
      accessibilityLabel,
      accessibilityHint,
      accessibilityState,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      onLongPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityHint?: string;
      accessibilityState?: { disabled?: boolean };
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
          'aria-description': accessibilityHint,
          'aria-disabled': accessibilityState?.disabled || undefined,
        },
        children,
      ),
    TextInput: ({
      value,
      placeholder,
      placeholderTextColor,
      accessibilityLabel,
      accessibilityHint,
      editable,
      onChangeText,
      onSelectionChange,
    }: {
      value: string;
      placeholder: string;
      placeholderTextColor?: string;
      accessibilityLabel?: string;
      accessibilityHint?: string;
      editable?: boolean;
      onChangeText: (value: string) => void;
      onSelectionChange?: (event: {
        nativeEvent: { selection: { start: number } };
      }) => void;
    }) =>
      h('textarea', {
        value,
        placeholder,
        disabled: editable === false,
        'aria-label': accessibilityLabel,
        'aria-description': accessibilityHint,
        'data-placeholder-color': placeholderTextColor,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
          onChangeText(event.target.value);
          onSelectionChange?.({
            nativeEvent: { selection: { start: event.target.value.length } },
          });
        },
      }),
    FlatList: ({
      data,
      renderItem,
      ListEmptyComponent,
    }: {
      data: unknown[];
      renderItem: (row: { item: unknown; index: number }) => React.ReactNode;
      ListEmptyComponent: React.ReactNode;
    }) =>
      h(
        'div',
        null,
        data.length
          ? data.map((item, index) =>
              h('div', { key: index }, renderItem({ item, index })),
            )
          : ListEmptyComponent,
      ),
    Modal: ({
      children,
      visible,
    }: {
      children?: React.ReactNode;
      visible?: boolean;
    }) => (visible ? h('div', { role: 'dialog' }, children) : null),
    useWindowDimensions: () => ({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    }),
    Platform: { OS: 'android' },
    Keyboard: { dismiss: vi.fn() },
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
const server = { id: 'server', name: 'Servidor', ownerId: OTHER, iconUrl: null };
const channel = (permissions: string[]) => ({
  id: 'channel',
  serverId: server.id,
  name: 'general',
  type: 'TEXT' as const,
  categoryId: null,
  position: 0,
  topic: null,
  createdAt: '2026-10-20T00:00:00Z',
  effectivePermissions: permissions,
});
const UNTIL = new Date(Date.now() + 10 * 60_000).toISOString();
const message = (messageId: string, authorId: string, content: string): Core.Message => ({
  messageId,
  channelId: 'channel',
  authorId,
  content,
  mentions: [],
  edited: false,
  deleted: false,
  createdAt: '2026-10-20T00:00:00Z',
  reactionsCount: 1,
});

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
  state.timeout = { timedOutUntil: null, isTimedOut: false };
  state.report.mockReset();
  state.toggleReaction.mockReset();
  state.messages = [message('m1', OTHER, 'hola a todos')];
  // 👍 lo puse yo (lo puedo quitar); 🎉 es de otro (no lo puedo sumar estando aislado).
  state.reactionDetails = { m1: { '👍': [ME], '🎉': [OTHER] } };
  storeSession({
    user: { id: ME, name: 'Ana', email: 'ana@example.test', role: 'user', created_at: '' },
    access_token: 'test-token',
    refresh_token: 'test-refresh',
    expires_in: 3600,
  });
  vi.spyOn(serversApi, 'listMembers').mockResolvedValue({ data: [], nextCursor: null });
  vi.spyOn(serversApi, 'listChannels').mockResolvedValue([channel(['VIEW_CHANNEL'])]);
  vi.spyOn(usersApi, 'getByIds').mockResolvedValue([{ id: OTHER, name: 'Bruno', avatar_url: null }]);
  vi.spyOn(serversApi, 'listRoles').mockResolvedValue({ data: [] });
  vi.spyOn(serversApi, 'getDefaultPermissions').mockResolvedValue({
    serverId: server.id,
    permissions: [],
    canManage: false,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const view = (permissions: string[]) => (
  <AuthProvider>
    <NavigationProvider>
      <ChannelScreen channel={channel(permissions)} server={server} />
    </NavigationProvider>
  </AuthProvider>
);
const input = () => screen.getByLabelText('Mensaje para #general');

describe('usuario aislado en un canal de texto (mobile)', () => {
  it('deshabilita el input con el texto y la hora en el amarillo de aviso (distinto del de solo lectura)', async () => {
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    render(view(['VIEW_CHANNEL']));
    await screen.findAllByText('hola a todos');
    const notice = myTimeoutComposerNotice(UNTIL);
    expect(input()).toBeDisabled();
    expect(input()).toHaveAttribute('placeholder', notice);
    // El mismo token que el cartel de la barra de voz (VoiceBar usa colors.warning).
    expect(input()).toHaveAttribute('data-placeholder-color', colors.warning);
    expect(input()).toHaveAttribute('aria-description', notice);
    expect(screen.getByText('⊘')).toBeInTheDocument();
  });

  it('al tocar la barra, Enviar, Regalo o Emoji avisa por qué, una sola vez aunque toque seguido', async () => {
    const alert = vi.fn();
    const rn = await import('react-native');
    (rn as unknown as { Alert: { alert: typeof alert } }).Alert = { alert };
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    render(view(['VIEW_CHANNEL']));
    await screen.findAllByText('hola a todos');

    fireEvent.click(input());
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('Estás aislado', myTimeoutBlockedAttemptNotice(UNTIL));
    // Toques seguidos: no se apilan avisos (throttle corto).
    fireEvent.click(input());
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    for (const name of ['Regalos', 'Emojis']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAttribute('aria-description', myTimeoutComposerNotice(UNTIL));
      fireEvent.click(button);
    }
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('un canal de solo lectura (sin aislamiento) mantiene su cartel de siempre', async () => {
    render(view(['VIEW_CHANNEL']));
    await screen.findAllByText('hola a todos');
    expect(input()).toHaveAttribute('placeholder', 'No podés enviar mensajes en #general');
    expect(input()).toHaveAttribute('data-placeholder-color', colors.textTertiary);
    expect(screen.queryByText(/Estás aislado/)).toBeNull();
    // Sin aislamiento, tocar la barra no avisa nada (el envoltorio queda deshabilitado).
    const alert = vi.fn();
    const rn = await import('react-native');
    (rn as unknown as { Alert: { alert: typeof alert } }).Alert = { alert };
    fireEvent.click(input());
    expect(alert).not.toHaveBeenCalled();
  });

  it('no puede sumar reacciones; sí quitar la suya', async () => {
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    render(view(['VIEW_CHANNEL']));
    await screen.findAllByText('hola a todos');
    expect(screen.getByRole('button', { name: 'Agregar reacción 🎉, 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quitar reacción 👍, 1' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Agregar reacción' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar reacción 👍, 1' }));
    await waitFor(() => expect(state.toggleReaction).toHaveBeenCalledWith('m1', '👍'));

    // Mantener presionado: la hoja no ofrece reacciones, muestra el cartel.
    fireEvent.contextMenu(screen.getAllByText('hola a todos')[0]!.closest('button')!);
    expect(screen.queryByRole('button', { name: 'Reaccionar con 👍' })).toBeNull();
    expect(screen.queryByText('＋ Más emojis')).toBeNull();
    expect(screen.getByText(myTimeoutNotice(UNTIL))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reportar mensaje' })).toBeInTheDocument();
  });

  it('el cartel desaparece al vencer o levantarse, sin salir de la pantalla', async () => {
    state.timeout = { timedOutUntil: UNTIL, isTimedOut: true };
    const { rerender } = render(view(['VIEW_CHANNEL']));
    await screen.findAllByText('hola a todos');
    expect(input()).toHaveAttribute('placeholder', myTimeoutComposerNotice(UNTIL));

    // Como al vencer (timer de core) o con member.timeout.changed: el estado propio
    // vuelve a null y se recargan los permisos de canales, que ya traen SEND_MESSAGES.
    vi.mocked(serversApi.listChannels).mockResolvedValue([channel(['VIEW_CHANNEL', 'SEND_MESSAGES'])]);
    state.timeout = { timedOutUntil: null, isTimedOut: false };
    act(() => notifyChannelAccessChanged(server.id));
    rerender(view(['VIEW_CHANNEL', 'SEND_MESSAGES']));
    await waitFor(() =>
      expect(input()).not.toHaveAttribute('placeholder', myTimeoutComposerNotice(UNTIL)),
    );
    expect(input()).toHaveAttribute('data-placeholder-color', colors.textTertiary);
    expect(screen.queryByRole('button', { name: 'Regalos' })).not.toHaveAttribute('aria-disabled');
    // El propio campo (no `toBeEnabled`: en este mock el envoltorio Pressable es un
    // <button disabled> y jest-dom marcaría deshabilitado todo lo que tenga adentro;
    // en React Native un Pressable deshabilitado no deshabilita al TextInput hijo).
    await waitFor(() => expect(input()).not.toHaveAttribute('disabled'));
    expect(screen.getByRole('button', { name: 'Agregar reacción 🎉, 1' })).toBeEnabled();
  });

  it('el 403 member_timed_out actualiza el estado con el until y muestra el mismo cartel', async () => {
    const alert = vi.fn();
    const rn = await import('react-native');
    (rn as unknown as { Alert: { alert: typeof alert } }).Alert = { alert };
    render(view(['VIEW_CHANNEL', 'SEND_MESSAGES']));
    await screen.findAllByText('hola a todos');
    act(() => state.options.onMemberTimedOut?.(UNTIL));
    expect(state.report).toHaveBeenCalledWith(server.id, UNTIL);

    state.toggleReaction.mockRejectedValue(
      new ApiError('member is timed out', 403, {
        error: { code: 'member_timed_out', message: 'x', until: UNTIL },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Agregar reacción 🎉, 1' }));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('No se pudo reaccionar', myTimeoutNotice(UNTIL)),
    );
  });
});
