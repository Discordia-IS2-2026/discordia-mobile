import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, clearServerTemplatesCache } from "@discordia/core";
import type { AuthContextValue, Server, ServerTemplate } from "@discordia/core";

import { CreateServerModal } from "../src/components/CreateServerModal";
import { NavigationProvider, useNav } from "../src/navigation";
import { ServersProvider } from "../src/servers";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  listTemplates: vi.fn(),
  preview: vi.fn(),
}));
vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@discordia/core")>();
  // useServerTemplates usa serversApi desde adentro de core: se reemplaza en el
  // objeto original (el mismo que importa core) y no solo en el export.
  actual.serversApi.listTemplates = mocks.listTemplates;
  return {
    ...actual,
    serversApi: {
      ...actual.serversApi,
      list: mocks.list,
      create: mocks.create,
      listTemplates: mocks.listTemplates,
    },
    invitesApi: { ...actual.invitesApi, preview: mocks.preview },
  };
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

const created = { id: "s9", name: "Comunidad de Ana" } as Server;

const backendStudy: ServerTemplate = {
  id: "study",
  title: "Grupo de estudio",
  emoji: "🍎",
  description: "Reglas y recursos.",
  uncategorized: [],
  categories: [
    {
      name: "Información",
      channels: [{ name: "bienvenida-y-reglas", type: "TEXT" }],
    },
    {
      name: "Canales de voz",
      channels: [{ name: "Sala de estudio 1", type: "VOICE" }],
    },
  ],
};

function RouteProbe() {
  const { route } = useNav();
  return <span data-testid="route">{route.name}</span>;
}

const onClose = vi.fn();
const renderModal = () =>
  render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <ServersProvider>
          <RouteProbe />
          <CreateServerModal onClose={onClose} />
        </ServersProvider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  mocks.list.mockResolvedValue([]);
  mocks.create.mockResolvedValue(created);
  // Por defecto el backend no responde: se usa el respaldo local.
  mocks.listTemplates.mockRejectedValue(new Error("offline"));
});
afterEach(() => {
  cleanup();
  clearServerTemplatesCache();
  vi.clearAllMocks();
});

describe("crear servidor con plantillas (mobile)", () => {
  it("muestra la plantilla personalizada, las cuatro predeterminadas y unirse", () => {
    renderModal();
    expect(screen.getByText("Crea tu servidor")).toBeInTheDocument();
    for (const title of [
      "Crear mi plantilla",
      "Juegos",
      "A mis amigos",
      "Grupo de estudio",
      "Club escolar",
      "Únete a un servidor",
    ]) {
      expect(screen.getByRole("button", { name: title })).toBeInTheDocument();
    }
  });

  it("crea con la plantilla elegida, el nombre sugerido y la vista previa del backend", async () => {
    mocks.listTemplates.mockResolvedValue([backendStudy]);
    renderModal();
    await waitFor(() => expect(mocks.listTemplates).toHaveBeenCalled());
    press("Grupo de estudio");
    expect(screen.getByText("Cuéntanos más acerca de tu servidor")).toBeInTheDocument();
    press("Para un club o comunidad");

    expect(screen.getByText("Personaliza tu servidor")).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre del servidor")).toHaveValue("Comunidad de Ana");
    const preview = await screen.findByLabelText("Canales que se van a crear");
    expect(preview).toHaveTextContent("INFORMACIÓN");
    expect(preview).toHaveTextContent("# bienvenida-y-reglas");
    expect(preview).toHaveTextContent("🔊 Sala de estudio 1");

    press("Crear");
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({ name: "Comunidad de Ana", template: "study" }),
    );
    await waitFor(() => expect(screen.getByTestId("route")).toHaveTextContent("server"));
    expect(onClose).toHaveBeenCalled();
  });

  it("sin backend usa el respaldo: omitir, sin vista previa y plantilla personalizada", async () => {
    renderModal();
    press("Crear mi plantilla");
    press("Omitir esta pregunta");
    expect(screen.getByLabelText("Nombre del servidor")).toHaveValue("Servidor de Ana");
    expect(screen.queryByLabelText("Canales que se van a crear")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nombre del servidor"), {
      target: { value: "  Los pibes  " },
    });
    press("Crear");
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({ name: "Los pibes", template: "custom" }),
    );
  });

  it("Atrás vuelve paso a paso y deja cambiar la plantilla", async () => {
    renderModal();
    press("Juegos");
    press("Para mí y mis amigos");
    press("Atrás");
    expect(screen.getByText("Cuéntanos más acerca de tu servidor")).toBeInTheDocument();
    press("Atrás");
    expect(screen.getByText("Crea tu servidor")).toBeInTheDocument();
    press("Club escolar");
    press("Para mí y mis amigos");
    press("Crear");
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({ name: "Servidor de Ana", template: "school" }),
    );
  });

  it("muestra el error del backend y deja reintentar", async () => {
    mocks.create.mockRejectedValueOnce(new Error("boom"));
    renderModal();
    press("A mis amigos");
    press("Omitir esta pregunta");
    press("Crear");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Crear" })).not.toHaveAttribute("aria-disabled");
  });

  it("no deja crear sin nombre", () => {
    renderModal();
    press("Juegos");
    press("Omitir esta pregunta");
    fireEvent.change(screen.getByLabelText("Nombre del servidor"), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "Crear" })).toHaveAttribute("aria-disabled", "true");
  });

  it("Únete abre el modal de unirse y su flecha vuelve a las plantillas", () => {
    renderModal();
    press("Únete a un servidor");
    expect(screen.getByText("Unirse a un servidor")).toBeInTheDocument();
    expect(screen.queryByText("Crea tu servidor")).not.toBeInTheDocument();
    press("Atrás");
    expect(screen.getByText("Crea tu servidor")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grupo de estudio" })).toBeInTheDocument();
  });

  it("Cerrar cierra sin preguntar si no se editó el nombre", () => {
    renderModal();
    press("Juegos");
    press("Omitir esta pregunta");
    press("Cerrar");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
