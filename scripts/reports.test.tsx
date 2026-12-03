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
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  AuthContext,
  clearServerPermissionsCache,
  clearServerRolesCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  MembershipEventsContext,
  serversApi,
  storeSession,
  UnreadContext,
  usersApi,
} from "@discordia/core";
import type {
  AuthContextValue,
  MembershipEventListeners,
  ServerReport,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { Alert } from "./nativeTestHost";
import { NavigationProvider, routeServerId, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { ReportNotificationsWatcher } from "../src/ReportNotificationsWatcher";
import { MembersScreen } from "../src/screens/MembersScreen";
import { ReportsScreen } from "../src/screens/ReportsScreen";
import { ServersProvider } from "../src/servers";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../src/components/DirectBlockControl", () => ({
  DirectBlockControl: () => null,
}));
vi.mock("../src/components/roles/MemberRolesPanel", () => ({
  MemberRolesPanel: () => null,
}));

/**
 * El socket de notificaciones lo reemplaza un MembershipEventsContext falso: así
 * reciben los eventos tanto las pantallas como los hooks de core (useServerReports).
 */
const membershipListeners = new Set<MembershipEventListeners>();
const membershipEvents = {
  subscribe: (listeners: MembershipEventListeners) => {
    membershipListeners.add(listeners);
    return () => {
      membershipListeners.delete(listeners);
    };
  },
};
const emit = (notify: (listeners: MembershipEventListeners) => void) =>
  act(() => membershipListeners.forEach(notify));

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";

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

const report = (
  id: string,
  overrides: Partial<ServerReport> = {},
): ServerReport => ({
  id,
  serverId: server.id,
  reporterId: MEMBER,
  targetType: "USER",
  targetUserId: OWNER,
  messageId: null,
  channelId: null,
  messageContent: null,
  reason: "spam",
  status: "PENDING",
  createdAt: "2026-10-31T12:00:00.000Z",
  resolvedBy: null,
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

function Router({ initial }: { initial: Route }) {
  const { route, go } = useNav();
  useEffect(() => go(initial), [go, initial]);
  switch (route.name) {
    case "members":
      return <MembersScreen server={route.server} />;
    case "reports":
      return <ReportsScreen server={route.server} />;
    default:
      return <p>{route.name}</p>;
  }
}

function renderApp(initial: Route, userId = OWNER) {
  return render(
    <AuthContext.Provider value={authFor(userId)}>
      <NavigationProvider>
        <ServersProvider>
          <UnreadContext.Provider value={unreadValue()}>
            <MembershipEventsContext.Provider value={membershipEvents}>
              <ReportNotificationsWatcher />
              <Router initial={initial} />
            </MembershipEventsContext.Provider>
          </UnreadContext.Provider>
        </ServersProvider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}

const permissionsFor = (canManage: boolean) => ({
  serverId: server.id,
  permissions: [],
  canManage,
  actorPermissions: canManage ? ["ADMINISTRATOR"] : [],
});

let alert: ReturnType<typeof vi.spyOn>;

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
  vi.spyOn(serversApi, "listRoles").mockResolvedValue({ data: [] });
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue(
    permissionsFor(false) as never,
  );
  alert = vi.spyOn(Alert, "alert");
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: OWNER, name: "Olga", avatar_url: null },
    { id: MEMBER, name: "Mario", avatar_url: null },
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

const reportOwnerFromMembers = async () => {
  fireEvent.click(
    await screen.findByRole("button", { name: "Acciones para Olga" }),
  );
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Reportar",
    }),
  );
  fireEvent.change(screen.getByLabelText("Motivo del reporte"), {
    target: { value: "  acoso  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar reporte" }));
};

