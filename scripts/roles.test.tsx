import "@testing-library/jest-dom/vitest";
import { useEffect } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  SERVER_PERMISSIONS,
  UnreadContext,
  clearServerPermissionsCache,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  directMessagesApi,
  serversApi,
  storeSession,
  useServerPermissions,
  useServerRoles,
  usersApi,
} from "@discordia/core";
import type {
  AuthContextValue,
  MemberRolesContext,
  RoleManagementCapabilities,
  RoleManagementContext,
  ServerMember,
  ServerRole,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { permissionLabels } from "../src/roles/permissionLabels";
import { useRoleOrder } from "../src/roles/useRoleOrder";
import { MembersScreen } from "../src/screens/MembersScreen";
import { RoleEditorScreen } from "../src/screens/RoleEditorScreen";
import { ServerRolesScreen } from "../src/screens/ServerRolesScreen";
import { ServerScreen } from "../src/screens/ServerScreen";

interface AlertButton {
  text?: string;
  style?: string;
  onPress?: () => void;
}

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  backListeners: new Set<() => boolean>(),
}));

vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      mocks.backListeners.add(listener);
      return { remove: () => mocks.backListeners.delete(listener) };
    },
  },
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({
    status: "idle",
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

vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@discordia/core")>();
  return {
    ...actual,
    useServerOrderRealtime: () => undefined,
    useVoicePresence: () => ({ presence: {}, isConnected: true }),
  };
});

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER_USER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SELF_MEMBERSHIP_ID = "membership-self-111";
const OTHER_MEMBERSHIP_ID = "membership-other-222";

const server: ServerSummary = {
  id: "server-a",
  name: "Comunidad A",
  ownerId: OWNER_ID,
  iconUrl: null,
};

const authValue: AuthContextValue = {
  user: {
    id: USER_ID,
    name: "Ana",
    email: "ana@test.local",
    role: "user",
    created_at: "2026-10-01T00:00:00.000Z",
  },
  accessToken: "test-token",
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
    createdAt: "2026-10-15T00:00:00.000Z",
    updatedAt: "2026-10-15T00:00:00.000Z",
  };
}

function makeContext(serverId = server.id): RoleManagementContext {
  const managerCaps: RoleManagementCapabilities = {
    canEditPermissions: false,
    selectablePermissions: [],
    requiredPermissions: ["MANAGE_ROLES"],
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
    selectablePermissions: [
      "VIEW_CHANNEL",
      "SEND_MESSAGES",
      "CREATE_INVITES",
      "MANAGE_ROLES",
    ],
    requiredPermissions: ["MANAGE_ROLES"],
    canAssignToEligibleMembers: true,
    canRemoveFromEligibleMembers: true,
    canReorder: true,
  };

  return {
    serverId,
    defaultRoleId: "members",
    actor: {
      isOwner: false,
      hasAdministratorRole: false,
      hasManageRolesPermission: true,
      highestRolePosition: 2,
      canCreateRoles: true,
      grantablePermissions: [
        "VIEW_CHANNEL",
        "SEND_MESSAGES",
        "CREATE_INVITES",
        "MANAGE_ROLES",
      ],
      reorderablePositions: [0],
    },
    roles: [
      {
        ...makeRole(
          "managers",
          "Gestores",
          2,
          ["VIEW_CHANNEL", "MANAGE_ROLES"],
          serverId,
        ),
        assignedToActor: true,
        capabilities: managerCaps,
      },
      {
        ...makeRole(
          "privileged",
          "Privilegiado",
          1,
          ["VIEW_CHANNEL", "CONNECT_VOICE"],
          serverId,
        ),
        assignedToActor: false,
        capabilities: privilegedCaps,
      },
      {
        ...makeRole(
          "members",
          "Miembros",
          0,
          ["VIEW_CHANNEL", "MANAGE_ROLES"],
          serverId,
        ),
        assignedToActor: false,
        capabilities: memberCaps,
      },
    ],
  };
}

function makeReorderableContext(serverId = server.id): RoleManagementContext {
  const reorderableCaps: RoleManagementCapabilities = {
    canEditPermissions: true,
    selectablePermissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
    requiredPermissions: [],
    canAssignToEligibleMembers: true,
    canRemoveFromEligibleMembers: true,
    canReorder: true,
  };
  const protectedCaps: RoleManagementCapabilities = {
    canEditPermissions: false,
    selectablePermissions: [],
    requiredPermissions: [],
    canAssignToEligibleMembers: false,
    canRemoveFromEligibleMembers: false,
    canReorder: false,
  };

  return {
    serverId,
    defaultRoleId: "members",
    actor: {
      isOwner: false,
      hasAdministratorRole: false,
      hasManageRolesPermission: true,
      highestRolePosition: 4,
      canCreateRoles: true,
      grantablePermissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
      reorderablePositions: [0, 2, 3],
    },
    roles: [
      {
        ...makeRole(
          "mod",
          "Moderadores",
          3,
          ["VIEW_CHANNEL", "SEND_MESSAGES"],
          serverId,
        ),
        assignedToActor: false,
        capabilities: reorderableCaps,
      },
      {
        ...makeRole("helper", "Soporte", 2, ["VIEW_CHANNEL"], serverId),
        assignedToActor: false,
        capabilities: reorderableCaps,
      },
      {
        ...makeRole("bot", "Bot Protegido", 1, ["VIEW_CHANNEL"], serverId),
        assignedToActor: false,
        capabilities: protectedCaps,
      },
      {
        ...makeRole("members", "Miembros", 0, ["VIEW_CHANNEL"], serverId),
        assignedToActor: false,
        capabilities: reorderableCaps,
      },
    ],
  };
}

