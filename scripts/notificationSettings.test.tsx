import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import type * as Core from "@discordia/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  NotificationSettingsProvider,
  configureDiscordia,
  createMemoryStorage,
} from "@discordia/core";
import type {
  AuthContextValue,
  Channel,
  NotificationSettingsProviderProps,
  NotificationSettingsResponse,
  ServerSummary,
} from "@discordia/core";

import { MutedIcon } from "../src/components/MutedIcon";
import { NavigationProvider, useNav } from "../src/navigation";
import { colors } from "../src/theme";
import { pushDestination } from "../src/push/pushDestination";
import { HomeScreen } from "../src/screens/HomeScreen";
import { ServersProvider } from "../src/servers";
import { ServerRail } from "../src/components/ServerRail";
import { ServerScreen } from "../src/screens/ServerScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({
    status: "idle",
    activeChannel: null,
    isMuted: false,
    liveMuted: {},
    speaking: {},
    error: null,
    micError: null,
    join: vi.fn(),
    leave: vi.fn(),
    toggleMute: vi.fn(),
    dismissError: vi.fn(),
  }),
}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listChannels: vi.fn(),
  listCategories: vi.fn(),
  getDefaultPermissions: vi.fn(),
  canManage: false,
}));
vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof Core>();
  return {
    ...actual,
    serversApi: {
      ...actual.serversApi,
      list: mocks.list,
      listChannels: mocks.listChannels,
      listCategories: mocks.listCategories,
      getDefaultPermissions: mocks.getDefaultPermissions,
    },
    useServerOrderRealtime: () => undefined,
    useVoicePresence: () => ({ presence: {} }),
    useServerPermissions: () => ({
      permissions: mocks.canManage ? { canManage: true } : null,
      isLoading: false,
      error: null,
    }),
  };
});

const auth: AuthContextValue = {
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
};

const SERVER = "11111111-1111-4111-8111-111111111111";
const CHANNEL = "33333333-3333-4333-8333-333333333333";
const servers: ServerSummary[] = [
  { id: "s1", name: "Alpha", iconUrl: null, ownerId: "other" },
  { id: "s2", name: "Beta", iconUrl: null, ownerId: "other" },
];
const channel = (
  id: string,
  name: string,
  position: number,
  type: "TEXT" | "VOICE" = "TEXT",
): Channel => ({
  id,
  serverId: "s1",
  name,
  type,
  topic: null,
  categoryId: null,
  position,
  createdAt: "2026-01-01T00:00:00.000Z",
});
const channels = [
  channel("c1", "general", 0),
  channel("c2", "random", 1),
  channel("c3", "charla", 2, "VOICE"),
];

function renderWith(
  children: ReactNode,
  initial: NotificationSettingsResponse = { servers: [], channels: [] },
) {
  const api = {
    list: vi.fn(async () => initial),
    putServer: vi.fn(async () => ({})),
    deleteServer: vi.fn(async () => undefined),
    putChannel: vi.fn(async () => ({})),
    deleteChannel: vi.fn(async () => undefined),
  };
  render(
    <AuthContext.Provider value={auth}>
      <NotificationSettingsProvider
        api={
          api as unknown as NonNullable<
            NotificationSettingsProviderProps["api"]
          >
        }
      >
        <NavigationProvider>
          {/* Como en la app: HomeScreen y el rail leen la lista con useServers(). */}
          <ServersProvider>{children}</ServersProvider>
        </NavigationProvider>
      </NotificationSettingsProvider>
    </AuthContext.Provider>,
  );
  return { api };
}

/** La ruta actual, para ver a dónde lleva "Ajustes del servidor". */
function RouteProbe() {
  const { route } = useNav();
  return <span data-testid="route">{JSON.stringify(route)}</span>;
}
const currentRoute = () =>
  JSON.parse(screen.getByTestId("route").textContent ?? "{}");

/** La primera opción de una hoja (sin el fondo "Cerrar menú" del ActionSheet). */
const firstOption = (sheet: HTMLElement) =>
  within(sheet)
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label") !== "Cerrar menú")[0];

const longPress = (name: string) =>
  fireEvent.contextMenu(screen.getByText(name).closest("[tabindex]")!);

