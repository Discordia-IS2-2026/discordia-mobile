import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  configureDiscordia,
  createMemoryStorage,
  messagesApi,
  serversApi,
  storeSession,
} from "@discordia/core";
import type {
  AuthContextValue,
  Message,
  ServerSummary,
  VisibleChannel,
} from "@discordia/core";
import { NavigationProvider, useNav } from "../src/navigation";
import { ChannelScreen } from "../src/screens/ChannelScreen";
import { useVisibleChannels } from "../src/useVisibleChannels";
import { resolveChannelLink } from "../src/channelLink";
import { setAppState } from "./nativeTestHost";
import { ServerScreen } from "../src/screens/ServerScreen";

vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({ status: "idle", activeChannel: null, join: vi.fn() }),
}));

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@discordia/core", async (original) => {
  const core = await original<typeof import("@discordia/core")>();
  return {
    ...core,
    // Real conversation/API/403 handling, only replace the socket transport.
    useChannelRealtime: (
      id: string | undefined,
      options: import("@discordia/core").ChannelConversationOptions,
    ) => ({
      ...core.useChannelConversation(id, options),
      isConnected: true,
      connectionError: null,
      typingUserIds: [],
      notifyTyping: () => {},
    }),
    useUnread: () => ({
      markChannelRead: vi.fn(),
      setActiveChannel: vi.fn(),
      isChannelUnread: () => false,
      channelMentionCount: () => 0,
      unreadServerIds: new Set(),
      totalMentionCount: 0,
      totalDirectUnreadCount: 0,
    }),
    useVoicePresence: () => ({ presence: {} }),
    useServerOrderRealtime: () => undefined,
    useUserProfiles: () => ({}),
    useServerMembers: () => ({ members: [] }),
    useServerRoles: () => ({ roles: [] }),
    useServerPermissions: () => ({ permissions: null }),
    useMentionNotifications: () => ({ mentions: [], dismissAll: vi.fn() }),
  };
});

const actor = (id = "me"): AuthContextValue => ({
  user: {
    id,
    name: "Ana",
    email: "test@example.test",
    role: "user",
    created_at: "",
  },
  accessToken: "token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
});
const server: ServerSummary = {
  id: "server",
  name: "Comunidad",
  ownerId: "owner",
  iconUrl: null,
};
const channel: VisibleChannel = {
  id: "channel",
  serverId: server.id,
  name: "general",
  type: "TEXT",
  categoryId: null,
  position: 0,
  topic: null,
  createdAt: "",
  effectivePermissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
};
const history: Message = {
  messageId: "message",
  channelId: channel.id,
  authorId: "other",
  content: "Historial visible",
  createdAt: "2026-10-20T00:00:00Z",
  edited: false,
  deleted: false,
  mentions: [],
  reactionsCount: 0,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function ChannelRoute() {
  const { route } = useNav();
  return route.name === "server" ? (
    <span>Inicio del servidor</span>
  ) : (
    <ChannelScreen channel={channel} server={server} />
  );
}
const auth = actor();
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AuthContext.Provider value={auth}>
    <NavigationProvider>{children}</NavigationProvider>
  </AuthContext.Provider>
);
const open = () => render(<ChannelRoute />, { wrapper });
const input = () =>
  screen.getByRole("textbox", { name: "Mensaje para #general" });
const sendButton = () => screen.getByRole("button", { name: "Enviar" });
const foreground = () =>
  act(() => {
    setAppState("background");
    setAppState("active");
  });

