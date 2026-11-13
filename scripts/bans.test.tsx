import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type * as Core from "@discordia/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  AuthContext,
  billingApi,
  clearServerPermissionsCache,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  invitesApi,
  serversApi,
  storeSession,
  UnreadContext,
  usersApi,
} from "@discordia/core";
import type {
  AuthContextValue,
  MembershipEventListeners,
  ServerBan,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { Alert, setAppState } from "./nativeTestHost";
import { bannedNotice, getJoinErrorMessage } from "../src/bans";
import { MembershipRevocationWatcher } from "../src/MembershipRevocationWatcher";
import { NavigationProvider, routeServerId, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { BansScreen } from "../src/screens/BansScreen";
import { HomeScreen } from "../src/screens/HomeScreen";
import { MembersScreen } from "../src/screens/MembersScreen";
import { ServersProvider } from "../src/servers";
import { VoiceContext } from "../src/voice/VoiceContext";
import type { VoiceContextValue } from "../src/voice/VoiceContext";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// El bloqueo de MDs tiene sus propios tests; acá solo estorba con sus requests.
vi.mock("../src/components/DirectBlockControl", () => ({
  DirectBlockControl: () => null,
}));
// Los roles del miembro tienen sus propios tests (roles.test.tsx).
vi.mock("../src/components/roles/MemberRolesPanel", () => ({
  MemberRolesPanel: () => null,
}));

/**
 * useMembershipEvents real necesita el socket de UnreadProvider. Acá cada pantalla
 * registra sus listeners y el test emite los eventos a mano.
 */
const membershipListeners = new Set<{ current: MembershipEventListeners }>();
vi.mock("@discordia/core", async (importOriginal) => ({
  ...(await importOriginal<typeof Core>()),
  useMembershipEvents: (listeners: MembershipEventListeners) => {
    const ref = useRef(listeners);
    ref.current = listeners;
    useEffect(() => {
      membershipListeners.add(ref);
      return () => {
        membershipListeners.delete(ref);
      };
    }, []);
  },
}));
const emit = (notify: (listeners: MembershipEventListeners) => void) =>
  act(() => membershipListeners.forEach((ref) => notify(ref.current)));

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

const authFor = (id: string): AuthContextValue => ({
  user: {
    id,
    name: "Yo",
    email: "yo@test.local",
    role: "user",
    created_at: "2026-01-01T00:00:00.000Z",
  },
  accessToken: "token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
});

const server: ServerSummary = {
  id: "server-1",
  name: "Alpha",
  iconUrl: null,
  ownerId: OWNER,
};

const member = (userId: string) => ({
  membershipId: `membership-${userId}`,
  userId,
  joinedAt: "2026-10-01T00:00:00.000Z",
});

const ban = (
  userId: string,
  overrides: Partial<ServerBan> = {},
): ServerBan => ({
  id: `ban-${userId}`,
  serverId: server.id,
  userId,
  bannedBy: OWNER,
  reason: null,
  createdAt: "2026-10-20T12:00:00.000Z",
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

const voice = (
  overrides: Partial<VoiceContextValue> = {},
): VoiceContextValue => ({
  status: "idle",
  activeChannel: null,
  isMuted: false,
  liveMuted: {},
  speaking: {},
  error: null,
  micError: null,
  join: vi.fn(async () => undefined),
  leave: vi.fn(async () => undefined),
  toggleMute: vi.fn(async () => undefined),
  dismissError: vi.fn(),
  ...overrides,
});

/** Pantallas reales de vetos; los demás destinos solo muestran a dónde se fue. */
function Router({ initial }: { initial: Route }) {
  const { route, go } = useNav();
  useEffect(() => go(initial), [go, initial]);
  switch (route.name) {
    case "members":
      return <MembersScreen server={route.server} />;
    case "bans":
      return <BansScreen server={route.server} />;
    case "home":
      return <p>inicio</p>;
    case "server":
      return <p>{`servidor ${route.server.name}`}</p>;
    default:
      return <p>{route.name}</p>;
  }
}

function renderApp(
  initial: Route,
  {
    userId = OWNER,
    voiceValue = voice(),
    extra,
  }: {
    userId?: string;
    voiceValue?: VoiceContextValue;
    extra?: ReactNode;
  } = {},
) {
  return render(
    <AuthContext.Provider value={authFor(userId)}>
      <NavigationProvider>
        <ServersProvider>
          <UnreadContext.Provider value={unreadValue()}>
            <VoiceContext.Provider value={voiceValue}>
              <MembershipRevocationWatcher />
              {extra ?? <Router initial={initial} />}
            </VoiceContext.Provider>
          </UnreadContext.Provider>
        </ServersProvider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}

let alert: ReturnType<typeof vi.spyOn>;

/** canManage de GET /servers/:id/permissions: owner o rol con ADMINISTRATOR. */
const permissionsFor = (canManage: boolean) => ({
  serverId: server.id,
  permissions: [],
  canManage,
  actorPermissions: canManage ? ["ADMINISTRATOR"] : [],
});

beforeEach(() => {
  configureDiscordia({
    apiUrl: "https://example.invalid",
    messagingUrl: "https://example.invalid",
    storage: createMemoryStorage(),
  });
  storeSession({
    user: authFor(MEMBER).user!,
    access_token: "test-token",
    refresh_token: "test-refresh",
    expires_in: 3600,
  });
  clearServerRolesCache();
  clearUserProfilesCache();
  clearServerPermissionsCache();
  vi.spyOn(serversApi, "list").mockResolvedValue([server]);
  // La sección por rol no es el objeto de estos tests: sin roles, todos caen en MIEMBROS.
  vi.spyOn(serversApi, "listRoles").mockResolvedValue({ data: [] });
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue(
    permissionsFor(false) as never,
  );
  alert = vi.spyOn(Alert, "alert");
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: OWNER, name: "Olga", avatar_url: null },
    { id: MEMBER, name: "Mario", avatar_url: null },
    { id: OTHER, name: "Nadia", avatar_url: null },
  ]);
  vi.spyOn(serversApi, "listMembers").mockResolvedValue({
    data: [member(OWNER), member(MEMBER)],
    nextCursor: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  membershipListeners.clear();
  clearUserProfilesCache();
  clearServerRolesCache();
});

const openMemberActions = async (name: string) => {
  fireEvent.click(
    await screen.findByRole("button", { name: `Acciones para ${name}` }),
  );
  return screen.getByRole("dialog");
};

describe("Vetar desde la lista de miembros", () => {
  it("expulsa por membershipId solo después de confirmar y actualiza la lista sin banear", async () => {
    const kick = vi
      .spyOn(serversApi, "kickMember")
      .mockImplementation(async () => {
        vi.mocked(serversApi.listMembers).mockResolvedValue({
          data: [member(OWNER)],
          nextCursor: null,
        });
      });
    const ban = vi.spyOn(serversApi, "banMember");
    renderApp({ name: "members", server });
    const menu = await openMemberActions("Mario");
    fireEvent.click(
      within(menu).getByRole("button", { name: "Expulsar del servidor" }),
    );
    expect(
      screen.getByText(/Podrá volver a unirse con una invitación nueva/),
    ).toBeVisible();
    expect(kick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(kick).not.toHaveBeenCalled();
    fireEvent.click(
      within(await openMemberActions("Mario")).getByRole("button", {
        name: "Expulsar del servidor",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar expulsión" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Acciones para Mario" }),
      ).not.toBeInTheDocument(),
    );
    expect(kick).toHaveBeenCalledExactlyOnceWith(
      server.id,
      member(MEMBER).membershipId,
    );
    expect(ban).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "Kick no se ofrece sobre uno mismo ni el owner (admin=%s)",
    async (admin) => {
      vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue(
        permissionsFor(admin),
      );
      renderApp({ name: "members", server }, { userId: MEMBER });
      const owner = await openMemberActions("Olga");
      expect(
        within(owner).queryByRole("button", { name: "Expulsar del servidor" }),
      ).not.toBeInTheDocument();
      fireEvent.click(within(owner).getByRole("button", { name: "Cancelar" }));
      const self = await openMemberActions("Mario");
      expect(
        within(self).queryByRole("button", { name: "Expulsar del servidor" }),
      ).not.toBeInTheDocument();
    },
  );

  it("MANAGE_ROLES sin ADMINISTRATOR no habilita Kick", async () => {
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(MEMBER), member(OTHER)],
      nextCursor: null,
    });
    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue({
      ...permissionsFor(false),
      actorPermissions: ["MANAGE_ROLES"],
    });
    renderApp({ name: "members", server }, { userId: MEMBER });
    const menu = await openMemberActions("Nadia");
    expect(
      within(menu).queryByRole("button", { name: "Expulsar del servidor" }),
    ).not.toBeInTheDocument();
  });

  it.each([403, 404, 409])(
    "Kick conserva al miembro y muestra el error de Servers (%s)",
    async (status) => {
      vi.spyOn(serversApi, "kickMember").mockRejectedValue(
        new ApiError("denied", status, {
          detail: "target has an equal or higher role",
        }),
      );
      renderApp({ name: "members", server });
      fireEvent.click(
        within(await openMemberActions("Mario")).getByRole("button", {
          name: "Expulsar del servidor",
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Confirmar expulsión" }),
      );
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Acciones para Mario" }),
      ).toBeVisible();
    },
  );

  it("Kick no permite dos DELETE mientras espera respuesta", async () => {
    let resolve!: () => void;
    const kick = vi.spyOn(serversApi, "kickMember").mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    renderApp({ name: "members", server });
    fireEvent.click(
      within(await openMemberActions("Mario")).getByRole("button", {
        name: "Expulsar del servidor",
      }),
    );
    const confirm = screen.getByRole("button", { name: "Confirmar expulsión" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(kick).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await act(async () => resolve());
  });
  it("el owner ve Vetar en el menú del miembro y Vetados en el header", async () => {
    renderApp({ name: "members", server });

    const menu = await openMemberActions("Mario");
    expect(
      within(menu).getByRole("button", { name: "Vetar" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ver miembros vetados" }),
    ).toBeInTheDocument();
  });

  it("un miembro que no es owner no ve ni Vetar ni Vetados", async () => {
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(MEMBER), member(OTHER)],
      nextCursor: null,
    });
    renderApp({ name: "members", server }, { userId: MEMBER });

    const menu = await openMemberActions("Nadia");
    expect(
      within(menu).queryByRole("button", { name: "Vetar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ver miembros vetados" }),
    ).not.toBeInTheDocument();
  });

  it("veta con motivo, cierra el menú y saca al miembro de la lista", async () => {
    const banMember = vi
      .spyOn(serversApi, "banMember")
      .mockResolvedValue(ban(MEMBER, { reason: "spam" }));
    renderApp({ name: "members", server });

    fireEvent.click(
      within(await openMemberActions("Mario")).getByRole("button", {
        name: "Vetar",
      }),
    );
    const sheet = screen.getByRole("dialog");
    expect(
      within(sheet).getByText(/Mario va a perder el acceso a Alpha/),
    ).toBeInTheDocument();

    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER)],
      nextCursor: null,
    });
    fireEvent.change(within(sheet).getByLabelText("Motivo del veto"), {
      target: { value: "  spam  " },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Vetar" }));

    await waitFor(() =>
      expect(banMember).toHaveBeenCalledWith(server.id, MEMBER, "spam"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Acciones para Mario" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("sin motivo no lo manda, y un error queda en la hoja", async () => {
    const banMember = vi
      .spyOn(serversApi, "banMember")
      .mockRejectedValue(new ApiError("Conflict", 409, { detail: "owner" }));
    renderApp({ name: "members", server });

    fireEvent.click(
      within(await openMemberActions("Mario")).getByRole("button", {
        name: "Vetar",
      }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Vetar" }),
    );

    expect(
      await screen.findByText("No se puede vetar al propietario del servidor."),
    ).toBeInTheDocument();
    expect(banMember).toHaveBeenCalledWith(server.id, MEMBER, undefined);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Vetados lleva a la pantalla de vetos del servidor", async () => {
    vi.spyOn(serversApi, "listBans").mockResolvedValue({
      data: [],
      nextCursor: null,
    });
    renderApp({ name: "members", server });

    fireEvent.click(
      await screen.findByRole("button", { name: "Ver miembros vetados" }),
    );

    expect(await screen.findByText("Vetos de Alpha")).toBeInTheDocument();
    expect(
      await screen.findByText("No hay usuarios vetados."),
    ).toBeInTheDocument();
  });
});

describe("Vetar con un rol de administrador", () => {
  it("un admin que no es owner ve Vetar y Vetados, pero no puede vetar al owner", async () => {
    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue(
      permissionsFor(true) as never,
    );
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(MEMBER), member(OTHER)],
      nextCursor: null,
    });
    renderApp({ name: "members", server }, { userId: MEMBER });

    expect(
      await screen.findByRole("button", { name: "Ver miembros vetados" }),
    ).toBeInTheDocument();
    const otherMenu = await openMemberActions("Nadia");
    expect(
      within(otherMenu).getByRole("button", { name: "Expulsar del servidor" }),
    ).toBeVisible();
    expect(
      within(otherMenu).getByRole("button", { name: "Vetar" }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(otherMenu).getByRole("button", { name: "Cancelar" }),
    );

    const ownerMenu = await openMemberActions("Olga");
    expect(
      within(ownerMenu).queryByRole("button", { name: "Vetar" }),
    ).not.toBeInTheDocument();
  });

  it("si el objetivo tiene un rol igual o superior lo explica", async () => {
    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue(
      permissionsFor(true) as never,
    );
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(MEMBER), member(OTHER)],
      nextCursor: null,
    });
    vi.spyOn(serversApi, "banMember").mockRejectedValue(
      new ApiError("Forbidden", 403, {
        detail: "target has an equal or higher role",
      }),
    );
    renderApp({ name: "members", server }, { userId: MEMBER });

    await screen.findByRole("button", { name: "Ver miembros vetados" });
    fireEvent.click(
      within(await openMemberActions("Nadia")).getByRole("button", {
        name: "Vetar",
      }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Vetar" }),
    );

    expect(
      await screen.findByText(
        "No podés vetar a alguien con un rol igual o superior al tuyo.",
      ),
    ).toBeInTheDocument();
  });
});

describe("Pantalla de vetos", () => {
  it("lista los vetos con motivo y levanta uno tras confirmar", async () => {
    vi.spyOn(serversApi, "listBans").mockResolvedValue({
      data: [ban(MEMBER, { reason: "spam" }), ban(OTHER)],
      nextCursor: null,
    });
    const revokeBan = vi
      .spyOn(serversApi, "revokeBan")
      .mockResolvedValue(undefined);
    renderApp({ name: "bans", server });

    expect(await screen.findByText("Motivo: spam")).toBeInTheDocument();
    expect(screen.getByText("Sin motivo")).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole("button", { name: "Levantar veto de Mario" }),
    );
    const [title, , buttons] = alert.mock.calls.at(-1)!;
    expect(title).toBe("Levantar veto");
    await act(async () => {
      (buttons as { text: string; onPress?: () => void }[]).find(
        (button) => button.text === "Levantar veto",
      )!.onPress!();
    });

    expect(revokeBan).toHaveBeenCalledWith(server.id, MEMBER);
    expect(
      await screen.findByText(/Se levantó el veto de Mario/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Motivo: spam")).not.toBeInTheDocument();
    expect(screen.getByText("Sin motivo")).toBeInTheDocument();
  });

  it("si otro ya lo levantó (404), lo saca de la lista sin error", async () => {
    vi.spyOn(serversApi, "listBans").mockResolvedValue({
      data: [ban(MEMBER)],
      nextCursor: null,
    });
    vi.spyOn(serversApi, "revokeBan").mockRejectedValue(
      new ApiError("Not Found", 404, null),
    );
    renderApp({ name: "bans", server });

    fireEvent.click(
      await screen.findByRole("button", { name: "Levantar veto de Mario" }),
    );
    await act(async () => {
      (
        alert.mock.calls.at(-1)![2] as { text: string; onPress?: () => void }[]
      ).find((button) => button.text === "Levantar veto")!.onPress!();
    });

    expect(
      await screen.findByText("Mario ya no estaba vetado."),
    ).toBeInTheDocument();
    expect(screen.getByText("No hay usuarios vetados.")).toBeInTheDocument();
  });
});

describe("Eventos de membresía en vivo", () => {
  it("removes revoked nested back routes and rejects stale navigation to the same server", async () => {
    function BackRoutes() {
      const { route, go } = useNav();
      useEffect(
        () =>
          go({
            name: "public-profile",
            userId: OTHER,
            back: { name: "notifications", back: { name: "members", server } },
          }),
        [go],
      );
      return (
        <>
          <p>{route.name}</p>
          <button
            onClick={() =>
              go("back" in route && route.back ? route.back : { name: "home" })
            }
          >
            Atrás
          </button>
          <button onClick={() => go({ name: "members", server })}>
            Destino antiguo
          </button>
        </>
      );
    }
    renderApp({ name: "home" }, { userId: MEMBER, extra: <BackRoutes /> });
    await screen.findByText("public-profile");
    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "KICKED",
        revokedAt: new Date().toISOString(),
      }),
    );
    expect(alert).toHaveBeenCalledWith(
      "Te expulsaron",
      expect.stringContaining(server.name),
    );
    fireEvent.click(screen.getByText("Atrás"));
    expect(screen.getByText("notifications")).toBeVisible();
    fireEvent.click(screen.getByText("Atrás"));
    expect(screen.getByText("home")).toBeVisible();
    fireEvent.click(screen.getByText("Destino antiguo"));
    expect(screen.getByText("home")).toBeVisible();
    await act(async () =>
      emit((listeners) =>
        listeners.onMemberAdded?.({ serverId: server.id, userId: MEMBER }),
      ),
    );
    fireEvent.click(screen.getByText("Destino antiguo"));
    expect(screen.getByText("members")).toBeVisible();
  });

  it("revalidates membership after a missed background event and leaves server screens and voice", async () => {
    const voiceValue = voice({
      status: "connected",
      activeChannel: { id: "voice", name: "General", serverId: server.id },
    });
    renderApp({ name: "members", server }, { userId: MEMBER, voiceValue });
    await screen.findByRole("button", { name: "Acciones para Olga" });
    await waitFor(() => expect(serversApi.list).toHaveBeenCalled());
    vi.mocked(serversApi.list).mockResolvedValue([]);
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    expect(await screen.findByText("inicio")).toBeVisible();
    expect(voiceValue.leave).toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      "Acceso al servidor actualizado",
      expect.stringContaining(server.name),
    );
  });

  it("does not confuse an offline revalidation with a revocation", async () => {
    renderApp({ name: "members", server }, { userId: MEMBER });
    await screen.findByRole("button", { name: "Acciones para Olga" });
    vi.mocked(serversApi.list).mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    expect(
      screen.getByRole("button", { name: "Acciones para Olga" }),
    ).toBeVisible();
    expect(alert).not.toHaveBeenCalled();
  });

  it("does not let a list request started before Kick restore membership or old navigation", async () => {
    renderApp({ name: "members", server }, { userId: MEMBER });
    await screen.findByRole("button", { name: "Acciones para Olga" });
    let resolve!: (list: ServerSummary[]) => void;
    vi.mocked(serversApi.list).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    act(() => {
      setAppState("background");
      setAppState("active");
    });
    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "KICKED",
        revokedAt: new Date().toISOString(),
      }),
    );
    await act(async () => resolve([server]));
    expect(screen.getByText("inicio")).toBeVisible();
  });

  it("renders public Premium badges for the loaded members using one batch", async () => {
    const badges = vi
      .spyOn(billingApi, "getPublicBadges")
      .mockImplementation(async (ids) =>
        ids.map((userId) => ({ userId, premium: userId === OWNER })),
      );
    renderApp({ name: "members", server }, { userId: MEMBER });
    const row = await screen.findByRole("button", {
      name: "Acciones para Olga",
    });
    expect(
      await within(row).findByRole("img", { name: "Discordia Premium" }),
    ).toBeVisible();
    expect(badges).toHaveBeenCalledOnce();
    expect(badges.mock.calls[0][0]).toEqual(
      expect.arrayContaining([OWNER, MEMBER]),
    );
  });

  it("reports a suspended server rather than misclassifying its 403 as hierarchy", async () => {
    vi.spyOn(serversApi, "kickMember").mockRejectedValue(
      new ApiError("suspended", 403, { detail: "server is suspended" }),
    );
    renderApp({ name: "members", server });
    fireEvent.click(
      within(await openMemberActions("Mario")).getByRole("button", {
        name: "Expulsar del servidor",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar expulsión" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("suspendido");
    expect(screen.getByRole("alert")).not.toHaveTextContent("jerarquía");
  });
  it("Kick remoto fuerza la salida aun con un guard de borradores y corta acceso a canales", async () => {
    const blockedNavigation = vi.fn();
    function DraftGuard() {
      const { route, registerGuard } = useNav();
      useEffect(
        () =>
          route.name === "members"
            ? registerGuard(blockedNavigation)
            : undefined,
        [route.name, registerGuard],
      );
      return null;
    }
    const initial: Route = { name: "members", server };
    const voiceValue = voice({
      status: "connected",
      activeChannel: { id: "voice-1", name: "General", serverId: server.id },
    });
    renderApp(initial, {
      userId: MEMBER,
      voiceValue,
      extra: (
        <>
          <Router initial={initial} />
          <DraftGuard />
        </>
      ),
    });
    await screen.findByRole("button", { name: "Acciones para Olga" });
    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "KICKED",
        revokedAt: new Date().toISOString(),
      }),
    );
    expect(await screen.findByText("inicio")).toBeVisible();
    expect(blockedNavigation).not.toHaveBeenCalled();
    expect(voiceValue.leave).toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      "Te expulsaron",
      expect.stringContaining("nueva invitación"),
    );
  });
  it("la lista de miembros se vuelve a pedir cuando alguien entra o sale", async () => {
    renderApp({ name: "members", server });
    await screen.findByRole("button", { name: "Acciones para Mario" });
    const calls = () => vi.mocked(serversApi.listMembers).mock.calls.length;
    const before = calls();

    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(MEMBER), member(OTHER)],
      nextCursor: null,
    });
    emit((listeners) =>
      listeners.onMemberAdded?.({ serverId: server.id, userId: OTHER }),
    );
    expect(
      await screen.findByRole("button", { name: "Acciones para Nadia" }),
    ).toBeInTheDocument();

    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [member(OWNER), member(OTHER)],
      nextCursor: null,
    });
    emit((listeners) =>
      listeners.onMemberRemoved?.({
        serverId: server.id,
        userId: MEMBER,
        reason: "BANNED",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Acciones para Mario" }),
      ).not.toBeInTheDocument(),
    );

    // De otro servidor: no pide nada.
    emit((listeners) =>
      listeners.onMemberAdded?.({ serverId: "server-2", userId: OTHER }),
    );
    expect(calls()).toBe(before + 2);
  });

  it("al vetado lo saca del servidor, le corta la voz y le avisa", async () => {
    const voiceValue = voice({
      status: "connected",
      activeChannel: { id: "voice-1", name: "General", serverId: server.id },
    });
    renderApp({ name: "members", server }, { userId: MEMBER, voiceValue });
    await screen.findByRole("button", { name: "Acciones para Olga" });

    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "BANNED",
        revokedAt: "2026-10-22T00:00:00.000Z",
      }),
    );

    expect(await screen.findByText("inicio")).toBeInTheDocument();
    expect(voiceValue.leave).toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("Te vetaron", "Fuiste vetado de Alpha.");
  });

  it("si salió desde otro dispositivo vuelve al inicio sin aviso", async () => {
    renderApp({ name: "members", server }, { userId: MEMBER });
    await screen.findByRole("button", { name: "Acciones para Olga" });

    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "LEFT",
        revokedAt: "",
      }),
    );

    expect(await screen.findByText("inicio")).toBeInTheDocument();
    expect(alert).not.toHaveBeenCalled();
  });

  it("un veto de otro servidor no lo mueve de pantalla, pero avisa", async () => {
    const voiceValue = voice();
    renderApp({ name: "members", server }, { userId: MEMBER, voiceValue });
    await screen.findByRole("button", { name: "Acciones para Olga" });

    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: "server-2",
        reason: "BANNED",
        revokedAt: "",
      }),
    );

    expect(screen.getByText("Miembros de Alpha")).toBeInTheDocument();
    expect(voiceValue.leave).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      "Te vetaron",
      "Fuiste vetado de un servidor.",
    );
  });

  it("el inicio saca de la lista el servidor del que lo vetaron", async () => {
    vi.spyOn(serversApi, "list").mockResolvedValue([
      server,
      { id: "server-2", name: "Beta", iconUrl: null, ownerId: OTHER },
    ]);
    renderApp({ name: "home" }, { userId: MEMBER, extra: <HomeScreen /> });
    expect(await screen.findByText("Alpha")).toBeInTheDocument();

    emit((listeners) =>
      listeners.onRevoked?.({
        serverId: server.id,
        reason: "BANNED",
        revokedAt: "",
      }),
    );

    await waitFor(() =>
      expect(screen.queryByText("Alpha")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });
});