beforeEach(() => {
  configureDiscordia({
    apiUrl: "https://example.test",
    messagingUrl: "https://example.test",
    storage: createMemoryStorage(),
  });
  mocks.list.mockResolvedValue(servers);
  mocks.listChannels.mockResolvedValue(channels);
  mocks.listCategories.mockResolvedValue([]);
  mocks.getDefaultPermissions.mockResolvedValue({
    serverId: "s1",
    permissions: [],
    canManage: false,
  });
  mocks.canManage = false;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ServerScreen: notificaciones por canal (#64/#65)", () => {
  it("cualquier miembro abre las opciones con long-press, sin Editar permisos", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");
    expect(
      screen.getByText(
        "Mantené presionado un canal para elegir sus notificaciones.",
      ),
    ).toBeInTheDocument();

    longPress("# general");
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Opciones de general")).toBeInTheDocument();
    expect(
      within(sheet).queryByRole("button", { name: "Editar permisos" }),
    ).toBeNull();

    fireEvent.click(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    );
    expect(api.putChannel).toHaveBeenCalledWith("s1", "c1", {
      level: null,
      muted: true,
    });
    expect(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    ).toBeChecked();

    // La fila queda atenuada y con su marca; random no.
    expect(
      screen.getByRole("button", { name: "# general, silenciado" }),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("button", { name: "# general, silenciado" }),
      ).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /random, silenciado/ }),
    ).toBeNull();
  });

  it("elige un nivel o vuelve al del servidor, que se muestra en la opción", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />, {
      servers: [{ serverId: "s1", level: "all", muted: false }],
      channels: [
        { serverId: "s1", channelId: "c1", level: "none", muted: false },
      ],
    });
    await screen.findByText("# general");
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    longPress("# general");
    const sheet = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(
        within(sheet).getByRole("radio", { name: "Ninguno" }),
      ).toHaveTextContent("●"),
    );
    // Las opciones de nivel (radios en nativo), en orden; solo la elegida con ●.
    const levels = [
      "Todos",
      "Solo menciones",
      "Ninguno",
      "Usar la del servidor (Todos)",
    ].map((name) => within(sheet).getByRole("radio", { name }));
    expect(levels.map((level) => level.textContent)).toEqual([
      "Todos",
      "Solo menciones",
      "Ninguno●",
      "Usar la del servidor (Todos)",
    ]);
    expect(levels.map((level) => level.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "true",
      "false",
    ]);

    fireEvent.click(
      within(sheet).getByRole("radio", { name: "Solo menciones" }),
    );
    expect(api.putChannel).toHaveBeenCalledWith("s1", "c1", {
      level: "mentions",
      muted: false,
    });
    fireEvent.click(
      within(sheet).getByRole("radio", {
        name: "Usar la del servidor (Todos)",
      }),
    );
    expect(api.deleteChannel).toHaveBeenCalledWith("c1");
  });

  it("si el backend rechaza el cambio, vuelve atrás y avisa", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");
    let reject!: (error: Error) => void;
    api.putChannel.mockReturnValueOnce(
      new Promise((_, rejectPromise) => {
        reject = rejectPromise;
      }),
    );

    longPress("# general");
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    );
    expect(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    ).toBeChecked();

    await act(async () => reject(new Error("offline")));
    expect(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    ).not.toBeChecked();
    expect(within(sheet).getByRole("alert")).toHaveTextContent(
      /No se pudo guardar la preferencia de notificaciones/,
    );
  });

  it("con canManage conserva Editar permisos junto a las notificaciones", async () => {
    mocks.canManage = true;
    renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");

    longPress("# general");
    const sheet = await screen.findByRole("dialog");
    expect(
      within(sheet).getByRole("button", { name: "Editar permisos" }),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    ).toBeInTheDocument();
  });

  it("Ajustes del servidor silencia el servidor: los canales no heredan el ícono", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");

    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const settings = await screen.findByRole("dialog");
    // Sin configuración: Solo menciones (el default) marcado; no hay "Usar la predeterminada".
    expect(
      within(settings).getByRole("radio", { name: "Solo menciones" }),
    ).toHaveTextContent("●");
    expect(within(settings).queryByText(/predeterminada/)).toBeNull();
    fireEvent.click(
      within(settings).getByRole("switch", { name: "Silenciar servidor" }),
    );
    expect(api.putServer).toHaveBeenCalledWith("s1", {
      level: null,
      muted: true,
    });
    fireEvent.click(within(settings).getByRole("radio", { name: "Todos" }));
    expect(api.putServer).toHaveBeenLastCalledWith("s1", {
      level: "all",
      muted: true,
    });

    // El servidor silenciado se ve en el rail, el encabezado y el inicio, no en cada canal.
    for (const name of ["# general", "# random"]) {
      const row = screen.getByText(name).closest("[tabindex]") as HTMLElement;
      expect(within(row).queryByRole("img", { name: "Silenciado" })).toBeNull();
    }
    expect(screen.queryByRole("button", { name: /silenciado/ })).toBeNull();
  });

  it("en el servidor, elegir Solo menciones guarda null (y borra la fila si queda vacía)", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />, {
      servers: [{ serverId: "s1", level: "none", muted: false }],
      channels: [],
    });
    await screen.findByText("# general");
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const settings = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(
        within(settings).getByRole("radio", { name: "Ninguno" }),
      ).toHaveTextContent("●"),
    );
    fireEvent.click(
      within(settings).getByRole("radio", { name: "Solo menciones" }),
    );
    expect(api.deleteServer).toHaveBeenCalledWith("s1");
    expect(api.putServer).not.toHaveBeenCalled();
  });

  it("explica Silenciar servidor y Ninguno en el servidor, pero no en el canal", async () => {
    renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");

    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByText(
        "No te avisa de nada en este servidor hasta que lo vuelvas a activar",
      ),
    ).toBeInTheDocument();
    expect(
      within(
        within(settings).getByRole("radio", { name: "Ninguno" }),
      ).getByText("Sin avisos, salvo en los canales que configures aparte"),
    ).toBeInTheDocument();
    fireEvent.click(within(settings).getByRole("button", { name: "Cerrar" }));

    longPress("# general");
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByText(/Sin avisos, salvo/)).toBeNull();
    expect(
      within(sheet).getByRole("radio", {
        name: "Usar la del servidor (Solo menciones)",
      }),
    ).toBeInTheDocument();
  });

  it("los canales de voz muestran el ícono y las opciones de notificación de su chat", async () => {
    renderWith(<ServerScreen server={servers[0]!} />, {
      servers: [],
      channels: [{ serverId: "s1", channelId: "c3", level: null, muted: true }],
    });
    const voice = await screen.findByText("🔊 charla");
    // Silenciado se ve igual que en uno de texto: el ícono en la fila.
    expect(
      await within(voice.closest("[tabindex]") as HTMLElement).findByRole("img", {
        name: "Silenciado",
      }),
    ).toBeInTheDocument();

    // Sin permisos de edición: abrir su chat y sus notificaciones.
    fireEvent.contextMenu(voice.closest("[tabindex]")!);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("button", { name: "Abrir chat" })).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: "Editar permisos" })).toBeNull();
    expect(within(sheet).getByRole("switch", { name: "Silenciar canal" })).toBeChecked();
    expect(within(sheet).getByText("Notificaciones")).toBeInTheDocument();
  });

  it("silencia un canal de voz y lo vuelve a activar", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    longPress(await screen.findByText("🔊 charla").then((el) => el.textContent!));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("switch", { name: "Silenciar canal" }));
    expect(api.putChannel).toHaveBeenCalledWith("s1", "c3", { level: null, muted: true });
    const row = screen.getByText("🔊 charla").closest("[tabindex]") as HTMLElement;
    expect(within(row).getByRole("img", { name: "Silenciado" })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("switch", { name: "Silenciar canal" }));
    await waitFor(() => expect(api.deleteChannel).toHaveBeenCalledWith("c3"));
    expect(within(row).queryByRole("img", { name: "Silenciado" })).toBeNull();
  });

  it("elige el nivel de un canal de voz", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    longPress(await screen.findByText("🔊 charla").then((el) => el.textContent!));
    const sheet = await screen.findByRole("dialog");
    expect(
      within(sheet).getByRole("radio", { name: "Usar la del servidor (Solo menciones)" }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(sheet).getByRole("radio", { name: "Ninguno" }));
    expect(api.putChannel).toHaveBeenCalledWith("s1", "c3", { level: "none", muted: false });
  });

  it("con canManage, el canal de voz ofrece Abrir chat y Editar permisos", async () => {
    mocks.canManage = true;
    renderWith(<ServerScreen server={servers[0]!} />);
    longPress(
      await screen.findByText("🔊 charla").then((el) => el.textContent!),
    );
    const sheet = await screen.findByRole("dialog");
    expect(
      within(sheet).getByRole("button", { name: "Editar permisos" }),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Abrir chat" })).toBeInTheDocument();
    expect(
      within(sheet).getByRole("switch", { name: "Silenciar canal" }),
    ).toBeInTheDocument();
  });
});

