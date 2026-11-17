import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  MembershipEventsContext,
  UnreadContext,
  clearServerPermissionsCache,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  memberTimeoutLabel,
  serversApi,
  storeSession,
  timeoutUntilPhrase,
  usersApi,
} from "@discordia/core";
import type {
  AuthContextValue,
  MembershipEventListeners,
  ServerMember,
  ServerRole,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { NavigationProvider } from "../src/navigation";
import { MembersScreen } from "../src/screens/MembersScreen";

const mocks = vi.hoisted(() => ({ alert: vi.fn() }));

vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
  BackHandler: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({ status: "idle", activeChannel: null }),
}));

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PEER_ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATOR = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PLAIN = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TOP = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const NAMES: Record<string, string> = {
  [OWNER]: "Luna",
  [ADMIN]: "Mateo",
  [PEER_ADMIN]: "Paz",
  [CREATOR]: "Sofi",
  [PLAIN]: "Ale",
  [TOP]: "Tomi",
};

const server: ServerSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Night Coders",
  ownerId: OWNER,
  iconUrl: null,
};

const role = (id: string, position: number, permissions: string[]): ServerRole => ({
  id,
  serverId: server.id,
  name: id.toUpperCase(),
  position,
  permissions,
  createdAt: "",
  updatedAt: "",
});
// Del más alto al más bajo, como lo devuelve servers.
const roles = [
  role("top", 3, ["SEND_MESSAGES"]),
  role("admin", 2, ["ADMINISTRATOR"]),
  role("creadores", 1, ["SEND_MESSAGES"]),
];
const roleMembers: Record<string, string[]> = {
  top: ["m-tomi"],
  admin: ["m-mateo", "m-paz"],
  creadores: ["m-sofi"],
};

const member = (membershipId: string, userId: string, timedOutUntil: string | null = null): ServerMember => ({
  membershipId,
  userId,
  joinedAt: "2026-10-01T00:00:00.000Z",
  timedOutUntil,
});
const future = () => new Date(Date.now() + 10 * 60_000).toISOString();
let members: ServerMember[] = [];
const membershipListeners = new Set<MembershipEventListeners>();

const authFor = (userId: string): AuthContextValue => ({
  user: { id: userId, name: NAMES[userId], email: "x@test.local", role: "user", created_at: "" },
  accessToken: "test-token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
});

const unreadValue = {
  isChannelUnread: () => false,
  unreadServerIds: new Set(),
  unreadByServer: [],
  channelMentionCount: () => 0,
  serverMentionCount: () => 0,
  directUnreadCount: () => 0,
  markChannelRead: vi.fn(),
  markDirectRead: vi.fn(),
  markAllRead: vi.fn(async () => undefined),
} as unknown as UnreadContextValue;

function renderAs(userId: string) {
  storeSession({
    user: authFor(userId).user!,
    access_token: "test-token",
    refresh_token: "test-refresh",
    expires_in: 3600,
  });
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    permissions: [],
    canManage: userId === OWNER || userId === ADMIN || userId === PEER_ADMIN,
  } as never);
  return render(
    <NavigationProvider>
      <AuthContext.Provider value={authFor(userId)}>
        <MembershipEventsContext.Provider
          value={{
            subscribe: (listeners) => {
              membershipListeners.add(listeners);
              return () => membershipListeners.delete(listeners);
            },
          }}
        >
          <UnreadContext.Provider value={unreadValue}>
            <MembersScreen server={server} />
          </UnreadContext.Provider>
        </MembershipEventsContext.Provider>
      </AuthContext.Provider>
    </NavigationProvider>,
  );
}