beforeEach(() => {
  configureDiscordia({
    apiUrl: "https://example.test",
    messagingUrl: "https://example.test",
    storage: createMemoryStorage(),
  });
  storeSession({
    user: auth.user!,
    access_token: "token",
    refresh_token: "refresh",
    expires_in: 3600,
  });
  setAppState("active");
  vi.spyOn(serversApi, "listChannels").mockResolvedValue([channel]);
  vi.spyOn(serversApi, "list").mockResolvedValue([server]);
  vi.spyOn(serversApi, "listCategories").mockResolvedValue([]);
  vi.spyOn(messagesApi, "getHistory").mockResolvedValue({
    items: [history],
    nextCursor: null,
  });
  vi.spyOn(messagesApi, "send").mockResolvedValue({
    ...history,
    messageId: "sent",
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Mobile effective channel access", () => {
  it("shows only the server-filtered channels, retaining categories and voice rows", async () => {
    vi.mocked(serversApi.listCategories).mockResolvedValue([
      {
        id: "category",
        serverId: server.id,
        name: "Comunidad pública",
        position: 0,
        createdAt: "",
      },
    ]);
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, categoryId: "category" },
      {
        ...channel,
        id: "voice",
        name: "charla",
        type: "VOICE",
        effectivePermissions: ["VIEW_CHANNEL", "CONNECT_VOICE"],
      },
    ]);
    render(<ServerScreen server={server} />, { wrapper });
    await screen.findByText("# general");
    expect(screen.getByText("Comunidad pública")).toBeInTheDocument();
    expect(screen.getByText("🔊 charla")).toBeInTheDocument();
    expect(serversApi.listChannels).toHaveBeenCalledTimes(1);
    vi.mocked(serversApi.listChannels).mockResolvedValue([]);
    foreground();
    await waitFor(() => expect(screen.queryByText("# general")).toBeNull());
    expect(screen.queryByText("🔊 charla")).toBeNull();
    await screen.findByText("No hay canales visibles en este servidor.");
  });

  it("retains navigation rows on a transient server-list failure and offers retry", async () => {
    render(<ServerScreen server={server} />, { wrapper });
    await screen.findByText("# general");
    vi.mocked(serversApi.listChannels).mockRejectedValueOnce(
      new Error("offline"),
    );
    foreground();
    await screen.findByText(
      "No pudimos comprobar el acceso a los canales. Intentá nuevamente.",
    );
    expect(screen.getByText("# general")).toBeInTheDocument();
    expect(
      screen.queryByText("No hay canales visibles en este servidor."),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() =>
      expect(
        screen.queryByText(
          "No pudimos comprobar el acceso a los canales. Intentá nuevamente.",
        ),
      ).toBeNull(),
    );
    expect(screen.getByText("# general")).toBeInTheDocument();
  });
  it("loads history only after the server snapshot, permits sends and keeps the channel name updated", async () => {
    const pending = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(pending.promise);
    open();
    expect(screen.getByRole("progressbar", { name: "Cargando canal" })).toBeInTheDocument();
    expect(screen.getByText("Cargando canal...")).toBeInTheDocument();
    expect(screen.queryByText(/Comprobando acceso al canal/)).toBeNull();
    expect(screen.getByRole("button", { name: "Volver" })).toHaveTextContent("Volver");
    expect(messagesApi.getHistory).not.toHaveBeenCalled();
    await act(async () => pending.resolve([channel]));
    await screen.findByText(history.content);
    fireEvent.change(input(), { target: { value: "Hola" } });
    fireEvent.click(sendButton());
    await waitFor(() =>
      expect(messagesApi.send).toHaveBeenCalledWith(
        channel.id,
        expect.objectContaining({ content: "Hola" }),
      ),
    );
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, name: "anuncios" },
    ]);
    foreground();
    await screen.findByRole("textbox", { name: "Mensaje para #anuncios" });
  });

  it("allows going back from the transient loading state and recovers from an initial access check error", async () => {
    const pending = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(pending.promise);
    const loadingView = open();
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    await screen.findByText("Inicio del servidor");
    expect(messagesApi.getHistory).not.toHaveBeenCalled();
    loadingView.unmount();

    vi.mocked(serversApi.listChannels).mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos comprobar el acceso a los canales. Intentá nuevamente.",
    );
    expect(screen.queryByText("Cargando canal...")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Volver" })).toHaveTextContent("Volver");
    expect(messagesApi.getHistory).not.toHaveBeenCalled();

    const retryPending = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(retryPending.promise);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar comprobación" }));
    expect(screen.getByRole("progressbar", { name: "Cargando canal" })).toBeInTheDocument();
    expect(screen.getByText("Cargando canal...")).toBeInTheDocument();
    await act(async () => retryPending.resolve([channel]));
    await screen.findByText(history.content);
  });

  it("keeps history but locks the integrated composer without SEND_MESSAGES", async () => {
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, effectivePermissions: ["VIEW_CHANNEL"] },
    ]);
    open();
    await screen.findByText(history.content);
    expect(input()).toBeDisabled();
    expect(input()).toHaveAttribute(
      "placeholder",
      "No podés enviar mensajes en #general",
    );
    // Como en la web: sin nada escrito no hay Enviar, y Emojis se ve deshabilitado.
    expect(screen.queryByRole("button", { name: "Enviar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Emojis y GIFs" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByText("⊘")).toBeInTheDocument();
    expect(
      screen.queryByText("No tenés permiso para enviar mensajes en este canal"),
    ).toBeNull();
    expect(messagesApi.send).not.toHaveBeenCalled();
  });

  it("does not open absent channels, including external links", async () => {
    vi.mocked(serversApi.listChannels).mockResolvedValue([]);
    open();
    await screen.findByText("Inicio del servidor");
    expect(messagesApi.getHistory).not.toHaveBeenCalled();
    expect((await resolveChannelLink(server.id, channel.id)).ok).toBe(false);
  });

  it("unmounts history immediately after a successful revocation refresh", async () => {
    open();
    await screen.findByText(history.content);
    vi.mocked(serversApi.listChannels).mockResolvedValue([]);
    foreground();
    await screen.findByText("Inicio del servidor");
    expect(screen.queryByText(history.content)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("preserves drafts on revocation of SEND, blocks retries and never auto-sends on restoration", async () => {
    vi.mocked(messagesApi.send).mockRejectedValueOnce(new Error("offline"));
    open();
    await screen.findByText(history.content);
    fireEvent.change(input(), { target: { value: "Fallido" } });
    fireEvent.click(sendButton());
    const retry = await screen.findByRole("button", {
      name: "Reintentar envío",
    });
    fireEvent.change(input(), { target: { value: "Borrador" } });
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, effectivePermissions: ["VIEW_CHANNEL"] },
    ]);
    foreground();
    await waitFor(() =>
      expect(input()).toHaveAttribute(
        "placeholder",
        "No podés enviar mensajes en #general",
      ),
    );
    expect(input()).toHaveValue("Borrador");
    expect(retry).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(retry);
    expect(messagesApi.send).toHaveBeenCalledTimes(1);
    vi.mocked(serversApi.listChannels).mockResolvedValue([channel]);
    foreground();
    await waitFor(() => expect(input()).toBeEnabled());
    expect(input()).toHaveValue("Borrador");
    expect(messagesApi.send).toHaveBeenCalledTimes(1);
  });

  it("preserves both history and draft on network errors, with a manual recovery", async () => {
    open();
    await screen.findByText(history.content);
    fireEvent.change(input(), { target: { value: "Conservar" } });
    vi.mocked(serversApi.listChannels).mockRejectedValueOnce(
      new Error("offline"),
    );
    foreground();
    await screen.findByText(
      "No pudimos comprobar los permisos. Tu borrador está conservado.",
    );
    expect(input()).toHaveValue("Conservar");
    expect(input()).toBeDisabled();
    expect(screen.getByText(history.content)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Reintentar comprobación" }),
    );
    await waitFor(() => expect(input()).toBeEnabled());
    expect(input()).toHaveValue("Conservar");
  });

  it("fences pre-403 snapshots, restores rejected text, and only releases the latch after a fresh successful read", async () => {
    const send = deferred<Message>();
    const stale = deferred<VisibleChannel[]>();
    const fresh = deferred<VisibleChannel[]>();
    vi.mocked(messagesApi.send).mockReturnValueOnce(send.promise);
    open();
    await screen.findByText(history.content);
    fireEvent.change(input(), { target: { value: "Rechazado" } });
    fireEvent.click(sendButton());
    fireEvent.change(input(), { target: { value: "Nuevo texto" } });
    vi.mocked(serversApi.listChannels)
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise);
    foreground();
    await act(async () => send.reject(new ApiError("forbidden", 403, null)));
    await waitFor(() => expect(input()).toHaveValue("Rechazado\nNuevo texto"));
    await act(async () => stale.resolve([channel]));
    expect(input()).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Reintentar envío" }),
    ).toBeNull();
    await act(async () => fresh.reject(new Error("offline")));
    expect(input()).toBeDisabled();
    expect(input()).toHaveValue("Rechazado\nNuevo texto");
    fireEvent.click(
      screen.getByRole("button", { name: "Reintentar comprobación" }),
    );
    await waitFor(() => expect(input()).toBeEnabled());
    expect(messagesApi.send).toHaveBeenCalledTimes(1);
  });

  it("uses the same 403 policy on a failed-message retry", async () => {
    const refreshed = deferred<VisibleChannel[]>();
    vi.mocked(messagesApi.send)
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new ApiError("forbidden", 403, null));
    open();
    await screen.findByText(history.content);
    fireEvent.change(input(), { target: { value: "Reintentar borrador" } });
    fireEvent.click(sendButton());
    const retry = await screen.findByRole("button", {
      name: "Reintentar envío",
    });
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(refreshed.promise);
    fireEvent.click(retry);
    await waitFor(() => expect(input()).toHaveValue("Reintentar borrador"));
    expect(input()).toBeDisabled();
    expect(screen.queryByText("forbidden")).toBeNull();
  });

  it("fails closed if effectivePermissions is missing, and the voice chat also requires SEND_MESSAGES", async () => {
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, effectivePermissions: undefined! },
    ]);
    const rendered = open();
    await screen.findByText(history.content);
    expect(input()).toBeDisabled();
    rendered.unmount();
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, type: "VOICE", effectivePermissions: ["VIEW_CHANNEL"] },
    ]);
    const voiceOnly = open();
    await screen.findByText(history.content);
    expect(input()).toBeDisabled();
    voiceOnly.unmount();
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      {
        ...channel,
        type: "VOICE",
        effectivePermissions: ["VIEW_CHANNEL", "CONNECT_VOICE", "SEND_MESSAGES"],
      },
    ]);
    open();
    await screen.findByText(history.content);
    await waitFor(() => expect(input()).toBeEnabled());
  });
});

