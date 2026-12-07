import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import {
  ApiError,
  clearUserProfilesCache,
  messagesApi,
  serversApi,
  usersApi,
} from "@discordia/core";
import type { ServerMediaItem } from "@discordia/core";
import { Linking } from "react-native";

import { NavigationProvider, useNav } from "../src/navigation";
import { ServerMediaScreen } from "../src/screens/ServerMediaScreen";
import { findByRoleName, getAllByRoleName, getByRoleName } from "./fastQueries";
import { pressHardwareBack } from "./nativeTestHost";

vi.mock("react-native", async () => await import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const AUTHOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const server = { id: "server", name: "Facultad", ownerId: AUTHOR, iconUrl: null };
const channel = {
  id: "channel",
  serverId: server.id,
  name: "general",
  type: "TEXT" as const,
  categoryId: null,
  position: 0,
  topic: null,
  createdAt: "2026-11-01T00:00:00Z",
  effectivePermissions: ["VIEW_CHANNEL"],
};
const item = (name: string, contentType: string): ServerMediaItem => ({
  messageId: `msg-${name}`,
  channelId: channel.id,
  authorId: AUTHOR,
  createdAt: "2026-11-20T12:00:00Z",
  attachment: { url: `http://media/attachment/${name}`, name, contentType, sizeBytes: 2048 },
});

function RouteProbe() {
  const { route } = useNav();
  return <output data-testid="route">{JSON.stringify(route)}</output>;
}
const renderScreen = (kind?: "image" | "video" | "file") =>
  render(
    <NavigationProvider>
      <ServerMediaScreen kind={kind} server={server} />
      <RouteProbe />
    </NavigationProvider>,
  );
const route = () => JSON.parse(screen.getByTestId("route").textContent!);

let list: MockInstance<typeof messagesApi.listServerMedia>;
beforeEach(() => {
  clearUserProfilesCache();
  list = vi.spyOn(messagesApi, "listServerMedia").mockImplementation(async (_s, { kind }) => ({
    items:
      kind === "image"
        ? [item("foto.png", "image/png"), item("otra.jpg", "image/jpeg")]
        : kind === "video"
          ? [item("clip.mp4", "video/mp4")]
          : [item("tp.pdf", "application/pdf")],
    nextCursor: null,
  }));
  vi.spyOn(serversApi, "listChannels").mockResolvedValue([channel]);
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([{ id: AUTHOR, name: "Ana", avatar_url: null }]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearUserProfilesCache();
});

describe("Galería multimedia (mobile)", () => {
  it("arranca en Imágenes con la grilla y abre la imagen con el sistema", async () => {
    const open = vi.spyOn(Linking, "openURL");
    renderScreen();

    const tile = await findByRoleName("button", "Ver foto.png, de Ana");
    expect(getByRoleName("tab", "Imágenes")).toHaveAttribute("aria-selected", "true");
    expect(getAllByRoleName("button", /^Ver .*, de Ana$/)).toHaveLength(2);
    expect(list).toHaveBeenCalledWith("server", { kind: "image", cursor: undefined }, expect.any(AbortSignal));

    fireEvent.click(tile);
    expect(open).toHaveBeenCalledWith("http://media/attachment/foto.png");
  });

  it("mantener apretada una imagen lleva a su mensaje", async () => {
    renderScreen();
    const tile = await findByRoleName("button", "Ver foto.png, de Ana");
    await waitFor(() => expect(serversApi.listChannels).toHaveBeenCalled());
    await Promise.resolve();

    fireEvent.contextMenu(tile);

    await waitFor(() =>
      expect(route()).toEqual({ name: "channel", server, channel, messageId: "msg-foto.png" }),
    );
  });

  it("cambia de pestaña: videos con reproducir, sin precargar", async () => {
    const open = vi.spyOn(Linking, "openURL");
    renderScreen();
    await findByRoleName("button", "Ver foto.png, de Ana");

    fireEvent.click(screen.getByRole("tab", { name: "Videos" }));

    const play = await screen.findByRole("button", { name: "Reproducir clip.mp4" });
    expect(document.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ver foto.png, de Ana" })).toBeNull();
    fireEvent.click(play);
    expect(open).toHaveBeenCalledWith("http://media/attachment/clip.mp4");
  });

  it("archivos: autor, canal, tamaño y Ver mensaje", async () => {
    renderScreen("file");

    expect(await screen.findByText("tp.pdf")).toBeInTheDocument();
    expect(await screen.findByText(/Ana · #general/)).toBeInTheDocument();
    expect(screen.getByText("2 KB")).toBeInTheDocument();

    const link = screen.getByRole("button", { name: "Ver el mensaje de tp.pdf" });
    await waitFor(() => expect(link).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(link);
    expect(route()).toEqual({ name: "channel", server, channel, messageId: "msg-tp.pdf" });
  });

  it("vacío: avisa según la pestaña", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null });
    renderScreen("video");
    expect(await screen.findByText("Todavía no se mandaron videos.")).toBeInTheDocument();
  });

  it("pagina con Cargar más", async () => {
    list
      .mockResolvedValueOnce({ items: [item("a.png", "image/png")], nextCursor: "c1" })
      .mockResolvedValueOnce({ items: [item("b.png", "image/png")], nextCursor: null });
    renderScreen();

    fireEvent.click(await screen.findByRole("button", { name: "Cargar más" }));

    expect(await screen.findByRole("button", { name: "Ver b.png, de Ana" })).toBeInTheDocument();
    expect(list.mock.calls.at(-1)![1]).toEqual({ kind: "image", cursor: "c1" });
  });

  it("un error se puede reintentar", async () => {
    list.mockRejectedValueOnce(new ApiError("caído", 503, null));
    renderScreen("file");

    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("tp.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("atrás (flecha o botón de Android) vuelve al servidor", async () => {
    renderScreen();
    await findByRoleName("button", "Ver foto.png, de Ana");

    let handled = false;
    act(() => {
      handled = pressHardwareBack();
    });
    expect(handled).toBe(true);
    expect(route()).toEqual({ name: "server", server });

    cleanup();
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Volver al servidor" }));
    expect(route()).toEqual({ name: "server", server });
  });
});