describe("Unirse estando vetado", () => {
  it("un 403 al unirse se explica como veto", () => {
    expect(
      getJoinErrorMessage(
        new ApiError("Forbidden", 403, {
          detail: "user is banned from this server",
        }),
      ),
    ).toBe("No podés unirte a este servidor porque estás vetado.");
    expect(
      getJoinErrorMessage(
        new ApiError("Forbidden", 403, { detail: "server is suspended" }),
      ),
    ).toBe("Este servidor está suspendido por el staff de Discordia.");
    expect(getJoinErrorMessage(new Error("boom"))).toBe(
      "No pudimos unirte al servidor.",
    );
  });

  it("el modal de unirse muestra el mensaje de veto", async () => {
    vi.spyOn(serversApi, "list").mockResolvedValue([]);
    vi.spyOn(invitesApi, "preview").mockResolvedValue({
      serverId: server.id,
      serverName: "Alpha",
      serverIconUrl: null,
    });
    vi.spyOn(invitesApi, "join").mockRejectedValue(
      new ApiError("Forbidden", 403, {
        detail: "user is banned from this server",
      }),
    );
    renderApp({ name: "home" }, { userId: MEMBER, extra: <HomeScreen /> });

    fireEvent.click(
      await screen.findByRole("button", { name: "Unirse con código" }),
    );
    fireEvent.change(screen.getByPlaceholderText("abcd-efgh"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ver código" }));
    fireEvent.click(await screen.findByRole("button", { name: "Unirme" }));

    expect(
      await screen.findByText(
        "No podés unirte a este servidor porque estás vetado.",
      ),
    ).toBeInTheDocument();
  });

  it("helpers: aviso sin nombre y servidor de cada ruta", () => {
    expect(bannedNotice(undefined)).toBe("Fuiste vetado de un servidor.");
    expect(routeServerId({ name: "bans", server })).toBe(server.id);
    expect(
      routeServerId({ name: "channel-link", serverId: "s9", channelId: "c" }),
    ).toBe("s9");
    expect(routeServerId({ name: "home" })).toBeUndefined();
  });
});
