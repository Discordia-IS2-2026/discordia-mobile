import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  UnreadContext,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  serversApi,
  storeSession,
  usersApi,
} from "@discordia/core";
import type {
  AuthContextValue,
  MemberRolesContext,
  ServerMember,
  ServerRole,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { NavigationProvider } from "../src/navigation";
import { MembersScreen } from "../src/screens/MembersScreen";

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

const OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MATEO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SOFI_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ALE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const NICO_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const server: ServerSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Night Coders",
  ownerId: OWNER_ID,
  iconUrl: null,
};

const authValue: AuthContextValue = {
  user: {
    id: OWNER_ID,
    name: "Luna",
    email: "luna@test.local",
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

const roles: ServerRole[] = [
  {
    id: "role-admin",
    serverId: server.id,
    name: "ADMIN",
    position: 2,
    permissions: ["ADMINISTRATOR"],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
  {
    id: "role-creadores",
    serverId: server.id,
    name: "CREADORES",
    position: 1,
    permissions: ["SEND_MESSAGES"],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
  {
    id: "role-comunidad",
    serverId: server.id,
    name: "COMUNIDAD",
    position: 0,
    permissions: ["VIEW_CHANNEL"],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
];

function member(membershipId: string, userId: string, joinedAt: string): ServerMember {
  return { membershipId, userId, joinedAt };
}

const members: ServerMember[] = [
  member("m-luna", OWNER_ID, "2026-10-01T00:00:00.000Z"),
  member("m-mateo", MATEO_ID, "2026-10-02T00:00:00.000Z"),
  member("m-sofi", SOFI_ID, "2026-10-03T00:00:00.000Z"),
  member("m-ale", ALE_ID, "2026-10-04T00:00:00.000Z"),
  member("m-nico", NICO_ID, "2026-10-05T00:00:00.000Z"),
];

const byMembership = new Map(members.map((item) => [item.membershipId, item]));

function memberRoles(membershipId: string, roleIds: string[]): MemberRolesContext {
  return {
    serverId: server.id,
    membershipId,
    roles: roles.map((role) => ({
      roleId: role.id,
      name: role.name,
      position: role.position,
      assigned: roleIds.includes(role.id),
      canAssign: false,
      assignUnavailableReason: null,
      canRemove: false,
      removeUnavailableReason: null,
    })),
  };
}

function renderScreen() {
  return render(
    <NavigationProvider>
      <AuthContext.Provider value={authValue}>
        <UnreadContext.Provider value={unreadValue}>
          <MembersScreen server={server} />
        </UnreadContext.Provider>
      </AuthContext.Provider>
    </NavigationProvider>,
  );
}

function sectionLabels() {
  return screen
    .getAllByText(/^(ADMIN|CREADORES|COMUNIDAD|MIEMBROS)$/)
    .map((node) => node.textContent);
}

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
  clearUserProfilesCache();

  vi.spyOn(serversApi, "listMembers").mockResolvedValue({
    data: structuredClone(members),
    nextCursor: null,
  });
  vi.spyOn(serversApi, "listRoles").mockResolvedValue({
    data: structuredClone(roles),
  });
  vi.spyOn(serversApi, "getMemberRoles").mockRejectedValue(
    new ApiError("no debería consultarse", 500, null),
  );
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: OWNER_ID, name: "Luna", avatar_url: null },
    { id: MATEO_ID, name: "Mateo", avatar_url: null },
    { id: SOFI_ID, name: "Sofi", avatar_url: null },
    { id: ALE_ID, name: "Ale", avatar_url: null },
    { id: NICO_ID, name: "Nico", avatar_url: null },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Miembros — secciones por rol", () => {
  it("agrupa por el rol de mayor jerarquía en orden descendente y deja el resto en MIEMBROS", async () => {
    const assigned: Record<string, ServerMember[]> = {
      "role-admin": [byMembership.get("m-luna")!],
      "role-creadores": [byMembership.get("m-mateo")!, byMembership.get("m-sofi")!],
      "role-comunidad": [byMembership.get("m-nico")!],
    };
    vi.spyOn(serversApi, "listRoleMembers").mockImplementation(
      async (_serverId, roleId) => {
        const data = structuredClone(assigned[roleId] ?? []);
        return { data, nextCursor: null, total: data.length };
      },
    );

    renderScreen();

    await waitFor(() => expect(screen.getByText("CREADORES")).toBeInTheDocument());
    expect(sectionLabels()).toEqual(["ADMIN", "CREADORES", "COMUNIDAD", "MIEMBROS"]);
    expect(screen.getByText("5 conectados")).toBeInTheDocument();
    // ADMIN 1, COMUNIDAD 1 y MIEMBROS 1 (Ale) comparten el mismo conteo.
    expect(screen.getAllByText("— 1")).toHaveLength(3);
    expect(screen.getByText("— 2")).toBeInTheDocument();
    // Un miembro sin rol no se pierde: queda en la sección final.
    expect(screen.getByLabelText("Acciones para Ale")).toBeInTheDocument();
    expect(serversApi.getMemberRoles).not.toHaveBeenCalled();
  });

  it("si no puede listar por rol, clasifica con los roles de cada miembro", async () => {
    vi.spyOn(serversApi, "listRoleMembers").mockRejectedValue(
      new ApiError("forbidden", 403, null),
    );
    const assignedByMembership: Record<string, string[]> = {
      "m-luna": ["role-admin"],
      "m-mateo": ["role-creadores"],
      "m-sofi": ["role-creadores"],
      "m-nico": ["role-comunidad"],
    };
    vi.spyOn(serversApi, "getMemberRoles").mockImplementation(
      async (_serverId, membershipId) =>
        memberRoles(membershipId, assignedByMembership[membershipId] ?? []),
    );

    renderScreen();

    await waitFor(() => expect(screen.getByText("CREADORES")).toBeInTheDocument());
    expect(sectionLabels()).toEqual(["ADMIN", "CREADORES", "COMUNIDAD", "MIEMBROS"]);
    expect(screen.getAllByText("— 1")).toHaveLength(3);
    expect(screen.getByText("— 2")).toBeInTheDocument();
    expect(serversApi.getMemberRoles).toHaveBeenCalledTimes(members.length);
  });

  it("sin roles configurados mantiene una única sección MIEMBROS", async () => {
    vi.mocked(serversApi.listRoles).mockResolvedValue({ data: [] });
    const listRoleMembers = vi.spyOn(serversApi, "listRoleMembers");

    renderScreen();

    await waitFor(() => expect(screen.getByText("MIEMBROS")).toBeInTheDocument());
    expect(sectionLabels()).toEqual(["MIEMBROS"]);
    expect(screen.getByText("— 5")).toBeInTheDocument();
    expect(listRoleMembers).not.toHaveBeenCalled();
    expect(serversApi.getMemberRoles).not.toHaveBeenCalled();
  });
});

describe("Miembros — estado personalizado", () => {
  it("muestra el estado personalizado junto al nombre del miembro (CA1)", async () => {
    vi.mocked(usersApi.getByIds).mockResolvedValue([
      { id: OWNER_ID, name: "Luna", avatar_url: null },
      {
        id: MATEO_ID,
        name: "Mateo",
        avatar_url: null,
        custom_status: "Programando el TP",
        custom_status_emoji: "💻",
      },
      { id: SOFI_ID, name: "Sofi", avatar_url: null },
      { id: ALE_ID, name: "Ale", avatar_url: null },
      { id: NICO_ID, name: "Nico", avatar_url: null },
    ]);

    renderScreen();

    expect(await screen.findByText("💻 Programando el TP")).toBeInTheDocument();
  });

  it("muestra un estado solo con emoji (CA1)", async () => {
    vi.mocked(usersApi.getByIds).mockResolvedValue([
      { id: OWNER_ID, name: "Luna", avatar_url: null },
      {
        id: MATEO_ID,
        name: "Mateo",
        avatar_url: null,
        custom_status: null,
        custom_status_emoji: "🔥",
      },
      { id: SOFI_ID, name: "Sofi", avatar_url: null },
      { id: ALE_ID, name: "Ale", avatar_url: null },
      { id: NICO_ID, name: "Nico", avatar_url: null },
    ]);

    renderScreen();

    expect(await screen.findByText("🔥")).toBeInTheDocument();
  });

  it("no muestra estado personalizado cuando el miembro no configuró uno (CA2)", async () => {
    renderScreen();

    await waitFor(() => expect(screen.getByText("Mateo")).toBeInTheDocument());
    expect(screen.queryByText("Programando el TP")).not.toBeInTheDocument();
  });
});