function makeMemberRolesContext(
  membershipId = OTHER_MEMBERSHIP_ID,
  serverId = server.id,
): MemberRolesContext {
  return {
    serverId,
    membershipId,
    roles: [
      {
        roleId: "admin",
        name: "Admin",
        position: 3,
        assigned: false,
        canAssign: false,
        assignUnavailableReason: "INSUFFICIENT_ROLE_HIERARCHY",
        canRemove: false,
        removeUnavailableReason: "ROLE_NOT_ASSIGNED",
      },
      {
        roleId: "audit",
        name: "Auditor",
        position: 2,
        assigned: false,
        canAssign: false,
        assignUnavailableReason: "ROLE_PERMISSIONS_OUT_OF_SCOPE",
        canRemove: false,
        removeUnavailableReason: "ROLE_NOT_ASSIGNED",
      },
      {
        roleId: "mod",
        name: "Moderador",
        position: 1,
        assigned: false,
        canAssign: true,
        assignUnavailableReason: null,
        canRemove: false,
        removeUnavailableReason: "ROLE_NOT_ASSIGNED",
      },
      {
        roleId: "member",
        name: "Miembro",
        position: 0,
        assigned: true,
        canAssign: false,
        assignUnavailableReason: "ROLE_ALREADY_ASSIGNED",
        canRemove: true,
        removeUnavailableReason: null,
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
        {route.name === "role-editor"
          ? `${route.name}:${route.roleId}`
          : route.name}
      </span>
      {route.name === "server" ? (
        <ServerScreen key={route.key ?? 0} server={route.server} />
      ) : route.name === "roles" ? (
        <ServerRolesScreen
          key={`roles:${route.server.id}`}
          server={route.server}
        />
      ) : route.name === "role-editor" ? (
        <ServerRolesScreen
          key={`roles:${route.server.id}`}
          server={route.server}
          roleId={route.roleId}
          initialTab={route.tab}
        />
      ) : route.name === "members" ? (
        <MembersScreen
          key={`members:${route.server.id}`}
          server={route.server}
        />
      ) : null}
    </>
  );
}

function renderWithProviders(initialRoute: Route = { name: "roles", server }) {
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
let memberRolesByMembership: Record<string, MemberRolesContext>;
let serverMembers: ServerMember[];

beforeEach(() => {
  configureDiscordia({
    apiUrl: "https://example.invalid",
    messagingUrl: "https://example.invalid",
    storage: createMemoryStorage(),
  });
  storeSession({
    user: authValue.user!,
    access_token: "test-token",
    refresh_token: "test-refresh",
    expires_in: 3600,
  });
  clearServerRolesCache();
  clearServerPermissionsCache();
  clearUserProfilesCache();
  mocks.alert.mockReset();
  mocks.backListeners.clear();
  context = makeContext();
  memberRolesByMembership = {
    [OTHER_MEMBERSHIP_ID]: makeMemberRolesContext(OTHER_MEMBERSHIP_ID),
    [SELF_MEMBERSHIP_ID]: makeMemberRolesContext(SELF_MEMBERSHIP_ID),
  };
  serverMembers = [
    {
      membershipId: SELF_MEMBERSHIP_ID,
      userId: USER_ID,
      joinedAt: "2026-10-01T00:00:00.000Z",
    },
    {
      membershipId: OTHER_MEMBERSHIP_ID,
      userId: OTHER_USER_ID,
      joinedAt: "2026-10-02T00:00:00.000Z",
    },
  ];

  vi.spyOn(serversApi, "listChannels").mockResolvedValue([]);
  vi.spyOn(serversApi, "listCategories").mockResolvedValue([]);
  vi.spyOn(serversApi, "list").mockResolvedValue([server]);
  vi.spyOn(serversApi, "listMembers").mockImplementation(async () => ({
    data: structuredClone(serverMembers),
    nextCursor: null,
  }));
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: USER_ID, name: "Ana", avatar_url: null },
    { id: OTHER_USER_ID, name: "Bruno", avatar_url: null },
  ]);
  vi.spyOn(directMessagesApi, "getBlock").mockResolvedValue({
    blocked: false,
    canSend: true,
  });
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    permissions: ["VIEW_CHANNEL"],
    canManage: false,
  });
  vi.spyOn(serversApi, "getRoleManagementContext").mockImplementation(
    async () => structuredClone(context),
  );
  vi.spyOn(serversApi, "updateRolePermissions").mockImplementation(
    async (_serverId, roleId, permissions) => {
      const target = context.roles.find((item) => item.id === roleId)!;
      target.permissions = permissions;
      target.updatedAt = "2026-10-20T01:00:00.000Z";
      return structuredClone(target);
    },
  );
  vi.spyOn(serversApi, "createRole").mockImplementation(
    async (_serverId, roleName) => {
      context.roles[0]!.position += 1;
      const created = makeRole("created-role", roleName, 2, []);
      context.roles.push({
        ...created,
        assignedToActor: false,
        capabilities: {
          ...context.roles[2]!.capabilities,
          requiredPermissions: [],
        },
      });
      return created;
    },
  );
  vi.spyOn(serversApi, "reorderRoles").mockImplementation(
    async (_serverId, roleIds) => {
      const byId = new Map(context.roles.map((role) => [role.id, role]));
      context.roles = roleIds.map((id, index) => ({
        ...byId.get(id)!,
        position: roleIds.length - index - 1,
        updatedAt: "2026-10-21T00:00:00.000Z",
      }));
      return {
        data: context.roles.map((role) => ({
          id: role.id,
          serverId: role.serverId,
          name: role.name,
          position: role.position,
          permissions: role.permissions,
          createdAt: role.createdAt,
          updatedAt: role.updatedAt,
        })),
      };
    },
  );
  vi.spyOn(serversApi, "getMemberRoles").mockImplementation(
    async (_serverId, membershipId) => {
      const target = memberRolesByMembership[membershipId];
      if (!target) throw new ApiError("member not found", 404, null);
      return structuredClone(target);
    },
  );
  vi.spyOn(serversApi, "assignMemberRole").mockImplementation(
    async (_serverId, membershipId, roleId) => {
      const target = memberRolesByMembership[membershipId];
      if (!target) throw new ApiError("member not found", 404, null);
      const role = target.roles.find((item) => item.roleId === roleId);
      if (!role || !role.canAssign) {
        throw new ApiError("forbidden", 403, null);
      }
      role.assigned = true;
      role.canAssign = false;
      role.assignUnavailableReason = "ROLE_ALREADY_ASSIGNED";
      role.canRemove = true;
      role.removeUnavailableReason = null;
    },
  );
  vi.spyOn(serversApi, "removeMemberRole").mockImplementation(
    async (_serverId, membershipId, roleId) => {
      const target = memberRolesByMembership[membershipId];
      if (!target) throw new ApiError("member not found", 404, null);
      const role = target.roles.find((item) => item.roleId === roleId);
      if (!role || !role.canRemove) {
        throw new ApiError("forbidden", 403, null);
      }
      role.assigned = false;
      role.canRemove = false;
      role.removeUnavailableReason = "ROLE_NOT_ASSIGNED";
      role.canAssign = true;
      role.assignUnavailableReason = null;
    },
  );
  vi.spyOn(serversApi, "setDefaultRole").mockImplementation(
    async (serverId, defaultRoleId) => {
      context.defaultRoleId = defaultRoleId;
      return { serverId, defaultRoleId };
    },
  );
  vi.spyOn(serversApi, "deleteRole").mockImplementation(
    async (_serverId, id) => {
      context.roles = context.roles
        .filter((role) => role.id !== id)
        .map((role, index, all) => ({
          ...role,
          position: all.length - index - 1,
        }));
    },
  );
  vi.spyOn(serversApi, "listRoleMembers").mockResolvedValue({
    data: [
      {
        membershipId: SELF_MEMBERSHIP_ID,
        userId: USER_ID,
        joinedAt: "2026-10-01T00:00:00.000Z",
      },
    ],
    nextCursor: null,
    total: 1,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Etapa 1 — Administración de roles en discordia-mobile", () => {
  it("oculta las métricas a un miembro sin administración (CA3)", async () => {
    const metricsRequest = vi.spyOn(serversApi, "getActivityMetrics");
    renderWithProviders({ name: "server", server });

    await screen.findByText("No hay canales visibles en este servidor.");
    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText(/Solo el dueño o un administrador/);
    expect(within(dialog).queryByText("Actividad del servidor")).not.toBeInTheDocument();
    expect(metricsRequest).not.toHaveBeenCalled();
  });

  it("muestra las métricas a quien tiene canManage (CA3)", async () => {
    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue({
      serverId: server.id,
      permissions: ["VIEW_CHANNEL"],
      canManage: true,
    });
    const metricsRequest = vi.spyOn(serversApi, "getActivityMetrics").mockResolvedValue({
      serverId: server.id,
      period: "7d",
      from: "2026-10-23T00:00:00.000Z",
      to: "2026-10-30T00:00:00.000Z",
      activeMembers: 0,
      messagesSent: 0,
      newMembers: 0,
      hasActivity: false,
    });
    renderWithProviders({ name: "server", server });

    await screen.findByText("No hay canales visibles en este servidor.");
    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText("Actividad del servidor")).toBeInTheDocument();
    expect(metricsRequest).toHaveBeenCalledWith(server.id, "7d", expect.any(AbortSignal));
  });

  it("permite acceder a Roles desde Ajustes en ServerScreen sin exigir ser owner y volver al servidor", async () => {
    renderWithProviders({ name: "server", server });

    await screen.findByText("No hay canales visibles en este servidor.");
    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Roles del servidor")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Roles" }));
    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");
    expect(
      await screen.findByText(`Roles · ${server.name}`),
    ).toBeInTheDocument();
    expect(await screen.findByText("Gestores")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Volver al servidor" }));
    expect(screen.getByTestId("current-route")).toHaveTextContent("server");
    await screen.findByText("No hay canales visibles en este servidor.");
  });

  it("lista los roles en orden jerárquico descendente mostrando nombre, jerarquía, Predeterminado y Solo lectura", async () => {
    const delayed = deferred<RoleManagementContext>();
    vi.mocked(serversApi.getRoleManagementContext).mockReturnValueOnce(
      delayed.promise,
    );

    renderWithProviders({ name: "roles", server });
    expect(screen.getByText("Cargando roles...")).toBeInTheDocument();

    await act(async () => {
      delayed.resolve(structuredClone(context));
    });

    const roleButtons = screen
      .getAllByRole("button")
      .filter((button) =>
        ["Gestores", "Privilegiado", "Miembros"].some((name) =>
          button.textContent?.includes(name),
        ),
      );
    expect(roleButtons).toHaveLength(3);
    expect(roleButtons[0]).toHaveTextContent("Gestores");
    expect(roleButtons[0]).toHaveTextContent("Jerarquía #1 · Posición 2");
    expect(roleButtons[0]).toHaveTextContent("Solo lectura");

    expect(roleButtons[1]).toHaveTextContent("Privilegiado");
    expect(roleButtons[1]).toHaveTextContent("Jerarquía #2 · Posición 1");
    expect(roleButtons[1]).toHaveTextContent("Solo lectura");

    expect(roleButtons[2]).toHaveTextContent("Miembros");
    expect(roleButtons[2]).toHaveTextContent("Jerarquía #3 · Posición 0");
    expect(roleButtons[2]).toHaveTextContent("Predeterminado");
    expect(roleButtons[2]).not.toHaveTextContent("Solo lectura");
  });

  it("muestra estado vacío y oculta Crear rol cuando el actor no tiene capacidad de creación", async () => {
    context.actor.canCreateRoles = false;
    context.roles = [];

    renderWithProviders({ name: "roles", server });

    expect(
      await screen.findByText("No hay roles en este servidor."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Crear rol" }),
    ).not.toBeInTheDocument();
  });

  it("valida el nombre al crear un rol, actualiza la caché de menciones y abre el editor del nuevo rol con feedback", async () => {
    renderWithProviders({ name: "roles", server });
    const mentions = renderHook(() => useServerRoles(server.id));

    fireEvent.click(await screen.findByRole("button", { name: "Crear rol" }));
    const input = screen.getByLabelText("Nombre del nuevo rol");

    for (const invalid of ["   ", "x".repeat(101)]) {
      fireEvent.change(input, { target: { value: invalid } });
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar creación" }),
      );
      expect(
        screen.getByText("El nombre debe tener entre 1 y 100 caracteres."),
      ).toBeInTheDocument();
      expect(serversApi.createRole).not.toHaveBeenCalled();
    }

    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "  Moderadores  " } });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar creación" }),
      );
    });

    expect(serversApi.createRole).toHaveBeenCalledWith(
      server.id,
      "Moderadores",
    );
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:created-role",
    );
    expect(screen.getByText("Rol creado")).toBeInTheDocument();
    expect(
      mentions.result.current.roles.find((role) => role.id === "created-role")
        ?.name,
    ).toBe("Moderadores");

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText("Rol creado")).not.toBeInTheDocument();
  });

  it("solicita confirmación antes de descartar un borrador de creación de rol no vacío", async () => {
    renderWithProviders({ name: "roles", server });

    fireEvent.click(await screen.findByRole("button", { name: "Crear rol" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar creación" }));
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(
      screen.queryByLabelText("Nombre del nuevo rol"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Crear rol" }));
    fireEvent.change(screen.getByLabelText("Nombre del nuevo rol"), {
      target: { value: "Soporte" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancelar creación" }));
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    const [, , cancelButtons] = mocks.alert.mock.calls[0] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      cancelButtons.find((btn) => btn.text === "Cancelar")?.onPress?.();
    });
    expect(screen.getByLabelText("Nombre del nuevo rol")).toHaveValue(
      "Soporte",
    );

    fireEvent.click(screen.getByRole("button", { name: "Volver al servidor" }));
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    const [, , leaveButtons] = mocks.alert.mock.calls[1] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      leaveButtons.find((btn) => btn.text === "Descartar")?.onPress?.();
    });
    expect(screen.getByTestId("current-route")).toHaveTextContent("server");
    await screen.findByText("No hay canales visibles en este servidor.");
  });

  it("respeta capacidades en el editor de permisos, permite descartar el borrador o guardar el conjunto completo", async () => {
    renderWithProviders({ name: "roles", server });

    fireEvent.click(
      await screen.findByRole("button", { name: /Privilegiado/ }),
    );
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:privileged",
    );
    expect(
      screen.getByText(/Este rol está en modo lectura/),
    ).toBeInTheDocument();
    for (const toggle of screen.getAllByRole("switch")) {
      expect(toggle).toBeDisabled();
    }
    expect(screen.getByRole("button", { name: "Guardar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Volver a roles" }));
    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");

    fireEvent.click(screen.getByRole("button", { name: /Miembros/ }));
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:members",
    );
    expect(screen.getByText("Predeterminado")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Permisos" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    for (const permission of SERVER_PERMISSIONS) {
      expect(
        screen.getByRole("switch", {
          name: permissionLabels[permission].title,
        }),
      ).toBeInTheDocument();
    }

    expect(screen.getByText("Obligatorio")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Gestionar roles" }),
    ).toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Gestionar roles" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Administrador" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Conectarse a voz" }),
    ).toBeDisabled();

    const sendSwitch = screen.getByRole("switch", { name: "Enviar mensajes" });
    expect(sendSwitch).not.toBeChecked();
    expect(sendSwitch).not.toBeDisabled();

    fireEvent.click(sendSwitch);
    expect(sendSwitch).toBeChecked();
    expect(screen.getByText("Tenés cambios sin guardar.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(sendSwitch).not.toBeChecked();
    expect(
      screen.queryByText("Tenés cambios sin guardar."),
    ).not.toBeInTheDocument();
    expect(serversApi.updateRolePermissions).not.toHaveBeenCalled();

    fireEvent.click(sendSwitch);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });

    expect(serversApi.updateRolePermissions).toHaveBeenCalledWith(
      server.id,
      "members",
      ["MANAGE_ROLES", "SEND_MESSAGES", "VIEW_CHANNEL"],
    );
    expect(screen.getByText("Permisos guardados")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("pide confirmación al intentar salir del editor con cambios pendientes (botón Volver y BackHandler)", async () => {
    renderWithProviders({ name: "role-editor", server, roleId: "members" });

    const sendSwitch = await screen.findByRole("switch", {
      name: "Enviar mensajes",
    });
    fireEvent.click(sendSwitch);
    expect(screen.getByText("Tenés cambios sin guardar.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Volver a roles" }));
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    const [, , cancelButtons] = mocks.alert.mock.calls[0] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      cancelButtons.find((btn) => btn.text === "Cancelar")?.onPress?.();
    });
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:members",
    );
    expect(sendSwitch).toBeChecked();

    act(() => {
      mocks.backListeners.forEach((listener) => listener());
    });
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    const [, , discardButtons] = mocks.alert.mock.calls[1] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      discardButtons.find((btn) => btn.text === "Descartar")?.onPress?.();
    });
    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");
  });

  it("preserva permisos desconocidos, detecta cambios remotos y maneja errores de carga, creación y guardado", async () => {
    vi.mocked(serversApi.getRoleManagementContext).mockRejectedValueOnce(
      new Error("network"),
    );
    renderWithProviders({ name: "roles", server });

    expect(
      await screen.findByText("No pudimos cargar la administración de roles."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Reintentar carga de roles" }),
    );
    expect(await screen.findByText("Miembros")).toBeInTheDocument();

    vi.mocked(serversApi.createRole).mockImplementationOnce(async () => {
      context.actor.canCreateRoles = false;
      throw new ApiError("forbidden", 403, null);
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear rol" }));
    fireEvent.change(screen.getByLabelText("Nombre del nuevo rol"), {
      target: { value: "Temporal" },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar creación" }),
      );
    });
    expect(
      await screen.findByText(
        "No podés hacer este cambio. El rol está protegido o tus permisos cambiaron.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre del nuevo rol")).toHaveValue(
      "Temporal",
    );
    expect(
      screen.getByRole("button", { name: "Confirmar creación" }),
    ).toHaveAttribute("aria-disabled", "true");

    fireEvent.change(screen.getByLabelText("Nombre del nuevo rol"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar creación" }));
    fireEvent.click(screen.getByRole("button", { name: /Miembros/ }));

    vi.mocked(serversApi.updateRolePermissions).mockRejectedValueOnce(
      new ApiError("internal", 500, { detail: "secret stack" }),
    );
    const sendSwitch = screen.getByRole("switch", { name: "Enviar mensajes" });
    fireEvent.click(sendSwitch);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/secret stack/)).not.toBeInTheDocument();
    expect(sendSwitch).toBeChecked();

    context.roles[2]!.permissions = [
      "VIEW_CHANNEL",
      "MANAGE_ROLES",
      "CREATE_INVITES",
    ];
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });
    vi.mocked(serversApi.updateRolePermissions).mockRejectedValueOnce(
      new ApiError("conflict", 409, null),
    );
    fireEvent.click(screen.getByRole("switch", { name: "Ver canales" }));
    context.roles[2]!.permissions = ["MANAGE_ROLES", "CREATE_INVITES"];
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });
    expect(
      await screen.findByText(
        /Los permisos de este rol cambiaron en el servidor/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    expect(
      screen.getByRole("switch", { name: "Crear invitaciones" }),
    ).toBeChecked();

    context.roles[2]!.permissions = ["MANAGE_ROLES", "FUTURE_PERMISSION"];
    cleanup();
    render(
      <NavigationProvider>
        <RoleEditorScreen
          administrationActions={
            <span data-testid="ext-admin">Acciones futuras</span>
          }
          membersTabContent={
            <span data-testid="ext-members">Panel miembros</span>
          }
          roleId="members"
          server={server}
        />
      </NavigationProvider>,
    );
    expect(
      await screen.findByRole("switch", {
        name: "Permiso no reconocido: FUTURE_PERMISSION",
      }),
    ).toBeChecked();
    expect(
      screen.getByText(/No se eliminarán automáticamente/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByTestId("ext-admin")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));
    expect(screen.getByTestId("ext-members")).toBeInTheDocument();
  });
});

