import '@testing-library/jest-dom/vitest';
import { useEffect } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  AuthContext,
  SERVER_PERMISSIONS,
  UnreadContext,
  clearServerPermissionsCache,
  clearServerRolesCache,
  configureDiscordia,
  createMemoryStorage,
  serversApi,
  storeSession,
  useServerRoles,
} from '@discordia/core';
import type {
  AuthContextValue,
  RoleManagementCapabilities,
  RoleManagementContext,
  ServerRole,
  ServerSummary,
  UnreadContextValue,
} from '@discordia/core';

import { NavigationProvider, useNav } from '../src/navigation';
import type { Route } from '../src/navigation';
import { permissionLabels } from '../src/roles/permissionLabels';
import { RoleEditorScreen } from '../src/screens/RoleEditorScreen';
import { ServerRolesScreen } from '../src/screens/ServerRolesScreen';
import { ServerScreen } from '../src/screens/ServerScreen';

interface AlertButton {
  text?: string;
  style?: string;
  onPress?: () => void;
}

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  backListeners: new Set<() => boolean>(),
}));

vi.mock('react-native', async () => ({
  ...(await import('./nativeTestHost')),
  Alert: { alert: mocks.alert },
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      mocks.backListeners.add(listener);
      return { remove: () => mocks.backListeners.delete(listener) };
    },
  },
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock('../src/voice/useVoice', () => ({
  useVoice: () => ({
    status: 'idle',
    activeChannel: null,
    muted: false,
    speakingIds: new Set<string>(),
    mutedIds: new Set<string>(),
    error: null,
    listenerOnly: false,
    join: vi.fn(),
    leave: vi.fn(),
    toggleMute: vi.fn(),
  }),
}));

vi.mock('@discordia/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@discordia/core')>();
  return {
    ...actual,
    useServerOrderRealtime: () => undefined,
    useVoicePresence: () => ({ presence: {}, isConnected: true }),
  };
});

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const server: ServerSummary = {
  id: 'server-a',
  name: 'Comunidad A',
  ownerId: OWNER_ID,
  iconUrl: null,
};

const authValue: AuthContextValue = {
  user: {
    id: USER_ID,
    name: 'Ana',
    email: 'ana@test.local',
    role: 'user',
    created_at: '2026-10-01T00:00:00.000Z',
  },
  accessToken: 'test-token',
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};

const unreadValue: UnreadContextValue = {
  isChannelUnread: () => false,
  unreadServerIds: new Set(),
  unreadByServer: [],
  channelMentionCount: () => 0,
  serverMentionCount: () => 0,
  directUnreadCount: () => 0,
  totalDirectUnread: 0,
  unreadDirects: [],
  markChannelRead: vi.fn(),
  markDirectRead: vi.fn(),
  markAllRead: vi.fn(async () => undefined),
  registerOpenChannel: () => () => undefined,
  registerOpenDirect: () => () => undefined,
};

function makeRole(
  id: string,
  name: string,
  position: number,
  permissions: string[],
  serverId = server.id,
): ServerRole {
  return {
    id,
    serverId,
    name,
    position,
    permissions,
    createdAt: '2026-10-15T00:00:00.000Z',
    updatedAt: '2026-10-15T00:00:00.000Z',
  };
}

