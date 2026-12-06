import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  NotificationSettingsContext,
  UnreadContext,
  resolveNotificationLevel,
} from "@discordia/core";
import type {
  AuthContextValue,
  NotificationSettingsContextValue,
  ServerSummary,
  UnreadContextValue,
} from "@discordia/core";

import { ServerRail } from "../src/components/ServerRail";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { ServersProvider } from "../src/servers";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@discordia/core")>();
  return { ...actual, serversApi: { ...actual.serversApi, list: mocks.list } };
});

const auth = {
  user: {
    id: "me",
    name: "Ana",
    email: "ana@test.local",
    role: "user",
    created_at: "2026-01-01T00:00:00.000Z",
  },
  accessToken: "token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
} as AuthContextValue;

const servers: ServerSummary[] = [
  { id: "s1", name: "Alpha", iconUrl: null, ownerId: "other" },
  { id: "s2", name: "Beta", iconUrl: null, ownerId: "other" },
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

/** Preferencias con estos servidores silenciados (el resto, sin configurar). */
const mutedServers = (ids: string[]): NotificationSettingsContextValue => ({
  serverSetting: (serverId) =>
    ids.includes(serverId) ? { serverId, level: null, muted: true } : undefined,
  channelSetting: () => undefined,
  effectiveLevel: () => resolveNotificationLevel({}),
  updateServer: vi.fn(),
  updateChannel: vi.fn(),
});

/** Muestra la ruta actual y deja arrancar en una. */
function RouteProbe({ start }: { start?: Route }) {
  const { route, go } = useNav();
  useEffect(() => {
    if (start) go(start);
  }, [start, go]);
  return <span data-testid="route">{route.name}</span>;
}

const renderRail = (
  rail: ReactNode,
  start?: Route,
  unread: UnreadContextValue = unreadValue(),
  muted: string[] = [],
) =>
  render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <ServersProvider>
          <UnreadContext.Provider value={unread}>
            <NotificationSettingsContext.Provider value={mutedServers(muted)}>
              <RouteProbe start={start} />
              {rail}
            </NotificationSettingsContext.Provider>
          </UnreadContext.Provider>
        </ServersProvider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );

beforeEach(() => mocks.list.mockResolvedValue(servers));
afterEach(() => cleanup());

describe("ServerRail: pestaña de inicio", () => {
  it("es la primera pestaña, con el logo de la app, antes de los servidores", async () => {
    renderRail(<ServerRail />, { name: "home" });
    await screen.findByRole("tab", { name: "Alpha" });

    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAccessibleName("Inicio");
    expect(tabs[1]).toHaveAccessibleName("Alpha");
  });

  it("queda marcada en el inicio y no dentro de un servidor", async () => {
    const { unmount } = renderRail(<ServerRail />, { name: "home" });
    expect(await screen.findByRole("tab", { name: "Inicio" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    unmount();

    renderRail(<ServerRail activeServerId="s1" />, {
      name: "server",
      server: servers[0]!,
    });
    expect(await screen.findByRole("tab", { name: "Inicio" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("tocarla lleva al inicio desde cualquier pantalla", async () => {
    renderRail(<ServerRail activeServerId="s1" />, {
      name: "server",
      server: servers[0]!,
    });
    expect(await screen.findByTestId("route")).toHaveTextContent("server");

    fireEvent.click(screen.getByRole("tab", { name: "Inicio" }));

    expect(screen.getByTestId("route")).toHaveTextContent("home");
  });
});

describe("ServerRail: después del +", () => {
  it("solo quedan Crear servidor y, abajo de todo, tu perfil (sin Explorar, Premium, Estado ni Puntos)", async () => {
    renderRail(<ServerRail />, { name: "home" });
    await screen.findByRole("tab", { name: "Alpha" });

    expect(
      screen.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Crear servidor", "Tu perfil"]);
    for (const name of [
      "Explorar servidores",
      "Discordia Premium",
      "Estado de la plataforma",
      "Tienda de puntos",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("ServerRail: tu perfil, igual que arriba a la derecha del inicio", () => {
  it("sin foto muestra el mismo avatar: una inicial, sin marco aparte", async () => {
    auth.user.name = "Luka García";
    try {
      renderRail(<ServerRail />, { name: "home" });
      const button = await screen.findByRole("button", { name: "Tu perfil" });
      expect(within(button).getByText("L")).toBeInTheDocument();
      expect(within(button).queryByText("LG")).toBeNull();
    } finally {
      auth.user.name = "Ana";
    }
  });
});

describe("ServerRail: no leídos y menciones por servidor (como la web)", () => {
  const pill = (tab: HTMLElement) =>
    within(tab).queryByRole("img", { name: "tiene mensajes sin leer" });
  const badge = (tab: HTMLElement) =>
    within(tab).queryByRole("img", { name: /menci/ });

  it("no leídos sin menciones: solo la barrita blanca", async () => {
    renderRail(
      <ServerRail />,
      undefined,
      unreadValue({ unreadServerIds: new Set(["s1"]) }),
    );
    const alpha = await screen.findByRole("tab", {
      name: "Alpha, tiene mensajes sin leer",
    });
    expect(pill(alpha)).toBeInTheDocument();
    expect(badge(alpha)).toBeNull();
    // Beta no tiene nada.
    const beta = screen.getByRole("tab", { name: "Beta" });
    expect(within(beta).queryByRole("img")).toBeNull();
  });

  it("con menciones: el badge rojo junto con la barrita", async () => {
    renderRail(
      <ServerRail />,
      undefined,
      unreadValue({
        unreadServerIds: new Set(["s1"]),
        serverMentionCount: (id) => (id === "s1" ? 2 : 0),
      }),
    );
    const alpha = await screen.findByRole("tab", {
      name: "Alpha, tiene mensajes sin leer, 2 menciones",
    });
    expect(pill(alpha)).toBeInTheDocument();
    expect(badge(alpha)).toHaveAccessibleName("2 menciones");
    expect(badge(alpha)).toHaveTextContent("2");
  });

  it("en el servidor abierto la barrita no se dibuja (está la barra alta), pero el label lo dice", async () => {
    renderRail(
      <ServerRail activeServerId="s1" />,
      undefined,
      unreadValue({
        unreadServerIds: new Set(["s1"]),
        serverMentionCount: (id) => (id === "s1" ? 1 : 0),
      }),
    );
    const alpha = await screen.findByRole("tab", {
      name: "Alpha, tiene mensajes sin leer, 1 mención",
    });
    expect(pill(alpha)).toBeNull();
    expect(badge(alpha)).toHaveTextContent("1");
  });

  it("silenciado no oculta la barrita ni el badge", async () => {
    renderRail(
      <ServerRail />,
      undefined,
      unreadValue({
        unreadServerIds: new Set(["s1"]),
        serverMentionCount: (id) => (id === "s1" ? 3 : 0),
      }),
      ["s1"],
    );
    const alpha = await screen.findByRole("tab", {
      name: "Alpha, silenciado, tiene mensajes sin leer, 3 menciones",
    });
    expect(
      within(alpha).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
    expect(pill(alpha)).toBeInTheDocument();
    expect(badge(alpha)).toHaveTextContent("3");
  });

  it("todo leído: ni barrita ni badge", async () => {
    renderRail(<ServerRail />);
    const alpha = await screen.findByRole("tab", { name: "Alpha" });
    expect(within(alpha).queryByRole("img")).toBeNull();
  });
});