describe("Reportar a un miembro", () => {
  it("CA 1: cualquier miembro reporta a otro con un motivo", async () => {
    const createReport = vi
      .spyOn(serversApi, "createReport")
      .mockResolvedValue(report("r1"));
    renderApp({ name: "members", server }, MEMBER);

    await reportOwnerFromMembers();

    expect(createReport).toHaveBeenCalledWith(server.id, {
      targetType: "USER",
      userId: OWNER,
      reason: "acoso",
    });
    expect(await screen.findByText(/Enviamos tu reporte/)).toBeVisible();
    // Un miembro común no ve la entrada a los reportes.
    expect(
      screen.queryByRole("button", {
        name: "Ver registro de auditoría del servidor",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ver reportes del servidor" }),
    ).not.toBeInTheDocument();
  });

  it("CA 2: si ya tiene un reporte pendiente se lo indica", async () => {
    vi.spyOn(serversApi, "createReport").mockRejectedValue(
      new ApiError("conflict", 409, {
        detail: "x",
        code: "REPORT_ALREADY_PENDING",
      }),
    );
    renderApp({ name: "members", server }, MEMBER);

    await reportOwnerFromMembers();

    expect(
      await screen.findByText(
        /Ya tienes un reporte pendiente sobre este usuario/,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/Enviamos tu reporte/)).not.toBeInTheDocument();
  });

  it("nadie ve Reportar sobre sí mismo", async () => {
    renderApp({ name: "members", server }, MEMBER);
    fireEvent.click(
      await screen.findByRole("button", { name: "Acciones para Mario" }),
    );
    expect(
      within(screen.getByRole("dialog")).queryByRole("button", {
        name: "Reportar",
      }),
    ).not.toBeInTheDocument();
  });
});

describe("Pantalla de reportes", () => {
  it("Vetar y resolver veta con el motivo del reporte y lo cierra", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [report("r1", { targetUserId: MEMBER })],
      nextCursor: null,
    });
    const banMember = vi.spyOn(serversApi, "banMember").mockResolvedValue({
      id: "b1",
      serverId: server.id,
      userId: MEMBER,
      bannedBy: OWNER,
      reason: "spam",
      createdAt: "2026-10-31T13:00:00.000Z",
    });
    const resolveReport = vi
      .spyOn(serversApi, "resolveReport")
      .mockResolvedValue(report("r1", { status: "RESOLVED" }));
    renderApp({ name: "reports", server });

    // El aviso nombra al vetado: esperar a que carguen los perfiles (si no, dice
    // "Vetaste a 22222222", el respaldo mientras no llega el nombre).
    expect(await screen.findByText("Usuario Mario")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: /^Vetar y resolver/ }),
    );
    expect(screen.getByLabelText("Motivo del veto")).toHaveValue("spam");
    fireEvent.click(screen.getByRole("button", { name: "Vetar" }));

    await waitFor(() =>
      expect(resolveReport).toHaveBeenCalledWith(server.id, "r1", "RESOLVED"),
    );
    expect(banMember).toHaveBeenCalledWith(server.id, MEMBER, "spam");
    expect(
      await screen.findByText("Vetaste a Mario. El reporte quedó resuelto."),
    ).toBeVisible();
  });

  it("muestra los adjuntos de un mensaje reportado sin texto", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [
        report("r1", {
          targetType: "MESSAGE",
          messageId: "m1",
          channelId: "c1",
          targetUserId: MEMBER,
          messageContent: "",
          messageAttachments: [
            {
              url: "https://media.test/attachment/foto.png",
              name: "foto.png",
              contentType: "image/png",
              sizeBytes: 2048,
            },
          ],
        }),
      ],
      nextCursor: null,
    });
    renderApp({ name: "reports", server });
    expect(await screen.findByLabelText("Abrir foto.png")).toBeVisible();
  });

  it("un reporte viejo de un mensaje sin texto avisa que el adjunto no está", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [
        report("r1", {
          targetType: "MESSAGE",
          messageId: "m1",
          targetUserId: MEMBER,
          messageContent: "",
        }),
      ],
      nextCursor: null,
    });
    renderApp({ name: "reports", server });
    expect(
      await screen.findByText("Mensaje sin texto (adjunto no disponible)."),
    ).toBeVisible();
  });

  it("no ofrece vetar al owner", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [report("r1")],
      nextCursor: null,
    });
    renderApp({ name: "reports", server });
    expect(await screen.findByText("Motivo: spam")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Vetar y resolver/ }),
    ).not.toBeInTheDocument();
  });

  it("el moderador entra desde Miembros, ve el pendiente y lo resuelve", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [report("r1")],
      nextCursor: null,
    });
    const resolveReport = vi
      .spyOn(serversApi, "resolveReport")
      .mockResolvedValue(report("r1", { status: "RESOLVED" }));
    renderApp({ name: "members", server });

    expect(screen.queryByRole("button", {
      name: "Ver registro de auditoría del servidor",
    })).not.toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole("button", { name: "Ver reportes del servidor" }),
    );
    expect(await screen.findByText("Motivo: spam")).toBeVisible();
    expect(await screen.findByText("Reportado por Mario")).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", { name: /^Marcar como resuelto/ }),
    );

    await waitFor(() =>
      expect(resolveReport).toHaveBeenCalledWith(server.id, "r1", "RESOLVED"),
    );
    expect(
      await screen.findByText("Reporte marcado como resuelto."),
    ).toBeVisible();
    expect(screen.getByText("No hay reportes pendientes.")).toBeVisible();
  });

  it("un reporte nuevo recarga la lista y uno cerrado por otro se va", async () => {
    const list = vi
      .spyOn(serversApi, "listReports")
      .mockResolvedValueOnce({ data: [], nextCursor: null })
      .mockResolvedValueOnce({ data: [report("r2")], nextCursor: null });
    renderApp({ name: "reports", server });
    expect(
      await screen.findByText("No hay reportes pendientes."),
    ).toBeVisible();

    emit((listeners) =>
      listeners.onReportCreated?.({
        serverId: server.id,
        reportId: "r2",
        targetType: "USER",
        createdAt: "now",
      }),
    );
    expect(await screen.findByText("Motivo: spam")).toBeVisible();
    expect(list).toHaveBeenCalledTimes(2);
    // Ya está en la pantalla de reportes: no hace falta el aviso.
    expect(alert).not.toHaveBeenCalled();

    emit((listeners) =>
      listeners.onReportResolved?.({
        serverId: server.id,
        reportId: "r2",
        status: "DISMISSED",
        resolvedBy: MEMBER,
        resolvedAt: "now",
      }),
    );
    expect(screen.getByText("No hay reportes pendientes.")).toBeVisible();
  });
});

describe("Aviso en vivo a moderadores", () => {
  it("report.created avisa y Revisar abre los reportes de ese servidor", async () => {
    vi.spyOn(serversApi, "listReports").mockResolvedValue({
      data: [],
      nextCursor: null,
    });
    renderApp({ name: "home" });
    await waitFor(() => expect(serversApi.list).toHaveBeenCalled());
    await act(async () => undefined);

    emit((listeners) =>
      listeners.onReportCreated?.({
        serverId: server.id,
        reportId: "r1",
        targetType: "MESSAGE",
        createdAt: "now",
      }),
    );

    expect(alert).toHaveBeenCalledWith(
      "Nuevo reporte",
      "Reportaron un mensaje en Alpha.",
      expect.any(Array),
    );
    const buttons = alert.mock.calls[0]![2] as {
      text: string;
      onPress?: () => void;
    }[];
    act(() => buttons.find((button) => button.text === "Revisar")!.onPress!());
    expect(await screen.findByText("Reportes de Alpha")).toBeVisible();
  });

  it("la ruta de reportes pertenece a su servidor", () => {
    expect(routeServerId({ name: "reports", server })).toBe(server.id);
  });
});