function makeContext(serverId = server.id): RoleManagementContext {
  const managerCaps: RoleManagementCapabilities = {
    canEditPermissions: false,
    selectablePermissions: [],
    requiredPermissions: ['MANAGE_ROLES'],
    canAssignToEligibleMembers: false,
    canRemoveFromEligibleMembers: false,
    canReorder: false,
  };
  const privilegedCaps: RoleManagementCapabilities = {
    canEditPermissions: false,
    selectablePermissions: [],
    requiredPermissions: [],
    canAssignToEligibleMembers: false,
    canRemoveFromEligibleMembers: false,
    canReorder: false,
  };
  const memberCaps: RoleManagementCapabilities = {
    canEditPermissions: true,
    selectablePermissions: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'CREATE_INVITES', 'MANAGE_ROLES'],
    requiredPermissions: ['MANAGE_ROLES'],
    canAssignToEligibleMembers: true,
    canRemoveFromEligibleMembers: true,
    canReorder: true,
  };

  return {
    serverId,
    defaultRoleId: 'members',
    actor: {
      isOwner: false,
      hasAdministratorRole: false,
      hasManageRolesPermission: true,
      highestRolePosition: 2,
      canCreateRoles: true,
      grantablePermissions: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'CREATE_INVITES', 'MANAGE_ROLES'],
      reorderablePositions: [0],
    },
    roles: [
      {
        ...makeRole('managers', 'Gestores', 2, ['VIEW_CHANNEL', 'MANAGE_ROLES'], serverId),
        assignedToActor: true,
        capabilities: managerCaps,
      },
      {
        ...makeRole('privileged', 'Privilegiado', 1, ['VIEW_CHANNEL', 'CONNECT_VOICE'], serverId),
        assignedToActor: false,
        capabilities: privilegedCaps,
      },
      {
        ...makeRole('members', 'Miembros', 0, ['VIEW_CHANNEL', 'MANAGE_ROLES'], serverId),
        assignedToActor: false,
        capabilities: memberCaps,
      },
    ],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function TestApp({ initialRoute }: { initialRoute: Route }) {
  const { route, go } = useNav();
  useEffect(() => {
    go(initialRoute);
  }, [initialRoute, go]);

  return (
    <>
      <span data-testid="current-route">
        {route.name === 'role-editor' ? `${route.name}:${route.roleId}` : route.name}
      </span>
      {route.name === 'server' ? (
        <ServerScreen key={route.key ?? 0} server={route.server} />
      ) : route.name === 'roles' ? (
        <ServerRolesScreen key={`roles:${route.server.id}`} server={route.server} />
      ) : route.name === 'role-editor' ? (
        <ServerRolesScreen
          key={`roles:${route.server.id}`}
          server={route.server}
          roleId={route.roleId}
          initialTab={route.tab}
        />
      ) : null}
    </>
  );
}

function renderWithProviders(initialRoute: Route = { name: 'roles', server }) {
  return render(
    <NavigationProvider>
      <AuthContext.Provider value={authValue}>
        <UnreadContext.Provider value={unreadValue}>
          <TestApp initialRoute={initialRoute} />
        </UnreadContext.Provider>
      </AuthContext.Provider>
    </NavigationProvider>,
  );
}

let context: RoleManagementContext;

