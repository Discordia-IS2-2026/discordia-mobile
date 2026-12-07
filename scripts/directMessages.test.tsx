import "@testing-library/jest-dom/vitest";
import { useEffect } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectInvertedColumn } from './invertedCellAssertions';
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthContext,
  billingApi,
  PresenceContext,
  UnreadContext,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  removeStoredSession,
  storeSession,
  serversApi,
  resetEmojiCache,
} from "@discordia/core";
import type {
  AuthContextValue,
  DirectConversation,
  DirectMessage,
  ServerSummary,
  UnreadContextValue,
  UserPresenceStatus,
} from "@discordia/core";
import { messageTooLongNotice } from "../src/components/MessageTooLongNotice";
import { DirectMessagesProvider } from "../src/directMessages";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { DirectMessageScreen } from "../src/screens/DirectMessageScreen";
import { DirectMessagesScreen } from "../src/screens/DirectMessagesScreen";
import { HomeScreen } from "../src/screens/HomeScreen";
import { MembersScreen } from "../src/screens/MembersScreen";
import { listScrolls, messageListState, scrollList, setVisibleListKeys } from "./nativeTestHost";

interface TestSocket {
  handlers: Map<string, (...args: unknown[]) => void>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  connected: boolean;
}
const mocks = vi.hoisted(() => {
  vi.resetModules();
  return {
    sockets: [] as TestSocket[],
    io: vi.fn(),
    alert: vi.fn(),
    appListeners: new Set<(state: string) => void>(),
    backListeners: new Set<() => boolean>(),
    appState: "active",
  };
});
vi.mock("socket.io-client", () => ({ io: mocks.io }));
vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
  AppState: {
    get currentState() {
      return mocks.appState;
    },
    addEventListener: (_name: string, listener: (state: string) => void) => {
      mocks.appListeners.add(listener);
      return { remove: () => mocks.appListeners.delete(listener) };
    },
  },
  BackHandler: {
    addEventListener: (_name: string, listener: () => boolean) => {
      mocks.backListeners.add(listener);
      return { remove: () => mocks.backListeners.delete(listener) };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// El chat directo usa la voz para el boton "Llamar"; aca no se monta el VoiceProvider.
const voiceMock = vi.hoisted(() => ({
  value: {
    activeCall: null as unknown,
    status: "idle",
    startCall: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("../src/voice/useVoice", () => ({ useVoice: () => voiceMock.value }));
// Elegir "Archivo" al adjuntar devuelve un .txt, sin abrir el selector nativo.
vi.mock("../src/attachmentPicker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/attachmentPicker")>()),
  pickDocumentAttachments: async () => ({
    files: [
      { id: "file-1", name: "notas.txt", contentType: "text/plain", sizeBytes: 12, body: null },
    ],
    problem: null,
  }),
}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CHAT = "dddddddd-dddd-5ddd-8ddd-dddddddddddd";
const OTHER_CHAT = "eeeeeeee-eeee-5eee-8eee-eeeeeeeeeeee";
const initial: DirectMessage = {
  conversationId: CHAT,
  messageId: "581d3c50-bccb-11f1-8de9-0242ac120002",
  authorId: A,
  content: "Mensaje privado inicial",
  edited: false,
  deleted: false,
  reactionsCount: 0,
  createdAt: "2026-10-08T15:00:00.000Z",
};
const conversation: DirectConversation = {
  conversationId: CHAT,
  participantIds: [A, B],
  createdAt: initial.createdAt,
};
const auth: AuthContextValue = {
  user: {
    id: A,
    name: "Ana",
    email: "ana@test.local",
    role: "user",
    created_at: initial.createdAt,
  },
  accessToken: "mobile-access",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};
const server: ServerSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  ownerId: A,
  name: "Discordia",
  iconUrl: null,
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
let inbox: DirectConversation[];
let messages: DirectMessage[];
let reactions: { emoji: string; userIds: string[]; count: number }[];
let requests: {
  path: string;
  method: string;
  body: Record<string, unknown> | null;
  authorization: string | null;
  cursor: string | null;
}[];
let failSend: boolean;
let ownBlocks: Set<string>;
let peerBlocks: Set<string>;
let failBlockLookup: boolean;
let failBlockChange: boolean;
let historyError: boolean;
let inboxError: boolean;
let forbidden: boolean;
let moreInbox: boolean;
let moreHistory: boolean;
let deferredHistory: Promise<Response> | null;

function Navigator({ initialRoute }: { initialRoute: Route }) {
  const { route, go } = useNav();
  useEffect(() => {
    go(initialRoute);
  }, [initialRoute, go]);
  return (
    <>
      <span data-testid="route">
        {route.name === "direct-message"
          ? `${route.name}:${route.conversationId ?? route.recipientId}`
          : route.name}
      </span>
      {route.name === "home" ? (
        <HomeScreen />
      ) : route.name === "members" ? (
        <MembersScreen server={route.server} />
      ) : route.name === "direct-messages" ? (
        <DirectMessagesScreen />
      ) : route.name === "direct-message" ? (
        <DirectMessageScreen
          key={route.conversationId ?? route.recipientId}
          conversationId={route.conversationId}
          recipientId={route.recipientId}
        />
      ) : null}
    </>
  );
}
function open(
  initialRoute: Route = { name: "direct-message", conversationId: CHAT },
  unread?: UnreadContextValue,
  presence?: Record<string, UserPresenceStatus>,
) {
  const navigator = unread ? (
    <UnreadContext.Provider value={unread}>
      <Navigator initialRoute={initialRoute} />
    </UnreadContext.Provider>
  ) : (
    <Navigator initialRoute={initialRoute} />
  );
  return render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <DirectMessagesProvider>
          {presence ? (
            <PresenceContext.Provider
              value={{
                presence,
                isConnected: true,
                watch: () => () => {},
                choice: "auto",
                setChoice: () => {},
                reportActivity: () => {},
              }}
            >
              {navigator}
            </PresenceContext.Provider>
          ) : (
            navigator
          )}
        </DirectMessagesProvider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}
function event(name: string, payload?: unknown) {
  act(() => {
    const socket = mocks.sockets.at(-1)!;
    if (name === "connect") socket.connected = true;
    if (name === "disconnect") socket.connected = false;
    socket.handlers.get(name)?.(payload);
  });
}
function appState(state: string) {
  act(() => {
    mocks.appState = state;
    mocks.appListeners.forEach((listener) => listener(state));
  });
}
async function answerConfirmation(text: string) {
  const button = mocks.alert.mock.calls
    .at(-1)![2]
    .find((item: { text: string }) => item.text === text);
  expect(button).toBeDefined();
  await act(async () => button.onPress?.());
}

beforeEach(() => {
  resetEmojiCache();
  vi.clearAllMocks();
  mocks.appState = "active";
  setVisibleListKeys(null);
  configureDiscordia({
    apiUrl: "http://localhost:3000",
    messagingUrl: "http://localhost:4030",
    messagingSocketUrl: "http://10.0.2.2:4030",
    socketOptions: { transports: ["websocket"] },
    storage: createMemoryStorage(),
  });
  auth.user!.id = A;
  server.ownerId = A;
  clearUserProfilesCache();
  storeSession({
    user: auth.user!,
    access_token: "mobile-access",
    refresh_token: "mobile-refresh",
    expires_in: 3600,
  });
  mocks.sockets.length = 0;
  mocks.appListeners.clear();
  mocks.backListeners.clear();
  mocks.io.mockImplementation(
    (_url: string, options: { query: Record<string, unknown> }) => {
      const handlers = new Map<string, (...args: unknown[]) => void>();
      const socket = {
        handlers,
        connected: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        on: vi.fn((name: string, listener: (...args: unknown[]) => void) =>
          handlers.set(name, listener),
        ),
        // keepSocketTokenFresh (socketToken.ts) desuscribe sus handlers con off().
        off: vi.fn((name: string, listener: (...args: unknown[]) => void) => {
          if (handlers.get(name) === listener) handlers.delete(name);
        }),
        emit: vi.fn(),
        removeAllListeners: vi.fn(() => handlers.clear()),
        io: { opts: { query: options.query }, on: vi.fn(), off: vi.fn() },
      };
      mocks.sockets.push(socket);
      return socket;
    },
  );
  inbox = [conversation];
  messages = [{ ...initial }];
  reactions = [];
  requests = [];
  // Public badges are a read-only POST, covered separately; keep these request
  // assertions focused on DM/block/ownership mutations, not unrelated profile reads.
  vi.spyOn(billingApi, "getPublicBadges").mockImplementation(async (ids) =>
    ids.map((userId) => ({ userId, premium: false })),
  );
  failSend =
    historyError =
    inboxError =
    forbidden =
    moreInbox =
    moreHistory =
      false;
  deferredHistory = null;
  ownBlocks = new Set();
  peerBlocks = new Set();
  failBlockLookup = failBlockChange = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, options: RequestInit = {}) => {
      const url = new URL(String(input));
      const path = url.pathname;
      const method = options.method ?? "GET";
      const body = options.body
        ? (JSON.parse(String(options.body)) as Record<string, unknown>)
        : null;
      requests.push({
        path,
        method,
        body,
        authorization: new Headers(options.headers).get("authorization"),
        cursor: url.searchParams.get("cursor"),
      });
      if (path === "/users")
        return json([
          { id: A, name: "Ana", avatar_url: null },
          { id: B, name: "Juan", avatar_url: null },
          { id: C, name: "María", avatar_url: null },
        ]);
      if (path === "/servers")
        return json({ data: [server], nextCursor: null });
      if (path === `/servers/${server.id}/members`)
        return json({
          data: [A, B, C].map((userId) => ({
            membershipId: userId,
            userId,
            joinedAt: initial.createdAt,
          })),
          nextCursor: null,
        });
      if (
        path.startsWith(`/servers/${server.id}/members/`) &&
        path.endsWith("/roles") &&
        method === "GET"
      ) {
        const membershipId = path.split("/").at(-2)!;
        return json({ serverId: server.id, membershipId, roles: [] });
      }
      if (
        path === `/servers/${server.id}/ownership-transfers` &&
        method === "POST"
      )
        return json({ id: "transfer", status: "PENDING" }, 201);
      if (path === "/direct-conversations") {
        if (inboxError)
          return json(
            {
              error: {
                code: "internal_error",
                message: "Conversations unavailable",
              },
            },
            500,
          );
        if (url.searchParams.get("cursor"))
          return json({ items: [conversation], nextCursor: null });
        return json({
          items: inbox,
          nextCursor: moreInbox ? "second-page" : null,
        });
      }
      if (path === `/direct-conversations/${CHAT}`)
        return forbidden
          ? json(
              { error: { code: "forbidden", message: "participant required" } },
              403,
            )
          : json(conversation);
      if (path === `/direct-conversations/${OTHER_CHAT}`)
        return json({
          ...conversation,
          conversationId: OTHER_CHAT,
          participantIds: [A, C],
        });
      if (path.startsWith("/direct-messages/blocks/")) {
        const peer = path.split("/").at(-1)!;
        if (method === "GET") {
          if (failBlockLookup)
            return json({ error: { code: "unavailable" } }, 503);
          return json({
            blocked: ownBlocks.has(peer),
            canSend: !ownBlocks.has(peer) && !peerBlocks.has(peer),
          });
        }
        if (failBlockChange)
          return json({ error: { code: "internal_error" } }, 500);
        if (method === "PUT") ownBlocks.add(peer);
        else ownBlocks.delete(peer);
        return new Response(null, { status: 204 });
      }
      if (path === "/direct-messages" && method === "POST") {
        if (
          ownBlocks.has(String(body!.recipientId)) ||
          peerBlocks.has(String(body!.recipientId))
        )
          return json(
            {
              error: {
                code: "direct_message_blocked",
                message: "cannot send direct messages to this user",
              },
            },
            403,
          );
        if (failSend) {
          failSend = false;
          return json(
            {
              error: {
                code: "unavailable",
                message: "No se pudo enviar el mensaje",
              },
            },
            500,
          );
        }
        const message = {
          ...initial,
          clientMsgId: String(body!.clientMsgId),
          content: String(body!.content),
          messageId: "591d3c50-bccb-11f1-8de9-0242ac120002",
          createdAt: "2026-10-08T15:01:00.000Z",
        };
        inbox = [conversation];
        messages.push(message);
        return json(message, 201);
      }
      if (path.endsWith("/messages") && method === "GET") {
        if (deferredHistory) {
          const pending = deferredHistory;
          deferredHistory = null;
          return pending;
        }
        if (historyError)
          return json(
            {
              error: {
                code: "unavailable",
                message: "Historial no disponible",
              },
            },
            500,
          );
        if (url.searchParams.get("cursor"))
          return json({
            items: [
              {
                ...initial,
                messageId: "571d3c50-bccb-11f1-8de9-0242ac120002",
                content: "Mensaje anterior",
              },
            ],
            nextCursor: null,
            prevCursor: null,
          });
        return json({
          items: path.includes(OTHER_CHAT)
            ? [
                {
                  ...initial,
                  conversationId: OTHER_CHAT,
                  authorId: C,
                  content: "Mensaje de María",
                },
              ]
            : messages,
          nextCursor: moreHistory ? initial.messageId : null,
          prevCursor: null,
        });
      }
      if (path.endsWith("/reactions") && method === "GET")
        return json({ conversationId: CHAT, reactions });
      if (path.includes("/reactions/")) {
        const emoji = decodeURIComponent(path.split("/").at(-1)!);
        reactions = method === "PUT" ? [{ emoji, count: 1, userIds: [A] }] : [];
        return new Response(null, { status: method === "PUT" ? 201 : 204 });
      }
      if (path.includes("/messages/") && method === "PATCH") {
        messages[0] = {
          ...messages[0]!,
          content: String(body!.content),
          edited: true,
        };
        return json(messages[0]);
      }
      if (path.includes("/messages/") && method === "DELETE") {
        messages[0] = { ...messages[0]!, content: "", deleted: true };
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${method} ${path}`);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  // Desmontar antes de borrar la sesión: si no, un efecto de core que pide el historial
  // en ese hueco tira "La sesión expiró" como error no manejado (intermitente).
  cleanup();
  removeStoredSession();
  clearUserProfilesCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Mobile direct messages", () => {
  it("Llamar inicia una llamada de voz con el otro usuario de la conversación (CA1)", async () => {
    voiceMock.value.startCall.mockClear();
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    await user.click(screen.getByRole("button", { name: "Llamar" }));
    expect(voiceMock.value.startCall).toHaveBeenCalledWith(
      CHAT,
      expect.objectContaining({ id: B }),
    );
  });

  it("Videollamada inicia la llamada con la cámara encendida", async () => {
    voiceMock.value.startCall.mockClear();
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    await user.click(screen.getByRole("button", { name: "Videollamada" }));
    expect(voiceMock.value.startCall).toHaveBeenCalledWith(
      CHAT,
      expect.objectContaining({ id: B }),
      { video: true },
    );
  });

  it("con una llamada en curso, Llamar queda deshabilitado", async () => {
    voiceMock.value.activeCall = { conversationId: CHAT };
    open();
    await screen.findByText(initial.content);
    expect(
      screen.getByRole("button", { name: "Llamada en curso" }),
    ).toHaveAttribute("aria-disabled", "true");
    voiceMock.value.activeCall = null;
  });

  it("muestra cuando el otro está escribiendo y avisa al escribir (sin spam)", async () => {
    open();
    await screen.findByText(initial.content);
    event("connect");
    const socket = mocks.sockets.at(-1)! as unknown as { emit: ReturnType<typeof vi.fn> };

    // Un aviso de otra conversación no se muestra; el de esta, sí.
    event("dm.typing", { conversationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", userId: B });
    expect(screen.queryByText("Juan está escribiendo…")).not.toBeInTheDocument();
    event("dm.typing", { conversationId: CHAT, userId: B });
    expect(screen.getByText("Juan está escribiendo…")).toBeVisible();

    // Su mensaje borra el aviso enseguida.
    event("dm.created", {
      eventId: "typing-msg",
      type: "dm.created",
      conversation,
      message: { ...initial, messageId: "ffffffff-0000-1000-8000-000000000001", authorId: B, content: "listo" },
    });
    expect(screen.queryByText("Juan está escribiendo…")).not.toBeInTheDocument();

    // Escribir avisa una sola vez por intervalo.
    const input = screen.getByRole("textbox", { name: "Mensaje para Juan" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "h" } });
    fireEvent.change(input, { target: { value: "ho" } });
    fireEvent.change(input, { target: { value: "hol" } });
    expect(socket.emit.mock.calls).toEqual([["dm.typing.start", { conversationId: CHAT }]]);
  });

  function unreadValue(): UnreadContextValue {
    return {
      isChannelUnread: () => false,
      unreadServerIds: new Set(),
      unreadByServer: [],
      channelMentionCount: () => 0,
      serverMentionCount: () => 0,
      totalMentionCount: 0,
      directUnreadCount: () => 3,
      totalDirectUnreadCount: 3,
      unreadDirects: [],
      markChannelRead: vi.fn(),
      markDirectRead: vi.fn(),
      markAllRead: vi.fn(),
      setActiveChannel: vi.fn(),
      setActiveConversation: vi.fn(),
    };
  }
  it("acks the received visible MD after foregrounding, and unregisters the conversation on exit", async () => {
    appState("background");
    const unread = unreadValue();
    const view = open(undefined, unread);
    await screen.findByText(initial.content);
    expect(unread.setActiveConversation).not.toHaveBeenCalled();
    expect(unread.markDirectRead).not.toHaveBeenCalled();
    vi.useFakeTimers();
    appState("active");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(unread.setActiveConversation).toHaveBeenCalledWith(CHAT);
    expect(unread.markDirectRead).toHaveBeenCalledWith(CHAT, initial.messageId);
    appState("background");
    expect(unread.setActiveConversation).toHaveBeenLastCalledWith(null);
    view.unmount();
  });
  it("acks only the last actually visible MD, without reading a newer offscreen message", async () => {
    const newer = {
      ...initial,
      messageId: "681d3c50-bccb-11f1-8de9-0242ac120002",
      content: "Unseen newer MD",
      authorId: B,
    };
    messages = [initial, newer];
    setVisibleListKeys([initial.messageId]);
    const unread = unreadValue();
    open(undefined, unread);
    await screen.findByText(newer.content);
    await waitFor(() =>
      expect(unread.markDirectRead).toHaveBeenCalledWith(
        CHAT,
        initial.messageId,
      ),
    );
    expect(unread.markDirectRead).not.toHaveBeenCalledWith(
      CHAT,
      newer.messageId,
    );
    expect(unread.setActiveConversation).not.toHaveBeenCalledWith(CHAT);
    act(() => setVisibleListKeys([newer.messageId]));
    await waitFor(() =>
      expect(unread.markDirectRead).toHaveBeenCalledWith(CHAT, newer.messageId),
    );
    expect(unread.setActiveConversation).toHaveBeenCalledWith(CHAT);
  });
  it("does not acknowledge loaded MDs when no message is visible", async () => {
    setVisibleListKeys([]);
    const unread = unreadValue();
    open(undefined, unread);
    await screen.findByText(initial.content);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(unread.markDirectRead).not.toHaveBeenCalled();
    expect(unread.setActiveConversation).not.toHaveBeenCalledWith(CHAT);
  });
  it("shows the pending reading count in the conversation inbox", async () => {
    const unread = unreadValue();
    open({ name: "direct-messages" }, unread);
    expect(
      await screen.findByRole("button", {
        name: /Conversación con Juan, 3 mensajes sin leer/,
      }),
    ).toBeVisible();
  });
  it("muestra el estado real del otro en la bandeja (no molestar, no 'En línea')", async () => {
    open({ name: "direct-messages" }, undefined, { [B]: "dnd" });
    const row = await screen.findByRole("button", { name: "Conversación con Juan" });
    expect(row).toHaveTextContent("No molestar");
    expect(row).not.toHaveTextContent("Conversación privada");
  });
  it("el encabezado muestra el estado del otro, no el de la conexión propia", async () => {
    open(undefined, undefined, { [B]: "idle" });
    expect(await screen.findByText("Ausente")).toBeVisible();
    expect(screen.queryByText("En línea")).not.toBeInTheDocument();
  });
  it("confirms and cancels chat blocks, preserves history, and unlocks only after confirmed unblocking", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    await user.click(
      screen.getByRole("button", { name: "Acciones de conversación" }),
    );
    await user.click(
      await within(screen.getByRole("dialog")).findByRole("button", {
        name: "Bloquear usuario",
      }),
    );
    expect(mocks.alert.mock.calls.at(-1)![1]).toContain("bloquear a Juan");
    expect(requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
    await answerConfirmation("Cancelar");
    await user.click(screen.getByRole("button", { name: "Bloquear usuario" }));
    await answerConfirmation("Bloquear");
    expect(await screen.findByText("Bloqueaste a este usuario")).toBeVisible();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancelar",
      }),
    );
    expect(
      screen.getByText("No pueden intercambiar mensajes directos."),
    ).toBeVisible();
    expect(screen.getByText(initial.content)).toBeVisible();
    const input = screen.getByRole("textbox", { name: "Mensaje para Juan" });
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("placeholder", "No podés enviar mensajes");
    expect(requests.some(({ method }) => method === "POST")).toBe(false);
    await user.click(
      screen.getByRole("button", { name: "Desbloquear usuario" }),
    );
    await answerConfirmation("Cancelar");
    expect(input).toBeDisabled();
    expect(requests.some(({ method }) => method === "DELETE")).toBe(false);
    await user.click(
      screen.getByRole("button", { name: "Desbloquear usuario" }),
    );
    await answerConfirmation("Desbloquear");
    await waitFor(() => expect(input).toBeEnabled());
    expect(
      screen.queryByText("Bloqueaste a este usuario"),
    ).not.toBeInTheDocument();
    const changes = requests.filter(
      ({ method }) => method === "PUT" || method === "DELETE",
    );
    expect(
      changes.map(({ method, authorization, body }) => ({
        method,
        authorization,
        body,
      })),
    ).toEqual([
      { method: "PUT", authorization: "Bearer mobile-access", body: null },
      { method: "DELETE", authorization: "Bearer mobile-access", body: null },
    ]);
    await user.type(input, "Después de desbloquear");
    await user.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText("Después de desbloquear")).toBeVisible();
  });
  it("blocks and unblocks a member without creating a private conversation or transferring ownership", async () => {
    const user = userEvent.setup();
    open({ name: "members", server });
    await user.click(
      await screen.findByRole("button", { name: "Acciones para Juan" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Bloquear usuario" }),
    );
    await answerConfirmation("Bloquear");
    await user.click(
      await screen.findByRole("button", { name: "Desbloquear usuario" }),
    );
    await answerConfirmation("Desbloquear");
    await screen.findByRole("button", { name: "Bloquear usuario" });
    expect(
      requests
        .filter(({ method }) => method === "PUT" || method === "DELETE")
        .map(({ method }) => method),
    ).toEqual(["PUT", "DELETE"]);
    expect(requests.some(({ method }) => method === "POST")).toBe(false);
    expect(
      screen.getByRole("button", { name: "Transferir propiedad" }),
    ).toBeVisible();
  });
  it("shows received-block information and checks availability when returning from the background", async () => {
    peerBlocks.add(B);
    open();
    expect(
      await screen.findByText("No se puede enviar el mensaje"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Este usuario no está disponible para recibir tus mensajes directos.",
      ),
    ).toBeVisible();
    const input = screen.getByRole("textbox", { name: "Mensaje para Juan" });
    expect(input).toBeDisabled();
    expect(screen.getByText(initial.content)).toBeVisible();
    expect(screen.queryByText("No enviado")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    peerBlocks.delete(B);
    appState("background");
    appState("active");
    await waitFor(() => expect(input).toBeEnabled());
    expect(
      screen.queryByText("No se puede enviar el mensaje"),
    ).not.toBeInTheDocument();
    expect(mocks.sockets).toHaveLength(1);
  });
  it("keeps mutual blocks effective after removing our block, then recovers on reconnection", async () => {
    ownBlocks.add(B);
    peerBlocks.add(B);
    const user = userEvent.setup();
    open();
    await screen.findByText("Bloqueaste a este usuario");
    await user.click(
      screen.getByRole("button", { name: "Desbloquear usuario" }),
    );
    await answerConfirmation("Desbloquear");
    expect(
      await screen.findByText("No se puede enviar el mensaje"),
    ).toBeVisible();
    const input = screen.getByRole("textbox", { name: "Mensaje para Juan" });
    expect(input).toBeDisabled();
    peerBlocks.delete(B);
    event("connect");
    await waitFor(() => expect(input).toBeEnabled());
  });
  it("restores a blocked send to the draft and shows no failed-message error", async () => {
    const user = userEvent.setup();
    open();
    const input = await screen.findByRole("textbox", {
      name: "Mensaje para Juan",
    });
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "Conservar este borrador");
    peerBlocks.add(B);
    await user.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await screen.findByText("No se puede enviar el mensaje");
    expect(input).toHaveValue("Conservar este borrador");
    expect(input).toBeDisabled();
    expect(screen.queryByText("No enviado")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reintentar envío" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(messages).toHaveLength(1);
  });
  it("CA4: the 2000-character limit is shown from 80 %, turns red past it and blocks sending, without truncating", async () => {
    open();
    const input = await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    await waitFor(() => expect(input).toBeEnabled());
    // El campo no corta: sin maxLength, lo pegado queda entero.
    expect(input).not.toHaveAttribute("maxlength");

    fireEvent.change(input, { target: { value: "a".repeat(1599) } });
    expect(screen.queryByText(/\/2000$/)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "a".repeat(1600) } });
    expect(screen.getByRole("img", { name: "1600 de 2000 caracteres" })).toHaveTextContent("1600/2000");
    expect(screen.getByRole("button", { name: "Enviar mensaje" })).toBeEnabled();

    // Pegar 2500: no se trunca, el contador se pone rojo y no se puede enviar.
    fireEvent.change(input, { target: { value: "a".repeat(2500) } });
    expect(input).toHaveValue("a".repeat(2500));
    expect(
      screen.getByRole("img", { name: "2500 de 2000 caracteres: el mensaje es demasiado largo" }),
    ).toHaveTextContent("2500/2000");
    const send = screen.getByRole("button", { name: "Enviar mensaje" });
    expect(send).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(send);
    expect(requests.some(({ method }) => method === "POST")).toBe(false);

    // Al volver a 2000 se puede enviar otra vez.
    fireEvent.change(input, { target: { value: "a".repeat(2000) } });
    expect(screen.getByRole("button", { name: "Enviar mensaje" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
  it("CA4: tapping send past the limit shows the notice and sends nothing; back at 2000 it goes away and sends", async () => {
    open();
    const input = await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    await waitFor(() => expect(input).toBeEnabled());
    const notice = () => screen.queryByText(messageTooLongNotice());
    const posts = () => requests.filter(({ method }) => method === "POST");

    fireEvent.change(input, { target: { value: "a".repeat(2001) } });
    const send = screen.getByRole("button", { name: "Enviar mensaje" });
    expect(send).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(send);
    expect(notice()).toBeInTheDocument();
    expect(notice()!.closest('[role="alert"]')).not.toBeNull();
    expect(posts()).toHaveLength(0);

    fireEvent.change(input, { target: { value: "a".repeat(2000) } });
    expect(notice()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(notice()).not.toBeInTheDocument();
  });
  it("CA4: within the limit the too-long notice never appears", async () => {
    open();
    const input = await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "Hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await waitFor(() =>
      expect(requests.filter(({ method }) => method === "POST")).toHaveLength(1),
    );
    expect(screen.queryByText(messageTooLongNotice())).not.toBeInTheDocument();
  });
  it("retains the confirmed block state when the mutation fails", async () => {
    failBlockChange = true;
    const user = userEvent.setup();
    open();
    const input = await screen.findByRole("textbox", {
      name: "Mensaje para Juan",
    });
    await waitFor(() => expect(input).toBeEnabled());
    await user.click(
      screen.getByRole("button", { name: "Acciones de conversación" }),
    );
    await user.click(screen.getByRole("button", { name: "Bloquear usuario" }));
    await answerConfirmation("Bloquear");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo bloquear al usuario.",
    );
    expect(
      screen.queryByText("Bloqueaste a este usuario"),
    ).not.toBeInTheDocument();
    expect(ownBlocks.has(B)).toBe(false);
    expect(input).toBeEnabled();
    failBlockChange = false;
    await user.click(screen.getByRole("button", { name: "Bloquear usuario" }));
    await answerConfirmation("Bloquear");
    expect(await screen.findByText("Bloqueaste a este usuario")).toBeVisible();
  });
  it("hides a failed block lookup in the member menu and retries when it reopens", async () => {
    failBlockLookup = true;
    const user = userEvent.setup();
    open({ name: "members", server });
    await user.click(
      await screen.findByRole("button", { name: "Acciones para Juan" }),
    );
    await act(async () => {});
    expect(screen.queryByText("Reintentar consulta")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Bloquear usuario")).not.toBeInTheDocument();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancelar",
      }),
    );
    failBlockLookup = false;
    await user.click(
      screen.getByRole("button", { name: "Acciones para Juan" }),
    );
    expect(
      await screen.findByRole("button", { name: "Bloquear usuario" }),
    ).toBeVisible();
  });
  it("does not apply a native confirmation after leaving the conversation", async () => {
    const user = userEvent.setup();
    const view = open();
    await screen.findByText(initial.content);
    await user.click(
      screen.getByRole("button", { name: "Acciones de conversación" }),
    );
    await user.click(screen.getByRole("button", { name: "Bloquear usuario" }));
    view.unmount();
    await answerConfirmation("Bloquear");
    expect(requests.some(({ method }) => method === "PUT")).toBe(false);
  });
  it("opens the conversations screen from Home", async () => {
    const user = userEvent.setup();
    open({ name: "home" });
    await user.click(screen.getByRole("button", { name: /Mensajes directos/ }));
    expect(
      await screen.findByRole("button", { name: "Conversación con Juan" }),
    ).toBeVisible();
    expect(screen.getByTestId("route")).toHaveTextContent("direct-messages");
  });
  it("lists conversations only, without fetching server members or showing refresh controls", async () => {
    open({ name: "direct-messages" });
    await screen.findByRole("button", { name: "Conversación con Juan" });
    expect(requests.some((request) => request.path.includes("/servers/"))).toBe(
      false,
    );
    expect(
      screen.getByPlaceholderText("Buscar conversaciones"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Personas de tus servidores"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Actualizar/ }),
    ).not.toBeInTheDocument();
  });
  it("adds a first incoming conversation live and opens its history with the same socket", async () => {
    inbox = [];
    const user = userEvent.setup();
    open({ name: "direct-messages" });
    await screen.findByText(/Todavía no tenés conversaciones/);
    event("dm.created", {
      eventId: "new",
      type: "dm.created",
      conversation,
      message: initial,
    });
    await user.click(
      await screen.findByRole("button", { name: "Conversación con Juan" }),
    );
    expect(await screen.findByText(initial.content)).toBeVisible();
    expect(mocks.sockets).toHaveLength(1);
    expect(mocks.io).toHaveBeenCalledWith(
      "http://10.0.2.2:4030/direct",
      expect.objectContaining({
        transports: ["websocket"],
        auth: { token: "mobile-access" },
        query: { token: "mobile-access" },
      }),
    );
  });
  it.each([
    {
      actor: A,
      owner: A,
      target: B,
      name: "Juan",
      options: [
        "Ver perfil",
        "Mandar MD",
        // US Amigos: sin relación, el menú ofrece agregarlo.
        "Agregar amigo",
        "Transferir propiedad",
        "Reportar",
        // El owner modera: también puede aislar temporalmente (antes de expulsar y vetar).
        "Aislar temporalmente",
        "Expulsar del servidor",
        "Vetar",
        "Bloquear usuario",
        "Cancelar",
      ],
    },
    {
      actor: B,
      owner: A,
      target: A,
      name: "Ana",
      options: [
        "Ver perfil",
        "Mandar MD",
        // US Amigos: sin relación, el menú ofrece agregarlo.
        "Agregar amigo",
        "Reportar",
        "Bloquear usuario",
        "Cancelar",
      ],
    },
    {
      actor: A,
      owner: C,
      target: B,
      name: "Juan",
      options: [
        "Ver perfil",
        "Mandar MD",
        // US Amigos: sin relación, el menú ofrece agregarlo.
        "Agregar amigo",
        "Reportar",
        "Bloquear usuario",
        "Cancelar",
      ],
    },
  ])(
    "offers only the allowed member options for actor $actor and owner $owner",
    async ({ actor, owner, target, name, options }) => {
      auth.user!.id = actor;
      server.ownerId = owner;
      open({ name: "members", server });
      fireEvent.contextMenu(
        await screen.findByRole("button", { name: `Acciones para ${name}` }),
      );
      const dialog = screen.getByRole("dialog");
      await within(dialog).findByRole("button", { name: "Bloquear usuario" });
      expect(
        within(dialog)
          .getAllByRole("button")
          .filter((button) => button.textContent)
          .map((button) => button.textContent),
      ).toEqual(options);
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Mandar MD" }),
      );
      await screen.findByText(initial.content);
      await waitFor(() =>
        expect(
          requests.some(
            (request) =>
              request.path === `/direct-conversations/${CHAT}` ||
              request.path === "/direct-conversations",
          ),
        ).toBe(true),
      );
      expect(
        requests.some((request) =>
          request.path.endsWith("/ownership-transfers"),
        ),
      ).toBe(false);
      expect(target).not.toBe(actor);
    },
  );
  it("does not offer MD or transfer for oneself, including UUID case differences", async () => {
    auth.user!.id = A.toUpperCase();
    open({ name: "members", server });
    const self = await screen.findByRole("button", {
      name: "Acciones para Ana",
    });
    fireEvent.contextMenu(self);
    fireEvent.click(self);
    expect(mocks.alert).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("No hay roles en este servidor.");
    expect(
      within(dialog).queryByRole("button", { name: "Mandar MD" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Transferir propiedad" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Bloquear usuario" }),
    ).not.toBeInTheDocument();
  });
  it("keeps the transfer confirmation and does not create a chat when the owner selects transfer", async () => {
    const user = userEvent.setup();
    open({ name: "members", server });
    await user.click(
      await screen.findByRole("button", { name: "Acciones para Juan" }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Transferir propiedad",
      }),
    );
    expect(mocks.alert.mock.calls.at(-1)![0]).toBe("Transferir propiedad");
    await act(async () =>
      mocks.alert.mock.calls
        .at(-1)![2]
        .find((button: { text: string }) => button.text === "Transferir")
        .onPress(),
    );
    expect(
      requests.find((request) => request.path.endsWith("/ownership-transfers"))
        ?.body,
    ).toEqual({ recipientId: B });
    expect(
      requests.some((request) => request.path === "/direct-messages"),
    ).toBe(false);
  });
  it("creates a first conversation only when sending and uses authenticated recipient POSTs", async () => {
    inbox = [];
    messages = [];
    const user = userEvent.setup();
    open({ name: "direct-message", recipientId: B });
    const input = await screen.findByRole("textbox", {
      name: "Mensaje para Juan",
    });
    expect(
      requests.filter((request) => request.method === "POST"),
    ).toHaveLength(0);
    await user.type(input, "Hola desde Mobile");
    await user.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText("Hola desde Mobile")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId("route")).toHaveTextContent(
        `direct-message:${CHAT}`,
      ),
    );
    expect(requests.find((request) => request.method === "POST")).toMatchObject(
      {
        path: "/direct-messages",
        authorization: "Bearer mobile-access",
        body: {
          recipientId: B,
          content: "Hola desde Mobile",
          clientMsgId: expect.any(String),
        },
      },
    );
    expect(
      requests.some((request) => request.path.startsWith("/channels/")),
    ).toBe(false);
  });
  it("resumes an existing conversation from a member without creating another one", async () => {
    const user = userEvent.setup();
    open({ name: "members", server });
    fireEvent.contextMenu(
      await screen.findByRole("button", { name: "Acciones para Juan" }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Mandar MD",
      }),
    );
    expect(await screen.findByText(initial.content)).toBeVisible();
    expect(screen.getByTestId("route")).toHaveTextContent(
      `direct-message:${CHAT}`,
    );
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });
  it("finds an existing conversation on a later inbox page", async () => {
    inbox = [
      { ...conversation, conversationId: OTHER_CHAT, participantIds: [A, C] },
    ];
    moreInbox = true;
    open({ name: "direct-message", recipientId: B });
    expect(await screen.findByText(initial.content)).toBeVisible();
    expect(
      requests.some(
        (request) =>
          request.path === "/direct-conversations" &&
          request.cursor === "second-page",
      ),
    ).toBe(true);
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });
  it("keeps a failed send visible and retries the same clientMsgId", async () => {
    failSend = true;
    const user = userEvent.setup();
    open();
    await user.type(
      await screen.findByRole("textbox", { name: "Mensaje para Juan" }),
      "Mensaje con retry",
    );
    await user.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await screen.findByText("No enviado");
    await user.click(screen.getByRole("button", { name: "Reintentar envío" }));
    await waitFor(() =>
      expect(screen.queryByText("No enviado")).not.toBeInTheDocument(),
    );
    const posts = requests.filter(
      (request) => request.path === "/direct-messages",
    );
    expect(posts).toHaveLength(2);
    expect(posts[0].body).toEqual(posts[1].body);
  });
  it("la caja de mensajes sigue el orden de la web: +, el campo, Emojis y Enviar", async () => {
    const user = userEvent.setup();
    open();
    const input = await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    await user.type(input, "hola");
    const order = [
      screen.getByRole("button", { name: "Adjuntar" }),
      input,
      screen.getByRole("button", { name: "Emojis y GIFs" }),
      screen.getByRole("button", { name: "Enviar mensaje" }),
    ];
    order.slice(1).forEach((element, index) =>
      expect(
        order[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy(),
    );
  });
  it("como en la web: Emojis siempre y Enviar solo con texto o un adjunto", async () => {
    const user = userEvent.setup();
    open();
    const input = await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    expect(screen.getByRole("button", { name: "Emojis y GIFs" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Enviar mensaje" })).toBeNull();

    await user.type(input, "hola");
    expect(screen.getByRole("button", { name: "Emojis y GIFs" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Enviar mensaje" })).toBeVisible();
    await user.clear(input);
    expect(screen.queryByRole("button", { name: "Enviar mensaje" })).toBeNull();

    // Solo un adjunto, sin texto: también hay algo para mandar.
    await user.click(screen.getByRole("button", { name: "Adjuntar" }));
    await answerConfirmation("Archivo");
    expect(await screen.findByRole("button", { name: "Enviar mensaje" })).toBeVisible();
  });
  it('opens and closes an attachment viewer without changing the DM history or its scroll', async () => {
    messages = [{ ...initial, attachments: [{ url: 'https://storage.test/dm.jpeg', name: 'privada.jpeg', contentType: 'image/jpeg', sizeBytes: 100 }] }];
    open();
    const image = await screen.findByRole('img', { name: 'privada.jpeg' });
    await act(async () => {});
    scrollList(800);
    const data = messageListState.data;
    listScrolls.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Abrir privada.jpeg' }));
    expect(screen.getByLabelText('Imagen ampliada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar visor' }));
    expect(screen.queryByLabelText('Imagen ampliada')).toBeNull();
    expect(screen.getByRole('img', { name: 'privada.jpeg' })).toBe(image);
    expect(messageListState.data).toEqual(data);
    expect(messageListState.props.inverted).toBe(true);
    expect(listScrolls).toEqual([]);
  });

  it.each([false, true])('keeps the first DM date above its message in one native column (deleted=%s)', async (deleted) => {
    messages = [
      { ...initial, deleted, content: deleted ? '' : 'primer mensaje' },
      { ...initial, messageId: '591d3c50-bccb-11f1-8de9-0242ac120012', content: 'segundo mensaje', createdAt: '2026-10-08T16:00:00.000Z' },
    ];
    open();
    const first = await screen.findByText(deleted ? 'Este mensaje fue eliminado.' : 'primer mensaje');
    const column = expectInvertedColumn(first);
    const date = within(column as HTMLElement).getByText('8 de octubre de 2026');
    expect(date.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const second = expectInvertedColumn(screen.getByText('segundo mensaje'));
    expect(within(second as HTMLElement).queryByText('8 de octubre de 2026')).toBeNull();
  });

  it("separa los días con la fecha, arriba de los mensajes de su día en la lista invertida", async () => {
    // Mediodía local: el mismo día en cualquier zona horaria.
    const at = (day: number, hour = 12) => new Date(2026, 9, day, hour).toISOString();
    const dayLabel = (day: number) => `${day} de octubre de 2026`;
    open();
    await screen.findByText(initial.content);
    const create = (id: string, createdAt: string, content: string) =>
      event("dm.created", {
        eventId: `create-${id}`,
        type: "dm.created",
        conversation,
        message: { ...initial, messageId: id, authorId: B, content, createdAt },
      });
    create("591d3c50-bccb-11f1-8de9-0242ac120011", at(9, 10), "del 9 a la mañana");
    create("591d3c50-bccb-11f1-8de9-0242ac120012", at(9, 18), "del 9 a la tarde");
    create("591d3c50-bccb-11f1-8de9-0242ac120013", at(10), "del 10");
    await screen.findByText("del 10");

    expect(screen.getAllByText(dayLabel(9))).toHaveLength(1);
    expect(screen.getAllByText(dayLabel(10))).toHaveLength(1);
    // Invertida: en los datos lo más nuevo va primero, pero cada celda se dibuja derecha.
    // La línea del 9 va en la celda del mensaje más viejo de ese día, arriba de él.
    const before = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const morning = screen.getByText("del 9 a la mañana");
    const afternoon = screen.getByText("del 9 a la tarde");
    const day9 = screen.getByText(dayLabel(9));
    expectInvertedColumn(day9);
    expect(before(day9, morning)).toBe(true);
    expect(before(afternoon, day9)).toBe(true);
    expect(before(screen.getByText(dayLabel(10)), screen.getByText("del 10"))).toBe(true);
    expectInvertedColumn(screen.getByText(dayLabel(10)));
  });
  describe("scroll al enviar", () => {
    // La lista está invertida: el offset 0 es lo más nuevo (abajo de todo).
    const fromJuan = {
      ...initial,
      messageId: "591d3c50-bccb-11f1-8de9-0242ac120009",
      authorId: B,
      content: "Mensaje nuevo de Juan",
      createdAt: "2026-10-08T15:05:00Z",
    };
    const sendHola = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByRole("textbox", { name: "Mensaje para Juan" }), "hola");
      await user.click(screen.getByRole("button", { name: "Enviar mensaje" }));
      await screen.findByText("hola");
    };
    const lastScroll = () => listScrolls[listScrolls.length - 1];

    it("abre directamente en offset cero con anclaje nativo, sin scroll estimado", async () => {
      listScrolls.length = 0;
      open();
      await screen.findByText(initial.content);
      expect(messageListState.props.inverted).toBe(true);
      expect(messageListState.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0 });
      expect(listScrolls.every((scroll) => scroll === "offset:0")).toBe(true);
    });

    it("solo sigue las nuevas alturas de imágenes y emojis estando cerca del final", async () => {
      open();
      await screen.findByText(initial.content);
      listScrolls.length = 0;
      messageListState.contentSizeChanged?.(390, 4000);
      expect(listScrolls).toEqual(["offset:0"]);
      scrollList(800);
      listScrolls.length = 0;
      messageListState.contentSizeChanged?.(390, 7000);
      expect(listScrolls).toEqual([]);
    });

    it("mantiene el destino de un fijado mientras se miden filas de altura variable", async () => {
      const notice = {
        ...initial,
        messageId: "591d3c50-bccb-11f1-8de9-0242ac120099",
        content: "",
        system: { type: "pin" as const, pinnedMessageId: initial.messageId },
      };
      messages = [initial, fromJuan, notice];
      setVisibleListKeys([notice.messageId]);
      open();
      await screen.findByText("Ver todos los fijados");
      expectInvertedColumn(screen.getByText('Ver todos los fijados'));
      listScrolls.length = 0;
      fireEvent.click(screen.getByRole("link", { name: "un mensaje" }));
      expect(listScrolls.at(-1)).toBe("index:2");
      (messageListState.props.onScrollToIndexFailed as (info: unknown) => void)({ index: 2, averageItemLength: 90 });
      expect(listScrolls.at(-1)).toBe("offset:180");
      // Un evento intermedio de scroll no debe volver a activar el seguimiento del final.
      scrollList(0);
      messageListState.contentSizeChanged?.(390, 5000);
      expect(listScrolls.at(-1)).toBe("index:2");
      act(() => setVisibleListKeys([initial.messageId]));
      listScrolls.length = 0;
      messageListState.contentSizeChanged?.(390, 8000);
      expect(listScrolls).toEqual([]);
    });

    it("al enviar y al confirmarse queda abajo, mostrando el mensaje nuevo", async () => {
      const user = userEvent.setup();
      open();
      await screen.findByText(initial.content);
      listScrolls.length = 0;

      await sendHola(user);
      await waitFor(() =>
        expect(requests.some((request) => request.path === "/direct-messages")).toBe(true),
      );
      await waitFor(() => expect(lastScroll()).toBe("offset:0"));
      expect(listScrolls).not.toContain("estimated");
    });

    it("leyendo mensajes viejos, enviar baja hasta el mensaje propio", async () => {
      const user = userEvent.setup();
      open();
      await screen.findByText(initial.content);
      scrollList(800);
      listScrolls.length = 0;

      await sendHola(user);
      await waitFor(() => expect(lastScroll()).toBe("offset:0"));
    });

    it("leyendo mensajes viejos, un mensaje de la otra persona no mueve la lista", async () => {
      open();
      await screen.findByText(initial.content);
      scrollList(800);
      listScrolls.length = 0;

      event("dm.created", {
        eventId: "create-juan",
        type: "dm.created",
        conversation,
        message: fromJuan,
      });
      await screen.findByText(fromJuan.content);
      expect(listScrolls).toEqual([]);
    });

    it("abajo de todo, un mensaje de la otra persona se ve sin scrollear", async () => {
      open();
      await screen.findByText(initial.content);
      scrollList(0);
      listScrolls.length = 0;

      event("dm.created", {
        eventId: "create-juan",
        type: "dm.created",
        conversation,
        message: fromJuan,
      });
      await screen.findByText(fromJuan.content);
      await waitFor(() => expect(lastScroll()).toBe("offset:0"));
    });
  });
  it("receives messages, edits, reaction snapshots and deletion live", async () => {
    open();
    await screen.findByText(initial.content);
    const incoming = {
      ...initial,
      messageId: "591d3c50-bccb-11f1-8de9-0242ac120002",
      authorId: B,
      content: "En vivo desde Web",
      createdAt: "2026-10-08T15:01:00Z",
    };
    event("dm.created", {
      eventId: "create",
      type: "dm.created",
      conversation,
      message: incoming,
    });
    await screen.findByText(incoming.content);
    event("dm.updated", {
      eventId: "edit",
      type: "dm.updated",
      conversation,
      message: { ...incoming, content: "Editado desde Web", edited: true },
    });
    await screen.findByText("Editado desde Web");
    event("dm.reaction.added", {
      eventId: "react",
      type: "dm.reaction.added",
      conversation,
      messageId: incoming.messageId,
      userId: B,
      emoji: "👍",
      reactions: [{ emoji: "👍", count: 1, userIds: [B] }],
    });
    expect(
      await screen.findByRole("button", { name: "Reaccionar 👍" }),
    ).toBeVisible();
    event("dm.deleted", {
      eventId: "delete",
      type: "dm.deleted",
      conversation,
      message: { ...incoming, content: "", deleted: true, reactionsCount: 0 },
    });
    const deleted = await screen.findByText("Este mensaje fue eliminado.");
    expect(deleted).toBeVisible();
    expect(screen.queryByText("Editado desde Web")).not.toBeInTheDocument();
    // Como en la web: en su burbuja, con la hora, el nombre de quien lo mandó y sin acciones.
    const bubble = deleted.parentElement!;
    expect(bubble).toHaveTextContent(
      new Date(incoming.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    );
    expect(bubble).not.toHaveTextContent("editado");
    expect(bubble.parentElement).toHaveTextContent("Juan");
    expect(deleted.closest("button")).toBeNull();
  });
  it("reconciles the history when returning from the background without polling", async () => {
    open();
    await screen.findByText(initial.content);
    messages[0] = {
      ...initial,
      content: "Cambio mientras Mobile estaba en segundo plano",
      edited: true,
    };
    appState("background");
    appState("active");
    expect(await screen.findByText(messages[0].content)).toBeVisible();
    expect(screen.queryByText(initial.content)).not.toBeInTheDocument();
  });
  it("reconciles missed messages when the socket reconnects", async () => {
    open();
    await screen.findByText(initial.content);
    event("connect");
    event("disconnect");
    messages[0] = {
      ...initial,
      content: "Recuperado al reconectar",
      edited: true,
    };
    event("connect");
    expect(await screen.findByText("Recuperado al reconectar")).toBeVisible();
  });
  it("preserves a newer live edit when an older history response arrives later", async () => {
    let release!: (response: Response) => void;
    deferredHistory = new Promise((resolve) => {
      release = resolve;
    });
    open();
    await screen.findByRole("textbox", { name: "Mensaje para Juan" });
    event("dm.updated", {
      eventId: "latest",
      type: "dm.updated",
      conversation,
      message: { ...initial, content: "Edición más reciente", edited: true },
    });
    await act(async () => {
      release(json({ items: [initial], nextCursor: null, prevCursor: null }));
    });
    expect(await screen.findByText("Edición más reciente")).toBeVisible();
    expect(screen.queryByText(initial.content)).not.toBeInTheDocument();
  });
  it("ignores private events for other participants", async () => {
    open();
    await screen.findByText(initial.content);
    event("dm.created", {
      eventId: "foreign",
      type: "dm.created",
      conversation: { ...conversation, participantIds: [B, C] },
      message: { ...initial, content: "No debería llegar" },
    });
    expect(screen.queryByText("No debería llegar")).not.toBeInTheDocument();
  });
  it("edits and soft-deletes only own messages through private endpoints", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    fireEvent.contextMenu(
      screen.getByRole("button", {
        name: `Acciones del mensaje: ${initial.content}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Editar" }));
    const input = screen.getByRole("textbox", { name: "Editar mensaje" });
    await user.clear(input);
    await user.type(input, "Corregido desde Mobile");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await screen.findByText("Corregido desde Mobile");
    fireEvent.contextMenu(
      screen.getByRole("button", {
        name: "Acciones del mensaje: Corregido desde Mobile",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Eliminar" }));
    await act(async () =>
      mocks.alert.mock.calls
        .at(-1)![2]
        .find((button: { text: string }) => button.text === "Eliminar")
        .onPress(),
    );
    expect(
      await screen.findByText("Este mensaje fue eliminado."),
    ).toBeVisible();
    expect(
      requests
        .filter(
          (request) =>
            request.method === "PATCH" || request.method === "DELETE",
        )
        .map((request) => request.path),
    ).toEqual([
      `/direct-conversations/${CHAT}/messages/${initial.messageId}`,
      `/direct-conversations/${CHAT}/messages/${initial.messageId}`,
    ]);
  });
  it("does not offer edit/delete on another participant message", async () => {
    messages[0] = { ...initial, authorId: B };
    open();
    await screen.findByText(initial.content);
    fireEvent.contextMenu(
      screen.getByRole("button", {
        name: `Acciones del mensaje: ${initial.content}`,
      }),
    );
    expect(screen.getByRole("button", { name: "Reaccionar" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Editar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Eliminar" }),
    ).not.toBeInTheDocument();
  });
  it("adds and removes an own reaction with private endpoints", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    fireEvent.contextMenu(
      screen.getByRole("button", {
        name: `Acciones del mensaje: ${initial.content}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Reaccionar" }));
    await user.click(screen.getByRole("button", { name: "Reaccionar con 👍" }));
    await user.click(
      await screen.findByRole("button", { name: "Quitar mi reacción 👍" }),
    );
    await waitFor(() =>
      expect(requests.some((request) => request.method === "DELETE")).toBe(
        true,
      ),
    );
    expect(requests.find((request) => request.method === "PUT")?.path).toBe(
      `/direct-conversations/${CHAT}/messages/${initial.messageId}/reactions/${encodeURIComponent("👍")}`,
    );
  });
  it("loads older messages and retains the current history", async () => {
    moreHistory = true;
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    scrollList(800);
    listScrolls.length = 0;
    await user.click(
      screen.getByRole("button", { name: "Cargar mensajes anteriores" }),
    );
    expect(await screen.findByText("Mensaje anterior")).toBeVisible();
    expect(screen.getByText(initial.content)).toBeVisible();
    expect(messageListState.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0 });
    expect(listScrolls).toEqual([]);
  });
  it("retries an inbox error and keeps history loading errors from enabling send", async () => {
    inboxError = true;
    const user = userEvent.setup();
    open({ name: "direct-messages" });
    await screen.findByText("No se pudieron cargar tus conversaciones.");
    inboxError = false;
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    historyError = true;
    await user.click(
      await screen.findByRole("button", { name: "Conversación con Juan" }),
    );
    await screen.findByText("Historial no disponible");
    expect(
      screen.getByRole("textbox", { name: "Mensaje para Juan" }),
    ).toBeDisabled();
    historyError = false;
    await user.click(
      screen.getByRole("button", { name: "Reintentar historial" }),
    );
    expect(await screen.findByText(initial.content)).toBeVisible();
  });
  it("rejects self recipients before sending", async () => {
    open({ name: "direct-message", recipientId: A });
    await screen.findByText(
      "Elegí otro usuario para iniciar una conversación.",
    );
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });
  it("does not load history when conversation access is forbidden", async () => {
    forbidden = true;
    open();
    await screen.findByText("No tienes permiso para hacer esto.");
    expect(requests.some((request) => request.path.endsWith("/messages"))).toBe(
      false,
    );
  });
  it("keeps private histories separate when navigating between conversations", async () => {
    inbox.push({
      ...conversation,
      conversationId: OTHER_CHAT,
      participantIds: [A, C],
    });
    const user = userEvent.setup();
    open();
    await screen.findByText(initial.content);
    await user.click(
      screen.getByRole("button", { name: "Volver a mensajes directos" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Conversación con María" }),
    );
    expect(await screen.findByText("Mensaje de María")).toBeVisible();
    expect(screen.queryByText(initial.content)).not.toBeInTheDocument();
    expect(mocks.sockets).toHaveLength(1);
  });
  it("disconnects the socket and removes lifecycle listeners on logout/unmount", async () => {
    const view = open();
    await screen.findByText(initial.content);
    expect(mocks.appListeners.size).toBe(1);
    view.unmount();
    expect(mocks.sockets[0].disconnect).toHaveBeenCalledOnce();
    expect(mocks.appListeners.size).toBe(0);
    expect(mocks.backListeners.size).toBe(0);
  });
});

it.each([false, true])('protects unavailable DM reaction additions while allowing own removal (mine=%s)', async (mine) => {
  const id = 'aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa';
  const token = `<a:dance:${id}>`;
  messages = [{...initial, reactionsCount: 1}];
  reactions = [{emoji: token, count: 1, userIds: [mine ? A : B]}];
  vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({emojis: [{id, serverId: 'departed', name: 'dance', animated: true, available: false, url: 'https://media.test/dance.gif'}]});
  open();
  const chip = await screen.findByRole('button', {name: `${mine ? 'Quitar mi reacción' : 'Reaccionar'} :dance:`});
  expect(await screen.findByRole('img', {name: ':dance:'})).toHaveAttribute('src', 'https://media.test/dance.gif');
  expect(chip.getAttribute('aria-disabled')).toBe(mine ? null : 'true');
  fireEvent.click(chip);
  if (mine) {
    await waitFor(() => expect(requests.some((request) => request.method === 'DELETE' && request.path.includes('/reactions/'))).toBe(true));
  }
  expect(requests.filter((request) => request.method === 'PUT' && request.path.includes('/reactions/'))).toHaveLength(0);
});

it.each([false, true])('keeps inline emoji metrics in DMs (animated=%s)', async (animated) => {
  const id = 'cccccccc-0000-4000-8000-cccccccccccc';
  const token = `<${animated ? 'a' : ''}:dance:${id}>`;
  const content = `primera 😀\n${token} final`;
  const url = `https://media.test/dance.${animated ? 'gif' : 'png'}`;
  vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({emojis: [{id, serverId: 'server', name: 'dance', url, animated, available: true}]});
  messages = [{...initial, content}];
  open();
  const image = await screen.findByRole('img', {name: ':dance:'});
  expect(image).toHaveAttribute('src', url);
  const paragraph = image.closest('[data-native-style]')!;
  const style = JSON.parse(paragraph.getAttribute('data-native-style')!);
  expect(style.lineHeight).toBeUndefined();
  expect(style.fontSize).toBe(13);
  expect(style.includeFontPadding).toBe(true);
});
