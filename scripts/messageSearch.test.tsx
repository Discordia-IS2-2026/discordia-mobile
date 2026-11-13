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
import type { MockInstance } from "vitest";
import {
  clearUserProfilesCache,
  messagesApi,
  serversApi,
  usersApi,
} from "@discordia/core";
import { NavigationProvider, useNav } from "../src/navigation";
import { MessageSearchScreen } from "../src/screens/MessageSearchScreen";

vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Image: ({
    source,
    onError,
  }: {
    source: { uri: string };
    onError?: () => void;
  }) => <img src={source.uri} alt="" onError={onError} />,
  BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const AUTHOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const server = {
  id: "server",
  name: "Servidor de prueba",
  ownerId: AUTHOR,
  iconUrl: null,
};
const result = {
  messageId: "message",
  channelId: "channel",
  authorId: AUTHOR,
  content: "La entrega es mañana",
  edited: false,
  createdAt: "2026-10-16T10:00:00Z",
};
let search: MockInstance<typeof messagesApi.search>;
const renderScreen = () =>
  render(
    <NavigationProvider>
      <MessageSearchScreen server={server} />
    </NavigationProvider>,
  );

beforeEach(() => {
  clearUserProfilesCache();
  search = vi
    .spyOn(messagesApi, "search")
    .mockResolvedValue({ items: [result], nextCursor: null });
  vi.spyOn(serversApi, "listMembers").mockResolvedValue({
    data: [{ userId: AUTHOR, membershipId: "member", joinedAt: "" }],
    nextCursor: null,
  });
  vi.spyOn(serversApi, "listChannels").mockResolvedValue([]);
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: AUTHOR, name: "Ana", avatar_url: null },
  ]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearUserProfilesCache();
});

describe("Mobile server message search", () => {
  function RouteProbe() {
    const { route } = useNav();
    return <output data-testid="search-route">{JSON.stringify(route)}</output>;
  }

  it.each([true, false])(
    "opens the exact search result only when its channel is visible (%s)",
    async (visible) => {
      const channel = {
        id: result.channelId,
        serverId: server.id,
        name: "general",
        type: "TEXT" as const,
        categoryId: null,
        position: 0,
        topic: null,
        createdAt: result.createdAt,
        effectivePermissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
      };
      vi.mocked(serversApi.listChannels).mockResolvedValue(
        visible ? [channel] : [],
      );
      render(
        <NavigationProvider>
          <MessageSearchScreen server={server} />
          <RouteProbe />
        </NavigationProvider>,
      );
      fireEvent.change(screen.getByLabelText("Texto del mensaje"), {
        target: { value: "entrega" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
      const open = await screen.findByRole("button", { name: "Ver mensaje" });
      if (visible) expect(open).not.toHaveAttribute("aria-disabled", "true");
      else expect(open).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(open);
      const route = JSON.parse(screen.getByTestId("search-route").textContent!);
      expect(route).toEqual(
        visible
          ? { name: "channel", server, channel, messageId: result.messageId }
          : { name: "login" },
      );
    },
  );

  it("shows profile photos and initials in the author list, filters by name and selects a member", async () => {
    vi.mocked(serversApi.listMembers).mockResolvedValue({
      data: [AUTHOR, "author-b"].map((userId) => ({
        userId,
        membershipId: userId,
        joinedAt: "",
      })),
      nextCursor: null,
    });
    vi.mocked(usersApi.getByIds).mockResolvedValue([
      { id: AUTHOR, name: "Ana", avatar_url: "https://example.com/ana.png" },
      { id: "author-b", name: "Bruno", avatar_url: null },
    ]);
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Elegir autor" }));
    const popup = screen.getByRole("dialog");
    const ana = await within(popup).findByRole("button", { name: "Ana" });
    expect(within(ana).getByAltText("")).toHaveAttribute(
      "src",
      "https://example.com/ana.png",
    );
    expect(
      within(within(popup).getByRole("button", { name: "Bruno" })).getByText(
        "B",
      ),
    ).toBeInTheDocument();
    fireEvent.change(within(popup).getByLabelText("Buscar autor"), {
      target: { value: "ana" },
    });
    expect(
      within(popup).queryByRole("button", { name: "Bruno" }),
    ).not.toBeInTheDocument();
    fireEvent.click(ana);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: "Elegir autor" })).getByAltText(
        "",
      ),
    ).toHaveAttribute("src", "https://example.com/ana.png");
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await waitFor(() =>
      expect(search).toHaveBeenCalledWith(
        "server",
        { q: undefined, authorId: AUTHOR, cursor: undefined },
        expect.any(AbortSignal),
      ),
    );
  });

  it("uses initials if an avatar fails and allows removing the author filter", async () => {
    vi.mocked(usersApi.getByIds).mockResolvedValue([
      { id: AUTHOR, name: "Ana", avatar_url: "https://example.com/ana.png" },
    ]);
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Elegir autor" }));
    const popup = screen.getByRole("dialog");
    const ana = await within(popup).findByRole("button", { name: "Ana" });
    fireEvent.error(within(ana).getByAltText(""));
    expect(within(ana).getByText("A")).toBeInTheDocument();
    fireEvent.click(ana);
    fireEvent.click(screen.getByRole("button", { name: "Elegir autor" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Todos los autores",
      }),
    );
    expect(
      screen.getByRole("button", { name: "Elegir autor" }),
    ).toHaveTextContent("Todos los autores");
    expect(search).not.toHaveBeenCalled();
  });

  it("searches by text and displays returned messages", async () => {
    renderScreen();
    fireEvent.change(screen.getByLabelText("Texto del mensaje"), {
      target: { value: "entrega" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(await screen.findByText(result.content)).toBeInTheDocument();
    expect(search).toHaveBeenCalledWith(
      "server",
      { q: "entrega", authorId: undefined, cursor: undefined },
      expect.any(AbortSignal),
    );
  });
  it("chooses an author by name, supports author-only and combines filters", async () => {
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Elegir autor" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Ana" }));
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await waitFor(() =>
      expect(search).toHaveBeenCalledWith(
        "server",
        { q: undefined, authorId: AUTHOR, cursor: undefined },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.change(screen.getByLabelText("Texto del mensaje"), {
      target: { value: "entrega" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith(
        "server",
        { q: "entrega", authorId: AUTHOR, cursor: undefined },
        expect.any(AbortSignal),
      ),
    );
  });
  it("shows no results only after a successful empty search", async () => {
    search.mockResolvedValue({ items: [], nextCursor: null });
    renderScreen();
    expect(
      screen.queryByText("No se encontraron mensajes."),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Texto del mensaje"), {
      target: { value: "inexistente" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(
      await screen.findByText("No se encontraron mensajes."),
    ).toBeInTheDocument();
  });
  it("distinguishes service failures from empty results and retries", async () => {
    search
      .mockRejectedValueOnce(new Error("Servicio no disponible"))
      .mockResolvedValueOnce({ items: [result], nextCursor: null });
    renderScreen();
    fireEvent.change(screen.getByLabelText("Texto del mensaje"), {
      target: { value: "entrega" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await screen.findByRole("alert");
    expect(
      screen.queryByText("No se encontraron mensajes."),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(result.content)).toBeInTheDocument();
  });
});