beforeEach(() => {
  configureDiscordia({
    apiUrl: 'https://example.invalid',
    messagingUrl: 'https://example.invalid',
    storage: createMemoryStorage(),
  });
  storeSession({
    user: authValue.user!,
    access_token: 'test-token',
    refresh_token: 'test-refresh',
    expires_in: 3600,
  });
  clearServerRolesCache();
  clearServerPermissionsCache();
  mocks.alert.mockReset();
  mocks.backListeners.clear();
  context = makeContext();

  vi.spyOn(serversApi, 'listChannels').mockResolvedValue([]);
  vi.spyOn(serversApi, 'listCategories').mockResolvedValue([]);
  vi.spyOn(serversApi, 'list').mockResolvedValue([server]);
  vi.spyOn(serversApi, 'getDefaultPermissions').mockResolvedValue({
    serverId: server.id,
    permissions: ['VIEW_CHANNEL'],
    canManage: false,
  });
  vi.spyOn(serversApi, 'getRoleManagementContext').mockImplementation(async () =>
    structuredClone(context),
  );
  vi.spyOn(serversApi, 'updateRolePermissions').mockImplementation(
    async (_serverId, roleId, permissions) => {
      const target = context.roles.find((item) => item.id === roleId)!;
      target.permissions = permissions;
      target.updatedAt = '2026-10-20T01:00:00.000Z';
      return structuredClone(target);
    },
  );
  vi.spyOn(serversApi, 'createRole').mockImplementation(async (_serverId, roleName) => {
    context.roles[0]!.position += 1;
    const created = makeRole('created-role', roleName, 2, []);
    context.roles.push({
      ...created,
      assignedToActor: false,
      capabilities: {
        ...context.roles[2]!.capabilities,
        requiredPermissions: [],
      },
    });
    return created;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Etapa 1 — Administración de roles en discordia-mobile', () => {
  it('permite acceder a Roles desde Ajustes en ServerScreen sin exigir ser owner y volver al servidor', async () => {
    renderWithProviders({ name: 'server', server });

    await screen.findByText('Este servidor no tiene canales todavia.');
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Roles del servidor')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Roles' }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('roles');
    expect(await screen.findByText(`Roles · ${server.name}`)).toBeInTheDocument();
    expect(await screen.findByText('Gestores')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Volver al servidor' }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('server');
    await screen.findByText('Este servidor no tiene canales todavia.');
  });

  it('lista los roles en orden jerárquico descendente mostrando nombre, jerarquía, Predeterminado y Solo lectura', async () => {
    const delayed = deferred<RoleManagementContext>();
    vi.mocked(serversApi.getRoleManagementContext).mockReturnValueOnce(delayed.promise);

    renderWithProviders({ name: 'roles', server });
    expect(screen.getByText('Cargando roles...')).toBeInTheDocument();

    await act(async () => {
      delayed.resolve(structuredClone(context));
    });

    const roleButtons = screen
      .getAllByRole('button')
      .filter((button) =>
        ['Gestores', 'Privilegiado', 'Miembros'].some((name) =>
          button.textContent?.includes(name),
        ),
      );
    expect(roleButtons).toHaveLength(3);
    expect(roleButtons[0]).toHaveTextContent('Gestores');
    expect(roleButtons[0]).toHaveTextContent('Jerarquía #1 · Posición 2');
    expect(roleButtons[0]).toHaveTextContent('Solo lectura');

    expect(roleButtons[1]).toHaveTextContent('Privilegiado');
    expect(roleButtons[1]).toHaveTextContent('Jerarquía #2 · Posición 1');
    expect(roleButtons[1]).toHaveTextContent('Solo lectura');

    expect(roleButtons[2]).toHaveTextContent('Miembros');
    expect(roleButtons[2]).toHaveTextContent('Jerarquía #3 · Posición 0');
    expect(roleButtons[2]).toHaveTextContent('Predeterminado');
    expect(roleButtons[2]).not.toHaveTextContent('Solo lectura');
  });

  it('muestra estado vacío y oculta Crear rol cuando el actor no tiene capacidad de creación', async () => {
    context.actor.canCreateRoles = false;
    context.roles = [];

    renderWithProviders({ name: 'roles', server });

    expect(await screen.findByText('No hay roles en este servidor.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear rol' })).not.toBeInTheDocument();
  });

  it('valida el nombre al crear un rol, actualiza la caché de menciones y abre el editor del nuevo rol con feedback', async () => {
    renderWithProviders({ name: 'roles', server });
    const mentions = renderHook(() => useServerRoles(server.id));

    fireEvent.click(await screen.findByRole('button', { name: 'Crear rol' }));
    const input = screen.getByLabelText('Nombre del nuevo rol');

    for (const invalid of ['   ', 'x'.repeat(101)]) {
      fireEvent.change(input, { target: { value: invalid } });
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar creación' }));
      expect(
        screen.getByText('El nombre debe tener entre 1 y 100 caracteres.'),
      ).toBeInTheDocument();
      expect(serversApi.createRole).not.toHaveBeenCalled();
    }

    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: '  Moderadores  ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar creación' }));
    });

    expect(serversApi.createRole).toHaveBeenCalledWith(server.id, 'Moderadores');
    expect(screen.getByTestId('current-route')).toHaveTextContent('role-editor:created-role');
    expect(screen.getByText('Rol creado')).toBeInTheDocument();
    expect(mentions.result.current.roles.find((role) => role.id === 'created-role')?.name).toBe(
      'Moderadores',
    );

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText('Rol creado')).not.toBeInTheDocument();
  });

  it('solicita confirmación antes de descartar un borrador de creación de rol no vacío', async () => {
    renderWithProviders({ name: 'roles', server });

    fireEvent.click(await screen.findByRole('button', { name: 'Crear rol' }));
    // Sin texto, cancelar cierra directo sin alerta.
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar creación' }));
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Nombre del nuevo rol')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Crear rol' }));
    fireEvent.change(screen.getByLabelText('Nombre del nuevo rol'), {
      target: { value: 'Soporte' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar creación' }));
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    const [, , cancelButtons] = mocks.alert.mock.calls[0] as [string, string, AlertButton[]];
    act(() => {
      cancelButtons.find((btn) => btn.text === 'Cancelar')?.onPress?.();
    });
    expect(screen.getByLabelText('Nombre del nuevo rol')).toHaveValue('Soporte');

    fireEvent.click(screen.getByRole('button', { name: 'Volver al servidor' }));
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    const [, , leaveButtons] = mocks.alert.mock.calls[1] as [string, string, AlertButton[]];
    act(() => {
      leaveButtons.find((btn) => btn.text === 'Descartar')?.onPress?.();
    });
    expect(screen.getByTestId('current-route')).toHaveTextContent('server');
    await screen.findByText('Este servidor no tiene canales todavia.');
  });

  it('respeta capacidades en el editor de permisos, permite descartar el borrador o guardar el conjunto completo', async () => {
    renderWithProviders({ name: 'roles', server });

    fireEvent.click(await screen.findByRole('button', { name: /Privilegiado/ }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('role-editor:privileged');
    expect(screen.getByText(/Este rol está en modo lectura/)).toBeInTheDocument();
    for (const toggle of screen.getAllByRole('switch')) {
      expect(toggle).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Volver a roles' }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('roles');

    fireEvent.click(screen.getByRole('button', { name: /Miembros/ }));
    expect(screen.getByTestId('current-route')).toHaveTextContent('role-editor:members');
    expect(screen.getByText('Predeterminado')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Permisos' })).toHaveAttribute('aria-selected', 'true');

    // Todos los permisos del catálogo real deben figurar.
    for (const permission of SERVER_PERMISSIONS) {
      expect(
        screen.getByRole('switch', { name: permissionLabels[permission].title }),
      ).toBeInTheDocument();
    }

    // MANAGE_ROLES es obligatorio para este rol; ADMINISTRATOR y CONNECT_VOICE no son seleccionables.
    expect(screen.getByText('Obligatorio')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Gestionar roles' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Gestionar roles' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Administrador' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Conectarse a voz' })).toBeDisabled();

    const sendSwitch = screen.getByRole('switch', { name: 'Enviar mensajes' });
    expect(sendSwitch).not.toBeChecked();
    expect(sendSwitch).not.toBeDisabled();

    // Modificar borrador y luego descartar cambios sin escribir al servidor.
    fireEvent.click(sendSwitch);
    expect(sendSwitch).toBeChecked();
    expect(screen.getByText('Tenés cambios sin guardar.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }));
    expect(sendSwitch).not.toBeChecked();
    expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument();
    expect(serversApi.updateRolePermissions).not.toHaveBeenCalled();

    // Volver a modificar y guardar el reemplazo completo ordenado.
    fireEvent.click(sendSwitch);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });

    expect(serversApi.updateRolePermissions).toHaveBeenCalledWith(server.id, 'members', [
      'MANAGE_ROLES',
      'SEND_MESSAGES',
      'VIEW_CHANNEL',
    ]);
    expect(screen.getByText('Permisos guardados')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('pide confirmación al intentar salir del editor con cambios pendientes (botón Volver y BackHandler)', async () => {
    renderWithProviders({ name: 'role-editor', server, roleId: 'members' });

    const sendSwitch = await screen.findByRole('switch', { name: 'Enviar mensajes' });
    fireEvent.click(sendSwitch);
    expect(screen.getByText('Tenés cambios sin guardar.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Volver a roles' }));
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    const [, , cancelButtons] = mocks.alert.mock.calls[0] as [string, string, AlertButton[]];
    act(() => {
      cancelButtons.find((btn) => btn.text === 'Cancelar')?.onPress?.();
    });
    expect(screen.getByTestId('current-route')).toHaveTextContent('role-editor:members');
    expect(sendSwitch).toBeChecked();

    // Hardware back en Android también solicita confirmación.
    act(() => {
      mocks.backListeners.forEach((listener) => listener());
    });
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    const [, , discardButtons] = mocks.alert.mock.calls[1] as [string, string, AlertButton[]];
    act(() => {
      discardButtons.find((btn) => btn.text === 'Descartar')?.onPress?.();
    });
    expect(screen.getByTestId('current-route')).toHaveTextContent('roles');
  });

  it('preserva permisos desconocidos, detecta cambios remotos y maneja errores de carga, creación y guardado', async () => {
    // 1. Error inicial de carga y reintento exitoso.
    vi.mocked(serversApi.getRoleManagementContext).mockRejectedValueOnce(new Error('network'));
    renderWithProviders({ name: 'roles', server });

    expect(
      await screen.findByText('No pudimos cargar la administración de roles.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar carga de roles' }));
    expect(await screen.findByText('Miembros')).toBeInTheDocument();

    // 2. Error 403 al crear un rol refresca capacidades y conserva el borrador del nombre.
    vi.mocked(serversApi.createRole).mockImplementationOnce(async () => {
      context.actor.canCreateRoles = false;
      throw new ApiError('forbidden', 403, null);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear rol' }));
    fireEvent.change(screen.getByLabelText('Nombre del nuevo rol'), {
      target: { value: 'Temporal' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar creación' }));
    });
    expect(
      await screen.findByText(
        'No podés hacer este cambio. El rol está protegido o tus permisos cambiaron.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del nuevo rol')).toHaveValue('Temporal');
    expect(screen.getByRole('button', { name: 'Confirmar creación' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    // Limpiar borrador de creación y abrir editor de Miembros.
    fireEvent.change(screen.getByLabelText('Nombre del nuevo rol'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar creación' }));
    fireEvent.click(screen.getByRole('button', { name: /Miembros/ }));

    // 3. Error al guardar permisos conserva el borrador local y muestra alerta segura.
    vi.mocked(serversApi.updateRolePermissions).mockRejectedValueOnce(
      new ApiError('internal', 500, { detail: 'secret stack' }),
    );
    const sendSwitch = screen.getByRole('switch', { name: 'Enviar mensajes' });
    fireEvent.click(sendSwitch);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/secret stack/)).not.toBeInTheDocument();
    expect(sendSwitch).toBeChecked();

    // 4. Cambio remoto mientras hay borrador bloquea Guardar hasta Descartar cambios.
    context.roles[2]!.permissions = ['VIEW_CHANNEL', 'MANAGE_ROLES', 'CREATE_INVITES'];
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });
    // Si cambia la versión remota con borrador sucio:
    vi.mocked(serversApi.updateRolePermissions).mockRejectedValueOnce(
      new ApiError('conflict', 409, null),
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Ver canales' }));
    context.roles[2]!.permissions = ['MANAGE_ROLES', 'CREATE_INVITES'];
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });
    expect(
      await screen.findByText(/Los permisos de este rol cambiaron en el servidor/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.getByRole('switch', { name: 'Crear invitaciones' })).toBeChecked();

    // 5. Permiso desconocido del servidor impide guardado destructivo.
    context.roles[2]!.permissions = ['MANAGE_ROLES', 'FUTURE_PERMISSION'];
    cleanup();
    render(
      <NavigationProvider>
        <RoleEditorScreen
          administrationActions={<span data-testid="ext-admin">Acciones futuras</span>}
          membersTabContent={<span data-testid="ext-members">Panel miembros</span>}
          roleId="members"
          server={server}
        />
      </NavigationProvider>,
    );
    expect(
      await screen.findByRole('switch', { name: 'Permiso no reconocido: FUTURE_PERMISSION' }),
    ).toBeChecked();
    expect(screen.getByText(/No se eliminarán automáticamente/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByTestId('ext-admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Miembros' }));
    expect(screen.getByTestId('ext-members')).toBeInTheDocument();
  });
});