describe("Etapa 2 — Reordenamiento de roles en ServerRolesScreen", () => {
  it("oculta Reordenar cuando el actor tiene menos de dos posiciones reordenables y muestra flechas solo en modo Reordenar", async () => {
    // Contexto por defecto tiene reorderablePositions: [0] (solo 1 slot).
    renderWithProviders({ name: "roles", server });
    await screen.findByText("Gestores");
    expect(
      screen.queryByRole("button", { name: "Reordenar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Subir / }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Bajar / }),
    ).not.toBeInTheDocument();

    cleanup();
    context = makeReorderableContext();
    renderWithProviders({ name: "roles", server });

    const reorderBtn = await screen.findByRole("button", { name: "Reordenar" });
    // En modo normal no hay flechas visibles.
    expect(
      screen.queryByRole("button", { name: /Subir / }),
    ).not.toBeInTheDocument();

    fireEvent.click(reorderBtn);

    // En modo Reordenar aparecen las flechas y se deshabilita navegar al editor.
    expect(
      screen.getByRole("button", { name: "Subir Soporte" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Bajar Moderadores" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Moderadores"));
    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");

    // Salir con Cancelar oculta las flechas y reactiva navegación al editor.
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(
      screen.queryByRole("button", { name: "Subir Soporte" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Moderadores/ }));
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:mod",
    );
  });

  it("mueve roles localmente preservando posiciones protegidas, permite cancelar sin llamadas HTTP y guarda en una única operación", async () => {
    context = makeReorderableContext();
    renderWithProviders({ name: "roles", server });
    const mentions = renderHook(() => useServerRoles(server.id));

    fireEvent.click(await screen.findByRole("button", { name: "Reordenar" }));

    // Sin cambios, Guardar orden está deshabilitado.
    expect(
      screen.getByRole("button", { name: "Guardar orden" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Bot Protegido está en posición 1 (Jerarquía #3) y no se puede mover.
    expect(screen.getByText("Posición protegida")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Subir Bot Protegido" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Bajar Bot Protegido" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Moderadores está al tope (#1), no puede subir más; Miembros al fondo (#4), no puede bajar más.
    expect(
      screen.getByRole("button", { name: "Subir Moderadores" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Bajar Miembros" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Bajar Soporte (estaba en #2, posición 2): salta sobre Bot Protegido (#3, posición 1) y pasa a #4 (posición 0), mientras Miembros sube a #2 (posición 2).
    fireEvent.click(screen.getByRole("button", { name: "Bajar Soporte" }));
    expect(
      screen.getByText("Tenés cambios de orden sin guardar."),
    ).toBeInTheDocument();
    expect(serversApi.reorderRoles).not.toHaveBeenCalled();

    // Cancelar restaura el orden confirmado sin enviar requests.
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(serversApi.reorderRoles).not.toHaveBeenCalled();
    const normalButtons = screen
      .getAllByRole("button")
      .filter((btn) =>
        ["Moderadores", "Soporte", "Bot Protegido", "Miembros"].some((n) =>
          btn.textContent?.includes(n),
        ),
      );
    expect(normalButtons.map((btn) => btn.textContent)).toEqual([
      expect.stringContaining("Moderadores"),
      expect.stringContaining("Soporte"),
      expect.stringContaining("Bot Protegido"),
      expect.stringContaining("Miembros"),
    ]);

    // Volver a entrar, realizar dos movimientos locales y guardar en una única llamada HTTP.
    fireEvent.click(screen.getByRole("button", { name: "Reordenar" }));
    fireEvent.click(screen.getByRole("button", { name: "Bajar Moderadores" }));
    fireEvent.click(screen.getByRole("button", { name: "Bajar Moderadores" }));
    expect(serversApi.reorderRoles).not.toHaveBeenCalled();

    const saveDeferred = deferred<{ data: ServerRole[] }>();
    vi.mocked(serversApi.reorderRoles).mockImplementationOnce(
      async (_serverId, roleIds) => {
        const res = await saveDeferred.promise;
        const byId = new Map(context.roles.map((role) => [role.id, role]));
        context.roles = roleIds.map((id, index) => ({
          ...byId.get(id)!,
          position: roleIds.length - index - 1,
        }));
        return res;
      },
    );

    const saveBtn = screen.getByRole("button", { name: "Guardar orden" });
    await act(async () => {
      fireEvent.click(saveBtn);
      // Segundo clic mientras guarda debe bloquearse.
      fireEvent.click(saveBtn);
    });
    expect(serversApi.reorderRoles).toHaveBeenCalledTimes(1);
    expect(serversApi.reorderRoles).toHaveBeenCalledWith(
      server.id,
      ["helper", "members", "bot", "mod"],
      expect.any(AbortSignal),
    );

    await act(async () => {
      saveDeferred.resolve({
        data: ["helper", "members", "bot", "mod"].map((id, idx) =>
          makeRole(id, id, 3 - idx, ["VIEW_CHANNEL"]),
        ),
      });
    });

    expect(
      await screen.findByText("Orden de roles guardado"),
    ).toBeInTheDocument();
    expect(
      mentions.result.current.roles.find((role) => role.id === "helper")
        ?.position,
    ).toBe(3);
    expect(
      mentions.result.current.roles.find((role) => role.id === "bot")?.position,
    ).toBe(1);
  });

  it("pide confirmación al navegar o presionar Atrás con cambios de orden pendientes", async () => {
    context = makeReorderableContext();
    renderWithProviders({ name: "roles", server });

    fireEvent.click(await screen.findByRole("button", { name: "Reordenar" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir Soporte" }));
    expect(
      screen.getByText("Tenés cambios de orden sin guardar."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Volver al servidor" }));
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    const [, , cancelButtons] = mocks.alert.mock.calls[0] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      cancelButtons.find((btn) => btn.text === "Cancelar")?.onPress?.();
    });
    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");
    expect(
      screen.getByText("Tenés cambios de orden sin guardar."),
    ).toBeInTheDocument();

    // Hardware Back también solicita confirmación antes de descartar.
    act(() => {
      mocks.backListeners.forEach((listener) => listener());
    });
    expect(mocks.alert).toHaveBeenCalledTimes(2);
    const [, , discardButtons] = mocks.alert.mock.calls[1] as [
      string,
      string,
      AlertButton[],
    ];
    act(() => {
      discardButtons.find((btn) => btn.text === "Descartar")?.onPress?.();
    });
    expect(screen.getByTestId("current-route")).toHaveTextContent("server");
    await screen.findByText("No hay canales visibles en este servidor.");
  });

  it("conserva el borrador si fallan guardado y recuperación, y lo reemplaza solo después de una recarga exitosa", async () => {
    context = makeReorderableContext();
    renderWithProviders({ name: "roles", server });

    fireEvent.click(await screen.findByRole("button", { name: "Reordenar" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir Soporte" }));
    const displayedOrder = () =>
      screen
        .getAllByRole("button", { name: /^Subir / })
        .map((button) => button.getAttribute("aria-label"));
    const draftOrder = displayedOrder();

    vi.mocked(serversApi.reorderRoles).mockRejectedValueOnce(
      new Error("network"),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar orden" }));
    });
    expect(
      await screen.findByText("No pudimos guardar el orden de roles."),
    ).toBeInTheDocument();

    vi.mocked(serversApi.getRoleManagementContext).mockRejectedValueOnce(
      new Error("network"),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Cargar orden actualizado" }),
      );
    });
    expect(
      await screen.findByText(
        "No pudimos cargar el orden actualizado. Tus cambios se conservaron. Intentá de nuevo.",
      ),
    ).toBeInTheDocument();
    expect(displayedOrder()).toEqual(draftOrder);
    expect(
      screen.getByText("Tenés cambios de orden sin guardar."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar orden" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Cargar orden actualizado" }),
    ).not.toHaveAttribute("aria-disabled", "true");

    // A retry must keep the draft visible until the new snapshot arrives.
    const recovery = deferred<RoleManagementContext>();
    vi.mocked(serversApi.getRoleManagementContext).mockReturnValueOnce(
      recovery.promise,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Cargar orden actualizado" }),
    );
    expect(displayedOrder()).toEqual(draftOrder);
    expect(
      screen.getByText("Tenés cambios de orden sin guardar."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cargar orden actualizado" }),
    ).toHaveAttribute("aria-disabled", "true");

    const byId = new Map(context.roles.map((role) => [role.id, role]));
    context.roles = ["mod", "members", "bot", "helper"].map((id, index) => ({
      ...byId.get(id)!,
      position: 3 - index,
    }));
    await act(async () => {
      recovery.resolve(structuredClone(context));
    });
    expect(displayedOrder()).toEqual([
      "Subir Moderadores",
      "Subir Miembros",
      "Subir Bot Protegido",
      "Subir Soporte",
    ]);
    expect(
      screen.queryByText("Tenés cambios de orden sin guardar."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Tus cambios se conservaron/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar orden" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Subir Bot Protegido" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(serversApi.reorderRoles).toHaveBeenCalledTimes(1);
  });

  it.each(["otro servidor", "IDs duplicados"])(
    "conserva dirty y el borrador si el contexto recuperado tiene %s",
    async (invalidContext) => {
      const original = makeReorderableContext();
      const fresh = structuredClone(original);
      if (invalidContext === "otro servidor") fresh.serverId = "server-b";
      else fresh.roles[1] = { ...fresh.roles[0]! };
      const { result } = renderHook(() =>
        useRoleOrder({
          serverId: server.id,
          context: original,
          isLoading: false,
          loadError: null,
          reload: async () => fresh,
          reorderRoles: vi.fn(),
          onSaved: vi.fn(),
        }),
      );
      act(() => result.current.start());
      act(() => result.current.move("helper", "up"));
      const draftIds = result.current.ids;
      expect(result.current.dirty).toBe(true);

      await act(async () => result.current.recover());

      expect(result.current.ids).toBe(draftIds);
      expect(result.current.base).toBe(original);
      expect(result.current.editing).toBe(true);
      expect(result.current.dirty).toBe(true);
      expect(result.current.error).toContain("Tus cambios se conservaron");
    },
  );

  it("detecta conflictos por cambio remoto y pérdida de autoridad durante la edición sin sobrescribir cambios", async () => {
    context = makeReorderableContext();
    renderWithProviders({ name: "roles", server });

    fireEvent.click(await screen.findByRole("button", { name: "Reordenar" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir Soporte" }));

    // Otro administrador cambia el orden remotamente antes de guardar.
    context.roles = [
      context.roles[1]!,
      context.roles[0]!,
      context.roles[2]!,
      context.roles[3]!,
    ].map((role, index) => ({ ...role, position: 3 - index }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar orden" }));
    });

    // Core detecta que la revisión cambió antes de hacer el PUT.
    expect(serversApi.reorderRoles).not.toHaveBeenCalled();
    expect(
      await screen.findByText(
        "La configuración cambió. Actualizá los roles antes de reintentar.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar orden" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Recuperar carga el estado actualizado.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Cargar orden actualizado" }),
      );
    });
    expect(
      screen.queryByText("Tenés cambios de orden sin guardar."),
    ).not.toBeInTheDocument();

    // Si ahora el actor pierde autoridad durante la edición (403 o reducción de reorderablePositions):
    fireEvent.click(screen.getByRole("button", { name: "Bajar Soporte" }));
    context.actor.reorderablePositions = [];
    context.roles.forEach((role) => {
      role.capabilities.canReorder = false;
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar orden" }));
    });
    expect(serversApi.reorderRoles).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Guardar orden" }),
    ).toHaveAttribute("aria-disabled", "true");
  });
});

describe("Etapa 2 — Asignación y quita de roles en MembersScreen", () => {
  it("consulta los roles de un miembro por membershipId, muestra asignados/no administrables y permite asignar y quitar roles", async () => {
    renderWithProviders({ name: "members", server });

    const brunoButton = await screen.findByRole("button", {
      name: "Acciones para Bruno",
    });
    fireEvent.click(brunoButton);

    const dialog = screen.getByRole("dialog");
    expect(serversApi.getMemberRoles).toHaveBeenCalledWith(
      server.id,
      OTHER_MEMBERSHIP_ID,
      expect.any(AbortSignal),
    );
    expect(serversApi.getMemberRoles).not.toHaveBeenCalledWith(
      server.id,
      OTHER_USER_ID,
      expect.anything(),
    );

    // Muestra rol asignado actual y razones de indisponibilidad de roles fuera de alcance/jerarquía.
    expect(
      await within(dialog).findByText("El rol está fuera de tu jerarquía"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "El rol contiene permisos que no podés administrar",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Asignar rol Admin" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("button", { name: "Asignar rol Auditor" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Asignar rol Moderador (evitando solicitudes duplicadas).
    const assignDeferred = deferred<void>();
    vi.mocked(serversApi.assignMemberRole).mockImplementationOnce(
      async (_serverId, membershipId, roleId) => {
        await assignDeferred.promise;
        const target = memberRolesByMembership[membershipId]!;
        const role = target.roles.find((item) => item.roleId === roleId)!;
        role.assigned = true;
        role.canAssign = false;
        role.assignUnavailableReason = "ROLE_ALREADY_ASSIGNED";
        role.canRemove = true;
        role.removeUnavailableReason = null;
      },
    );

    const assignModBtn = within(dialog).getByRole("button", {
      name: "Asignar rol Moderador",
    });
    fireEvent.click(assignModBtn);
    fireEvent.click(assignModBtn);
    expect(serversApi.assignMemberRole).toHaveBeenCalledTimes(1);
    expect(serversApi.assignMemberRole).toHaveBeenCalledWith(
      server.id,
      OTHER_MEMBERSHIP_ID,
      "mod",
      expect.any(AbortSignal),
    );

    await act(async () => {
      assignDeferred.resolve();
    });

    expect(
      await within(dialog).findByText("Rol asignado."),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Quitar rol Moderador" }),
    ).not.toHaveAttribute("aria-disabled", "true");

    // Quitar rol Miembro.
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Quitar rol Miembro" }),
      );
    });
    expect(serversApi.removeMemberRole).toHaveBeenCalledWith(
      server.id,
      OTHER_MEMBERSHIP_ID,
      "member",
      expect.any(AbortSignal),
    );
    expect(await within(dialog).findByText("Rol quitado.")).toBeInTheDocument();
  });

  it("muestra vista de solo lectura para un actor no autorizado", async () => {
    memberRolesByMembership[OTHER_MEMBERSHIP_ID] = {
      serverId: server.id,
      membershipId: OTHER_MEMBERSHIP_ID,
      roles: [
        {
          roleId: "mod",
          name: "Moderador",
          position: 1,
          assigned: true,
          canAssign: false,
          assignUnavailableReason: "ROLE_ALREADY_ASSIGNED",
          canRemove: false,
          removeUnavailableReason: "MISSING_MANAGE_ROLES_PERMISSION",
        },
      ],
    };

    renderWithProviders({ name: "members", server });
    fireEvent.click(
      await screen.findByRole("button", { name: "Acciones para Bruno" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(
        "No podés cambiar los roles de este miembro.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("No tenés permiso para gestionar roles"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Quitar rol Moderador" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("maneja errores de carga, errores de autorización y miembro que abandonó el servidor sin mostrar éxito falso", async () => {
    vi.mocked(serversApi.getMemberRoles).mockRejectedValueOnce(
      new Error("network"),
    );

    renderWithProviders({ name: "members", server });
    fireEvent.click(
      await screen.findByRole("button", { name: "Acciones para Bruno" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(
        "No pudimos cargar los roles del miembro.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Reintentar roles" }),
    );
    expect(
      await within(dialog).findByRole("button", {
        name: "Asignar rol Moderador",
      }),
    ).toBeInTheDocument();

    // Si el miembro abandonó el servidor (404 al asignar):
    vi.mocked(serversApi.assignMemberRole).mockRejectedValueOnce(
      new ApiError("not found", 404, null),
    );
    delete memberRolesByMembership[OTHER_MEMBERSHIP_ID];

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Asignar rol Moderador" }),
      );
    });

    expect(within(dialog).queryByText("Rol asignado.")).not.toBeInTheDocument();
    expect(
      await within(dialog).findByText(
        "El servidor o el rol ya no está disponible.",
      ),
    ).toBeInTheDocument();
  });

  it("permite autoadministración de roles sobre el propio miembro sin ofrecer MD ni transferencia y refresca permisos del servidor", async () => {
    const perms = renderHook(() => useServerPermissions(server.id), {
      wrapper: ({ children }) => (
        <AuthContext.Provider value={authValue}>
          {children}
        </AuthContext.Provider>
      ),
    });
    await act(async () => {});
    const initialCalls = vi.mocked(serversApi.getDefaultPermissions).mock.calls
      .length;

    renderWithProviders({ name: "members", server });
    fireEvent.click(
      await screen.findByRole("button", { name: "Acciones para Ana" }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).queryByRole("button", { name: "Mandar MD" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Transferir propiedad" }),
    ).not.toBeInTheDocument();

    const assignSelfMod = await within(dialog).findByRole("button", {
      name: "Asignar rol Moderador",
    });

    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue({
      serverId: server.id,
      permissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
      canManage: true,
    });

    await act(async () => {
      fireEvent.click(assignSelfMod);
    });

    expect(serversApi.assignMemberRole).toHaveBeenCalledWith(
      server.id,
      SELF_MEMBERSHIP_ID,
      "mod",
      expect.any(AbortSignal),
    );
    expect(
      vi.mocked(serversApi.getDefaultPermissions).mock.calls.length,
    ).toBeGreaterThan(initialCalls);
    expect(perms.result.current.permissions?.permissions).toContain(
      "SEND_MESSAGES",
    );
  });
});

describe("Etapa 3 — Rol predeterminado, eliminación y miembros por rol", () => {
  it("permite al owner establecer, reemplazar directamente y quitar el rol predeterminado reflejando la etiqueta en editor y listado", async () => {
    context.actor.isOwner = true;
    context.defaultRoleId = null;
    context.roles.forEach((role) => {
      role.capabilities.canEditPermissions = true;
      role.capabilities.requiredPermissions = [];
    });

    renderWithProviders({ name: "roles", server });

    // Ningún rol es predeterminado inicialmente.
    await screen.findByText("Miembros");
    expect(screen.queryByText("Predeterminado")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Miembros/ }));
    expect(screen.getByTestId("current-route")).toHaveTextContent(
      "role-editor:members",
    );
    expect(screen.queryByText("Predeterminado")).not.toBeInTheDocument();

    // Establecer Miembros como predeterminado.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Establecer como predeterminado" }),
      );
    });
    expect(
      await screen.findByText("Miembros es ahora el rol predeterminado"),
    ).toBeInTheDocument();
    expect(screen.getByText("Predeterminado")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Quitar como predeterminado" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Eliminar rol" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Volver al listado y elegir Gestores para reemplazar directamente el predeterminado.
    fireEvent.click(screen.getByRole("button", { name: "Volver a roles" }));
    expect(screen.getByText("Predeterminado")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Gestores/ }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Establecer como predeterminado" }),
      );
    });
    expect(context.defaultRoleId).toBe("managers");
    expect(
      await screen.findByText("Gestores es ahora el rol predeterminado"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Quitar como predeterminado" }),
    ).toBeInTheDocument();

    // Quitar el predeterminado dejando el servidor sin rol predeterminado.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Quitar como predeterminado" }),
      );
    });
    expect(context.defaultRoleId).toBeNull();
    expect(
      await screen.findByText("Gestores ya no es el rol predeterminado"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Predeterminado")).not.toBeInTheDocument();
    expect(
      vi
        .mocked(serversApi.setDefaultRole)
        .mock.calls.map((call) => call.slice(0, 2)),
    ).toEqual([
      [server.id, "members"],
      [server.id, "managers"],
      [server.id, null],
    ]);
  });

  it("permite a administradores no owner ver el estado predeterminado y auditar miembros de roles superiores sin poder modificar el predeterminado", async () => {
    context.actor.isOwner = false;
    context.actor.hasAdministratorRole = true;
    context.actor.hasManageRolesPermission = false;
    context.defaultRoleId = "managers";
    context.roles[0]!.capabilities.canEditPermissions = false;

    renderWithProviders({ name: "role-editor", server, roleId: "managers" });

    expect(await screen.findByText("Predeterminado")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /como predeterminado/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Eliminar rol" }),
    ).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));
    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("Total: 1")).toBeInTheDocument();

    // Un miembro común sin permisos administrativos no ve la pestaña Miembros ni ejecuta consultas.
    cleanup();
    vi.mocked(serversApi.listRoleMembers).mockClear();
    context.actor.isOwner = false;
    context.actor.hasAdministratorRole = false;
    context.actor.hasManageRolesPermission = false;

    renderWithProviders({ name: "role-editor", server, roleId: "managers" });
    await screen.findByText("Rol predeterminado");
    expect(
      screen.queryByRole("tab", { name: "Miembros" }),
    ).not.toBeInTheDocument();
    expect(serversApi.listRoleMembers).not.toHaveBeenCalled();
  });

  it("muestra errores al actualizar el rol predeterminado sin crear etiquetas ni éxito falso, y bloquea acciones mientras hay borradores pendientes", async () => {
    context.actor.isOwner = true;
    context.defaultRoleId = null;
    vi.mocked(serversApi.setDefaultRole).mockRejectedValueOnce(
      new ApiError("forbidden", 403, null),
    );

    renderWithProviders({ name: "role-editor", server, roleId: "members" });

    const setDefaultBtn = await screen.findByRole("button", {
      name: "Establecer como predeterminado",
    });
    await act(async () => {
      fireEvent.click(setDefaultBtn);
    });

    expect(
      await screen.findByText(
        "No podés hacer este cambio. El rol está protegido o tus permisos cambiaron.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Predeterminado")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/es ahora el rol predeterminado/),
    ).not.toBeInTheDocument();

    // Si hay cambios de permisos pendientes, se bloquean Establecer como predeterminado y Eliminar rol, y el borrador persiste al cambiar de pestaña.
    const sendSwitch = screen.getByRole("switch", { name: "Enviar mensajes" });
    fireEvent.click(sendSwitch);
    expect(sendSwitch).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Establecer como predeterminado" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Eliminar rol" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByText(
        "Guardá o cancelá los cambios pendientes antes de cambiar el predeterminado.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));
    expect(await screen.findByText("Ana")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Permisos" }));
    expect(
      screen.getByRole("switch", { name: "Enviar mensajes" }),
    ).toBeChecked();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("consulta el total con limit=1 al confirmar eliminación, permite cancelar sin DELETE, y al confirmar elimina una sola vez actualizando cachés y navegando al listado", async () => {
    context.actor.isOwner = true;
    context.defaultRoleId = null;
    vi.mocked(serversApi.listRoleMembers).mockResolvedValueOnce({
      data: [
        {
          membershipId: SELF_MEMBERSHIP_ID,
          userId: USER_ID,
          joinedAt: "2026-10-01T00:00:00.000Z",
        },
      ],
      nextCursor: "cursor-2",
      total: 32,
    });

    renderWithProviders({ name: "roles", server });
    const mentions = renderHook(() => useServerRoles(server.id));

    fireEvent.click(await screen.findByRole("button", { name: /Miembros/ }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar rol" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Eliminar rol «Miembros»"),
    ).toBeInTheDocument();
    expect(await within(dialog).findByText("32 miembros")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/no se puede deshacer/),
    ).toBeInTheDocument();
    expect(serversApi.listRoleMembers).toHaveBeenCalledWith(
      server.id,
      "members",
      undefined,
      expect.any(AbortSignal),
      1,
    );
    expect(serversApi.listRoleMembers).toHaveBeenCalledTimes(1);

    // No tiene botón de cierre por toque en el fondo (backdrop).
    expect(
      within(dialog).queryByRole("button", { name: "Cerrar menú" }),
    ).not.toBeInTheDocument();

    // Cancelar cierra el diálogo sin llamar a deleteRole.
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(serversApi.deleteRole).not.toHaveBeenCalled();

    // Volver a abrir y confirmar eliminación bloqueando duplicados.
    const deleteDeferred = deferred<void>();
    vi.mocked(serversApi.deleteRole).mockImplementationOnce(
      async (_serverId, id) => {
        await deleteDeferred.promise;
        context.roles = context.roles
          .filter((role) => role.id !== id)
          .map((role, index, all) => ({
            ...role,
            position: all.length - index - 1,
          }));
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "Eliminar rol" }));
    const confirmDialog = await screen.findByRole("dialog");
    await within(confirmDialog).findByText("1 miembro");

    const confirmBtn = within(confirmDialog).getByRole("button", {
      name: "Eliminar rol",
    });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(serversApi.deleteRole).toHaveBeenCalledTimes(1);
    expect(
      within(confirmDialog).getByRole("button", { name: "Cancelar" }),
    ).toHaveAttribute("aria-disabled", "true");

    await act(async () => {
      deleteDeferred.resolve();
    });

    expect(screen.getByTestId("current-route")).toHaveTextContent("roles");
    expect(await screen.findByText("Rol eliminado")).toBeInTheDocument();
    expect(
      mentions.result.current.roles.some((role) => role.id === "members"),
    ).toBe(false);
    expect(screen.getByText("Gestores")).toBeInTheDocument();
    expect(screen.getByText("Privilegiado")).toBeInTheDocument();
  });

  it.each([403, 404, 409])(
    "maneja error %s al eliminar un rol y refresca el contexto sin mostrar éxito",
    async (status) => {
      context.actor.isOwner = true;
      context.defaultRoleId = null;
      vi.mocked(serversApi.deleteRole).mockImplementationOnce(
        async (_serverId, id) => {
          if (status === 404) {
            context.roles = context.roles.filter((role) => role.id !== id);
          }
          if (status === 409) {
            context.defaultRoleId = id;
          }
          throw new ApiError(
            "backend detail",
            status,
            status === 409 ? { code: "DEFAULT_ROLE_CANNOT_BE_DELETED" } : null,
          );
        },
      );

      renderWithProviders({ name: "roles", server });
      fireEvent.click(await screen.findByRole("button", { name: /Miembros/ }));
      fireEvent.click(screen.getByRole("button", { name: "Eliminar rol" }));

      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByText("1 miembro");

      await act(async () => {
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Eliminar rol" }),
        );
      });

      expect(
        await screen.findByText(
          status === 409
            ? /Este rol es el predeterminado/
            : status === 404
              ? /El servidor o el rol ya no está disponible/
              : /No podés hacer este cambio/,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText("Rol eliminado")).not.toBeInTheDocument();
    },
  );

  it("pagina miembros del rol, resuelve perfiles con avatar o fallback, recupera errores, ignora cargas obsoletas al cambiar de rol y preserva páginas entre pestañas", async () => {
    vi.mocked(serversApi.listRoleMembers)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        data: [
          {
            membershipId: SELF_MEMBERSHIP_ID,
            userId: USER_ID,
            joinedAt: "2026-10-01T00:00:00.000Z",
          },
        ],
        nextCursor: "cursor-page-2",
        total: 2,
      })
      .mockResolvedValueOnce({
        data: [
          {
            membershipId: "m-missing",
            userId: "u-missing",
            joinedAt: "2026-10-02T00:00:00.000Z",
          },
        ],
        nextCursor: null,
        total: 2,
      });

    vi.mocked(usersApi.getByIds)
      .mockResolvedValueOnce([
        {
          id: USER_ID,
          name: "Ana",
          avatar_url: "https://example.invalid/ana.png",
        },
      ])
      .mockRejectedValueOnce(new Error("Users service down"));

    renderWithProviders({ name: "roles", server });
    fireEvent.click(await screen.findByRole("button", { name: /Miembros/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));

    // Error inicial recuperable.
    expect(
      await screen.findByText(
        "No pudimos cargar los miembros del rol. Intentá de nuevo.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Reintentar miembros" }),
    );

    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("Total: 2")).toBeInTheDocument();
    expect(
      screen.getByLabelText("Miembros de Miembros").querySelector("img"),
    ).toHaveAttribute("src", "https://example.invalid/ana.png");

    // Pestaña solo lectura: no ofrece controles de asignar o quitar.
    expect(
      within(screen.getByLabelText("Miembros de Miembros")).queryByRole(
        "button",
        { name: /Asignar|Quitar/ },
      ),
    ).not.toBeInTheDocument();

    // Cargar más muestra el segundo miembro con fallback cuando falla Users.
    fireEvent.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(await screen.findByText("Usuario u-missing")).toBeInTheDocument();
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cargar más" }),
    ).not.toBeInTheDocument();

    // Cambiar a Permisos y volver a Miembros conserva las páginas cargadas sin repetir queries.
    const callsBeforeSwitch = vi.mocked(serversApi.listRoleMembers).mock.calls
      .length;
    fireEvent.click(screen.getByRole("tab", { name: "Permisos" }));
    expect(screen.queryByText("Usuario u-missing")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("Usuario u-missing")).toBeInTheDocument();
    expect(vi.mocked(serversApi.listRoleMembers).mock.calls.length).toBe(
      callsBeforeSwitch,
    );

    // Cambio de rol durante una carga pendiente ignora la respuesta obsoleta y muestra lista vacía del nuevo rol.
    const slowRoleMembers = deferred<{
      data: ServerMember[];
      nextCursor: string | null;
      total: number;
    }>();
    vi.mocked(serversApi.listRoleMembers).mockReturnValueOnce(
      slowRoleMembers.promise,
    );
    fireEvent.click(screen.getByRole("button", { name: "Volver a roles" }));
    fireEvent.click(screen.getByRole("button", { name: /Privilegiado/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));
    expect(screen.getByText("Cargando miembros...")).toBeInTheDocument();

    vi.mocked(serversApi.listRoleMembers).mockResolvedValueOnce({
      data: [],
      nextCursor: null,
      total: 0,
    });
    fireEvent.click(screen.getByRole("button", { name: "Volver a roles" }));
    fireEvent.click(screen.getByRole("button", { name: /Gestores/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Miembros" }));

    await act(async () => {
      slowRoleMembers.resolve({
        data: [
          {
            membershipId: OTHER_MEMBERSHIP_ID,
            userId: OTHER_USER_ID,
            joinedAt: "2026-10-02T00:00:00.000Z",
          },
        ],
        nextCursor: null,
        total: 1,
      });
    });

    expect(
      await screen.findByText("Este rol no tiene miembros asignados."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Bruno")).not.toBeInTheDocument();
  });
});