/** Abre la hoja de acciones del miembro y devuelve los nombres de sus botones. */
async function actionsFor(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Acciones para ${name}` }));
  const sheet = screen.getByRole("dialog");
  const labels = within(sheet)
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
  fireEvent.click(within(sheet).getByRole("button", { name: "Cancelar" }));
  return labels;
}

beforeEach(() => {
  configureDiscordia({
    apiUrl: "https://example.invalid",
    messagingUrl: "https://example.invalid",
    storage: createMemoryStorage(),
  });
  clearServerRolesCache();
  clearServerPermissionsCache();
  clearUserProfilesCache();
  mocks.alert.mockReset();
  members = [
    member("m-luna", OWNER),
    member("m-mateo", ADMIN),
    member("m-paz", PEER_ADMIN),
    member("m-sofi", CREATOR),
    member("m-ale", PLAIN),
    member("m-tomi", TOP),
  ];
  vi.spyOn(serversApi, "listMembers").mockImplementation(async () => ({
    data: structuredClone(members),
    nextCursor: null,
  }));
  vi.spyOn(serversApi, "listRoles").mockResolvedValue({ data: structuredClone(roles) });
  vi.spyOn(serversApi, "listRoleMembers").mockImplementation(async (_serverId, roleId) => {
    const data = members.filter((item) => roleMembers[roleId]?.includes(item.membershipId));
    return { data, nextCursor: null, total: data.length };
  });
  vi.spyOn(usersApi, "getByIds").mockResolvedValue(
    Object.entries(NAMES).map(([id, name]) => ({ id, name, avatar_url: null })),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  membershipListeners.clear();
});

const waitForRoles = () => waitFor(() => expect(screen.getByText("CREADORES")).toBeInTheDocument());

describe("Aislar temporalmente: condiciones del menú (las mismas que web, desde core)", () => {
  it("el owner aísla a cualquiera con rol menor o sin rol, nunca a sí mismo ni a un ADMINISTRATOR", async () => {
    renderAs(OWNER);
    await waitForRoles();
    expect(await actionsFor("Ale")).toContain("Aislar temporalmente");
    expect(await actionsFor("Tomi")).toContain("Aislar temporalmente"); // rol alto, pero no admin
    expect(await actionsFor("Mateo")).not.toContain("Aislar temporalmente"); // ADMINISTRATOR
    expect(await actionsFor("Luna")).not.toContain("Aislar temporalmente"); // uno mismo
  });

  it("un administrador solo sobre roles estrictamente menores; nunca al owner ni a otro admin igual", async () => {
    renderAs(ADMIN);
    await waitForRoles();
    expect(await actionsFor("Sofi")).toContain("Aislar temporalmente");
    expect(await actionsFor("Ale")).toContain("Aislar temporalmente");
    expect(await actionsFor("Tomi")).not.toContain("Aislar temporalmente"); // rol mayor
    expect(await actionsFor("Paz")).not.toContain("Aislar temporalmente"); // mismo nivel
    expect(await actionsFor("Luna")).not.toContain("Aislar temporalmente"); // owner
  });

  it("quien no modera no ve ninguna opción de aislamiento", async () => {
    renderAs(PLAIN);
    await waitForRoles();
    const labels = await actionsFor("Sofi");
    expect(labels).not.toContain("Aislar temporalmente");
    expect(labels).not.toContain("Quitar aislamiento");
  });

  it("ya aislado: 'Cambiar aislamiento', 'Quitar aislamiento' y la marca 'Aislado hasta …' en la fila", async () => {
    const until = future();
    members = members.map((item) => (item.userId === PLAIN ? { ...item, timedOutUntil: until } : item));
    renderAs(OWNER);
    await waitForRoles();
    expect(screen.getByLabelText(memberTimeoutLabel(until))).toBeInTheDocument();
    expect(screen.getByText(memberTimeoutLabel(until))).toBeInTheDocument();
    const labels = await actionsFor("Ale");
    expect(labels).toContain("Cambiar aislamiento");
    expect(labels).toContain("Quitar aislamiento");
    expect(labels).not.toContain("Aislar temporalmente");
  });

  it("un aislamiento vencido no muestra marca ni 'Quitar aislamiento'", async () => {
    members = members.map((item) =>
      item.userId === PLAIN ? { ...item, timedOutUntil: new Date(Date.now() - 1000).toISOString() } : item,
    );
    renderAs(OWNER);
    await waitForRoles();
    expect(screen.queryByText(/^Aislado hasta/)).toBeNull();
    const labels = await actionsFor("Ale");
    expect(labels).toContain("Aislar temporalmente");
    expect(labels).not.toContain("Quitar aislamiento");
  });

  it("member.timeout.changed del servidor recarga la lista (el evento es solo un aviso)", async () => {
    renderAs(OWNER);
    await waitForRoles();
    const calls = vi.mocked(serversApi.listMembers).mock.calls.length;
    const until = future();
    members = members.map((item) => (item.userId === PLAIN ? { ...item, timedOutUntil: until } : item));
    membershipListeners.forEach((listeners) =>
      listeners.onMemberTimeoutChanged?.({ serverId: server.id, userId: PLAIN }),
    );
    expect(await screen.findByText(memberTimeoutLabel(until))).toBeInTheDocument();
    expect(vi.mocked(serversApi.listMembers).mock.calls.length).toBeGreaterThan(calls);
  });
});

describe("Hoja de aislar y de quitar aislamiento", () => {
  const openTimeout = async (name: string, label: string) => {
    fireEvent.click(await screen.findByRole("button", { name: `Acciones para ${name}` }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label }));
  };

  it("ofrece las 6 duraciones, manda la elegida con el motivo y avisa con la hora", async () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const timeout = vi.spyOn(serversApi, "timeoutMember").mockResolvedValue({ userId: PLAIN, until });
    renderAs(OWNER);
    await waitForRoles();
    await openTimeout("Ale", "Aislar temporalmente");

    expect(screen.getByText("Aislar temporalmente a Ale")).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual([
      "60 segundos",
      "5 minutos",
      "10 minutos",
      "1 hora",
      "1 día",
      "1 semana",
    ]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "1 hora" }));
    expect(screen.getByRole("radio", { name: "1 hora" })).toHaveAttribute("aria-checked", "true");
    fireEvent.change(screen.getByLabelText("Motivo del aislamiento"), { target: { value: "  flood " } });
    fireEvent.click(screen.getByRole("button", { name: "Aislar" }));

    await waitFor(() =>
      expect(timeout).toHaveBeenCalledWith(server.id, "m-ale", { durationSeconds: 3600, reason: "flood" }),
    );
    await waitFor(() =>
      expect(mocks.alert).toHaveBeenCalledWith("Miembro aislado", `Ale quedó aislado ${timeoutUntilPhrase(until)}.`),
    );
  });

  it("ya aislado: título 'Cambiar aislamiento de', la línea con la hora actual y el botón 'Cambiar'", async () => {
    const current = future();
    members = members.map((item) => (item.userId === PLAIN ? { ...item, timedOutUntil: current } : item));
    const timeout = vi
      .spyOn(serversApi, "timeoutMember")
      .mockResolvedValue({ userId: PLAIN, until: future() });
    renderAs(OWNER);
    await waitForRoles();
    await openTimeout("Ale", "Cambiar aislamiento");

    expect(screen.getByText("Cambiar aislamiento de Ale")).toBeInTheDocument();
    expect(
      screen.getByText(
        `Ahora está aislado ${timeoutUntilPhrase(current)}. La nueva duración reemplaza a la actual y empieza a contar desde ahora.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aislar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    await waitFor(() =>
      expect(timeout).toHaveBeenCalledWith(server.id, "m-ale", { durationSeconds: 60, reason: null }),
    );
  });

  it("muestra el error del servidor con los textos de core y no cierra la hoja", async () => {
    vi.spyOn(serversApi, "timeoutMember").mockRejectedValue(
      new ApiError("x", 409, { detail: "x", code: "ADMINISTRATOR_CANNOT_BE_TIMED_OUT" }),
    );
    renderAs(OWNER);
    await waitForRoles();
    await openTimeout("Ale", "Aislar temporalmente");
    fireEvent.click(screen.getByRole("button", { name: "Aislar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se puede aislar a un administrador.");
    expect(screen.getByText("Aislar temporalmente a Ale")).toBeInTheDocument();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("quitar aislamiento confirma y levanta por membershipId (CA3)", async () => {
    members = members.map((item) => (item.userId === PLAIN ? { ...item, timedOutUntil: future() } : item));
    const lift = vi.spyOn(serversApi, "liftMemberTimeout").mockResolvedValue(undefined);
    renderAs(OWNER);
    await waitForRoles();
    await openTimeout("Ale", "Quitar aislamiento");
    expect(screen.getByText("Quitar el aislamiento de Ale")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar aislamiento" }));
    await waitFor(() => expect(lift).toHaveBeenCalledWith(server.id, "m-ale"));
    await waitFor(() =>
      expect(mocks.alert).toHaveBeenCalledWith("Aislamiento quitado", "Ale ya puede volver a escribir y hablar."),
    );
  });
});