describe("Mobile channel snapshot races", () => {
  it("discards responses from previous servers and keeps one query per server, not per channel", async () => {
    const old = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(old.promise);
    const { result, rerender } = renderHook(
      ({ serverId }) => {
        return useVisibleChannels(serverId);
      },
      {
        initialProps: { serverId: server.id },
        wrapper: ({ children }) => (
          <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
        ),
      },
    );
    const other = { ...channel, id: "other", serverId: "second" };
    vi.mocked(serversApi.listChannels).mockResolvedValue([other]);
    rerender({ serverId: "second" });
    await waitFor(() => expect(result.current.channels).toEqual([other]));
    await act(async () => old.resolve([channel]));
    expect(result.current.channels).toEqual([other]);
    expect(serversApi.listChannels).toHaveBeenCalledTimes(2);
  });

  it("isolates a changed account while its previous request is still pending", async () => {
    const old = deferred<VisibleChannel[]>();
    const fresh = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels)
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(fresh.promise);
    let currentAuth = auth;
    const { result, rerender } = renderHook(
      () => useVisibleChannels(server.id),
      {
        wrapper: ({ children }) => (
          <AuthContext.Provider value={currentAuth}>
            {children}
          </AuthContext.Provider>
        ),
      },
    );
    currentAuth = actor("someone-else");
    rerender();
    expect(result.current.channels).toEqual([]);
    expect(result.current.verified).toBe(false);
    await act(async () => fresh.resolve([]));
    await act(async () => old.resolve([channel]));
    expect(result.current.channels).toEqual([]);
    expect(result.current.verified).toBe(true);
  });

  it("refreshes through the existing Core invalidation after administrative writes", async () => {
    const { result } = renderHook(() => useVisibleChannels(server.id), {
      wrapper,
    });
    await waitFor(() => expect(result.current.verified).toBe(true));
    vi.mocked(serversApi.listChannels).mockResolvedValue([
      { ...channel, effectivePermissions: ["VIEW_CHANNEL"] },
    ]);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    await act(async () => {
      await serversApi.deleteRole(server.id, "role");
    });
    await waitFor(() =>
      expect(result.current.channels[0]?.effectivePermissions).toEqual([
        "VIEW_CHANNEL",
      ]),
    );
    expect(serversApi.listChannels).toHaveBeenCalledTimes(2);
  });

  it("coalesces ordinary refreshes and detaches foreground listeners on unmount", async () => {
    const pending = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels).mockReturnValueOnce(pending.promise);
    const { result, unmount } = renderHook(
      () => useVisibleChannels(server.id),
      { wrapper },
    );
    const first = result.current.refresh();
    expect(result.current.refresh()).toBe(first);
    expect(serversApi.listChannels).toHaveBeenCalledTimes(1);
    unmount();
    foreground();
    await act(async () => pending.resolve([channel]));
    expect(await first).toBe(false);
    expect(serversApi.listChannels).toHaveBeenCalledTimes(1);
  });

  it("ignores superseded requests even if abort is ignored and does not erase a good snapshot on failure", async () => {
    const { result } = renderHook(() => useVisibleChannels(server.id), {
      wrapper,
    });
    await waitFor(() => expect(result.current.verified).toBe(true));
    const old = deferred<VisibleChannel[]>();
    vi.mocked(serversApi.listChannels)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce([]);
    act(() => {
      void result.current.refresh(true);
    });
    await act(async () => {
      await result.current.refresh(true);
    });
    await act(async () => old.resolve([channel]));
    expect(result.current.channels).toEqual([]);
    vi.mocked(serversApi.listChannels).mockRejectedValueOnce(
      new Error("offline"),
    );
    await act(async () => {
      await result.current.refresh(true);
    });
    expect(result.current.channels).toEqual([]);
    expect(result.current.error).not.toBeNull();
    expect(result.current.isReady()).toBe(false);
  });
});