describe("MutedIcon", () => {
  it("es la campana tachada de Feather con el gris atenuado del tema, no el emoji", () => {
    render(<MutedIcon />);
    const icon = screen.getByRole("img", { name: "Silenciado" });
    const glyph = icon.querySelector("[data-icon]")!;
    expect(glyph).toHaveAttribute("data-icon", "bell-off");
    expect(glyph).toHaveAttribute("data-color", colors.textMuted);
    expect(icon).not.toHaveTextContent("🔕");
  });
});

describe("HomeScreen: servidores silenciados", () => {
  it("marca el servidor silenciado sin tocar el resto", async () => {
    renderWith(<HomeScreen />, {
      servers: [{ serverId: "s2", level: null, muted: true }],
      channels: [],
    });

    const beta = await screen.findByRole("button", {
      name: "Beta, Servidor, silenciado",
    });
    expect(
      within(beta).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Alpha, Servidor, silenciado/ }),
    ).toBeNull();
  });
});

describe("ServerRail: servidores silenciados", () => {
  it("muestra el badge de la campana solo en el servidor silenciado y suma silenciado al label", async () => {
    const { api } = renderWith(<ServerRail />, {
      servers: [{ serverId: "s2", level: null, muted: true }],
      channels: [],
    });
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    const beta = await screen.findByRole("tab", { name: "Beta, silenciado" });
    expect(
      within(beta).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
    // El ícono del servidor (sus iniciales) no cambia.
    expect(beta).toHaveTextContent("B");

    const alpha = screen.getByRole("tab", { name: "Alpha" });
    expect(within(alpha).queryByRole("img", { name: "Silenciado" })).toBeNull();
  });

  it("sin servidores silenciados no hay badge y el label es solo el nombre", async () => {
    renderWith(<ServerRail />);

    await screen.findByRole("tab", { name: "Beta" });
    expect(screen.getByRole("tab", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Silenciado" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /silenciado/ })).toBeNull();
  });

  it("se actualiza al silenciar el servidor desde Ajustes, junto con el encabezado", async () => {
    renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");
    // La barra superior: el bloque del título y sus botones (Ajustes, menú, ...).
    const header = () =>
      screen.getByRole("button", { name: "Ajustes" }).parentElement!;
    expect(
      within(header()).queryByRole("img", { name: "Silenciado" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    const settings = await screen.findByRole("dialog");
    fireEvent.click(
      within(settings).getByRole("switch", { name: "Silenciar servidor" }),
    );

    expect(
      within(
        await screen.findByRole("tab", { name: "Alpha, silenciado" }),
      ).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
    expect(
      within(header()).getByRole("img", { name: "Silenciado" }),
    ).toBeInTheDocument();
  });
});

describe("opciones del servidor con long press", () => {
  it("en el rail: abre Opciones del servidor, sin entrar, y guarda para ese servidor", async () => {
    const { api } = renderWith(<ServerRail />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    fireEvent.contextMenu(await screen.findByRole("tab", { name: "Beta" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Opciones de Beta")).toBeInTheDocument();
    // Las mismas opciones que en Ajustes del servidor.
    expect(
      within(sheet).getByText(
        "No te avisa de nada en este servidor hasta que lo vuelvas a activar",
      ),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole("radio", { name: "Solo menciones" }),
    ).toHaveTextContent("●");

    fireEvent.click(
      within(sheet).getByRole("switch", { name: "Silenciar servidor" }),
    );
    expect(api.putServer).toHaveBeenCalledWith("s2", {
      level: null,
      muted: true,
    });
    expect(
      await screen.findByRole("tab", { name: "Beta, silenciado" }),
    ).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("en el rail: Ajustes del servidor va primero, cierra la hoja y abre los ajustes de ese servidor", async () => {
    const { api } = renderWith(
      <>
        <RouteProbe />
        <ServerRail />
      </>,
    );
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    const before = currentRoute();
    fireEvent.contextMenu(await screen.findByRole("tab", { name: "Beta" }));
    const sheet = await screen.findByRole("dialog");
    // Primero Ajustes del servidor, después las opciones de notificaciones.
    expect(firstOption(sheet)).toHaveAccessibleName(
      "Ajustes del servidor",
    );
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Ajustes del servidor" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    // Al cerrar los ajustes vuelve a la pantalla en la que estaba.
    expect(currentRoute()).toMatchObject({
      name: "server",
      server: { id: "s2" },
      openSettings: true,
      settingsBack: before,
    });
  });

  it("en el inicio: mantener apretado un servidor abre sus opciones", async () => {
    const { api } = renderWith(<HomeScreen />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    longPress(await screen.findByText("Alpha").then((el) => el.textContent!));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Opciones de Alpha")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("radio", { name: "Todos" }));
    expect(api.putServer).toHaveBeenCalledWith("s1", {
      level: "all",
      muted: false,
    });
  });

  it("en el inicio: Ajustes del servidor abre los ajustes de ese servidor y vuelve al inicio", async () => {
    const { api } = renderWith(
      <>
        <RouteProbe />
        <HomeScreen />
      </>,
    );
    await waitFor(() => expect(api.list).toHaveBeenCalled());

    longPress(await screen.findByText("Alpha").then((el) => el.textContent!));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Ajustes del servidor" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(currentRoute()).toMatchObject({
      name: "server",
      server: { id: "s1" },
      openSettings: true,
      settingsBack: { name: "home" },
    });
  });

  it("en la cabecera: el nombre abre las opciones y la flechita sigue abriendo Ajustes", async () => {
    const { api } = renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");

    longPress("Alpha");
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Opciones de Alpha")).toBeInTheDocument();
    // Arriba de todo, Ajustes del servidor (lo prueba el test siguiente).
    expect(firstOption(sheet)).toHaveAccessibleName(
      "Ajustes del servidor",
    );
    fireEvent.click(
      within(sheet).getByRole("switch", { name: "Silenciar servidor" }),
    );
    expect(api.putServer).toHaveBeenCalledWith("s1", {
      level: null,
      muted: true,
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Un toque en el nombre no hace nada, como antes.
    fireEvent.click(screen.getByText("Alpha"));
    expect(screen.queryByRole("dialog")).toBeNull();

    // La flechita: igual que antes, abre Ajustes del servidor.
    fireEvent.click(screen.getByRole("button", { name: "Menú del servidor" }));
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByText("Ajustes del servidor"),
    ).toBeInTheDocument();
    expect(
      within(settings).getByRole("switch", { name: "Silenciar servidor" }),
    ).toBeChecked();
  });

  it("en la cabecera: Ajustes del servidor de la hoja cierra la hoja y abre los ajustes", async () => {
    renderWith(<ServerScreen server={servers[0]!} />);
    await screen.findByText("# general");

    longPress("Alpha");
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Ajustes del servidor" }),
    );

    expect(screen.queryByText("Opciones de Alpha")).toBeNull();
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByText("Ajustes del servidor"),
    ).toBeInTheDocument();
  });

  it("abierto con openSettings: al cerrar los ajustes vuelve a la pantalla de origen", async () => {
    renderWith(
      <>
        <RouteProbe />
        <ServerScreen
          openSettings
          server={servers[0]!}
          settingsBack={{ name: "home" }}
        />
      </>,
    );
    const settings = await screen.findByRole("dialog");
    expect(
      within(settings).getByText("Ajustes del servidor"),
    ).toBeInTheDocument();

    fireEvent.click(within(settings).getByRole("button", { name: "Cerrar" }));
    expect(currentRoute()).toEqual({ name: "home" });
  });
});

describe("pushDestination: mensajes de canales con nivel Todos", () => {
  it("un push de tipo message abre su canal como una mención", () => {
    expect(
      pushDestination({
        type: "message",
        serverId: SERVER,
        channelId: CHANNEL,
      }),
    ).toEqual({ name: "channel-link", serverId: SERVER, channelId: CHANNEL });
    expect(pushDestination({ type: "message", serverId: SERVER })).toBeNull();
  });
});
