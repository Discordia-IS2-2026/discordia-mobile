import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, serversApi } from "@discordia/core";
import type { ServerSummary } from "@discordia/core";

import { NavigationProvider, routeServerId, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { WordFilterScreen } from "../src/screens/WordFilterScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const server: ServerSummary = {
  id: "server-1",
  name: "Alpha",
  iconUrl: null,
  ownerId: "owner",
};

const initial: Route = { name: "word-filter", server };

/** La pantalla real; los demás destinos solo muestran a dónde se fue. */
function Screen() {
  const { route, go } = useNav();
  useEffect(() => go(initial), [go]);
  return route.name === "word-filter" ? (
    <WordFilterScreen server={route.server} />
  ) : (
    <p>{route.name}</p>
  );
}

const renderScreen = () =>
  render(
    <NavigationProvider>
      <Screen />
    </NavigationProvider>,
  );

const filter = (words: string[]) => ({ serverId: server.id, words, canManage: true });
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText("Palabra a prohibir"), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.spyOn(serversApi, "getWordFilter").mockResolvedValue(filter(["troll"]));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("palabras prohibidas (mobile)", () => {
  it("la ruta pertenece al servidor (se cierra si lo expulsan o lo suspenden)", () => {
    expect(routeServerId({ name: "word-filter", server })).toBe(server.id);
  });

  it("agrega y quita en un borrador y aplica recién al guardar (CA2)", async () => {
    const update = vi
      .spyOn(serversApi, "updateWordFilter")
      .mockImplementation(async (_id, words) => filter(words));
    renderScreen();

    const list = await screen.findByLabelText("Palabras prohibidas");
    expect(within(list).getByText("troll")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    type("  Spoiler ");
    press("Agregar");
    press("Quitar «troll»");
    expect(within(list).getByText("spoiler")).toBeInTheDocument();
    expect(within(list).queryByText("troll")).not.toBeInTheDocument();
    expect(screen.getByText(/Tenés cambios sin guardar/)).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();

    press("Guardar cambios");
    await waitFor(() => expect(update).toHaveBeenCalledWith(server.id, ["spoiler"]));
    expect(await screen.findByText(/Lista actualizada/)).toBeInTheDocument();
    expect(screen.queryByText(/Tenés cambios sin guardar/)).not.toBeInTheDocument();
  });

  it("no agrega frases ni repetidas y explica por qué", async () => {
    renderScreen();
    await screen.findByLabelText("Palabras prohibidas");

    type("dos palabras");
    press("Agregar");
    expect(screen.getByText(/una sola palabra, solo con letras/)).toBeInTheDocument();
    type("TROLL");
    press("Agregar");
    expect(screen.getByText("Esa palabra ya está en la lista.")).toBeInTheDocument();
    expect(screen.queryByText(/Tenés cambios sin guardar/)).not.toBeInTheDocument();
  });

  it("descartar vuelve a la lista guardada", async () => {
    renderScreen();
    await screen.findByLabelText("Palabras prohibidas");

    press("Quitar «troll»");
    expect(screen.getByText("No hay palabras prohibidas.")).toBeInTheDocument();
    press("Descartar");
    expect(screen.getByText("troll")).toBeInTheDocument();
  });

  it("si guardar falla conserva el borrador y muestra el motivo", async () => {
    vi.spyOn(serversApi, "updateWordFilter").mockRejectedValue(
      new ApiError("forbidden", 403, { detail: "forbidden" }),
    );
    renderScreen();
    await screen.findByLabelText("Palabras prohibidas");

    type("spoiler");
    press("Agregar");
    press("Guardar cambios");
    expect(
      await screen.findByText(
        "No tenés permiso para cambiar las palabras prohibidas de este servidor.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("spoiler")).toBeInTheDocument();
    expect(screen.getByText(/Tenés cambios sin guardar/)).toBeInTheDocument();
  });

  it("si no puede cargar la lista ofrece reintentar", async () => {
    const get = vi
      .spyOn(serversApi, "getWordFilter")
      .mockRejectedValueOnce(new ApiError("forbidden", 403, { detail: "forbidden" }))
      .mockResolvedValue(filter(["troll"]));
    renderScreen();

    expect(
      await screen.findByText(
        "No tenés permiso para ver las palabras prohibidas de este servidor.",
      ),
    ).toBeInTheDocument();
    press("Reintentar");
    expect(await screen.findByText("troll")).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("vuelve a Miembros", async () => {
    renderScreen();
    await screen.findByLabelText("Palabras prohibidas");
    press("Volver a miembros");
    expect(screen.getByText("members")).toBeInTheDocument();
  });
});
