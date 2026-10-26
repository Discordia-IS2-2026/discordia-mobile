import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext } from "@discordia/core";
import type { AuthContextValue, ServerSummary } from "@discordia/core";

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
];

/** Muestra la ruta actual y deja arrancar en una. */
function RouteProbe({ start }: { start?: Route }) {
  const { route, go } = useNav();
  useEffect(() => {
    if (start) go(start);
  }, [start, go]);
  return <span data-testid="route">{route.name}</span>;
}

const renderRail = (rail: ReactNode, start?: Route) =>
  render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <ServersProvider>
          <RouteProbe start={start} />
          {rail}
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
