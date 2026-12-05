import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, AuthContext, FriendsContext, PresenceContext } from "@discordia/core";
import type {
  AuthContextValue,
  FriendEntry,
  FriendRelationship,
  FriendsContextValue,
  PublicUser,
} from "@discordia/core";

import { DirectBlockControl } from "../src/components/DirectBlockControl";
import { FriendActions } from "../src/friends/FriendActions";
import { FriendRequestWatcher } from "../src/friends/FriendRequestWatcher";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { FriendsScreen } from "../src/screens/FriendsScreen";

// US Amigos (mobile): pantalla de Amigos, acciones por usuario, aviso de solicitud
// y bloqueo que corta la amistad.

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  toggle: vi.fn(async () => true),
}));
vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@discordia/core")>();
  return {
    ...actual,
    // Bloqueo ya resuelto: "no bloqueado", y bloquear sale bien.
    useDirectBlock: () => ({
      enabled: true,
      blocked: false,
      canSend: true,
      busy: false,
      error: null,
      toggle: mocks.toggle,
      reload: vi.fn(),
      markSendUnavailable: vi.fn(),
    }),
  };
});

const ME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BETO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CARO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const person = (id: string, name: string): PublicUser => ({ id, name, avatar_url: null });
const entry = (id: string, name: string): FriendEntry => ({
  user: person(id, name),
  since: "2026-11-22T12:00:00.000Z",
});

const auth = {
  user: { id: ME, name: "Ana", email: "ana@test.local", role: "user", created_at: "2026-01-01" },
  accessToken: "token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
} as AuthContextValue;

const friendsValue = (overrides: Partial<FriendsContextValue> = {}): FriendsContextValue => {
  const value: FriendsContextValue = {
    friends: [],
    incoming: [],
    outgoing: [],
    loading: false,
    loadError: false,
    pendingCount: 0,
    relationshipOf: () => "none",
    isBusy: () => false,
    sendRequest: vi.fn(async () => ({ user: person(BETO, "Beto"), status: "outgoing" as const })),
    accept: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    reload: vi.fn(),
    onIncomingRequest: () => () => undefined,
    ...overrides,
  };
  return { ...value, pendingCount: overrides.pendingCount ?? value.incoming.length };
};

function RouteProbe({ start }: { start?: Route }) {
  const { route, go } = useNav();
  useEffect(() => {
    if (start) go(start);
  }, [start, go]);
  return <span data-testid="route">{JSON.stringify(route)}</span>;
}

const renderWith = (value: FriendsContextValue, ui: ReactNode, start?: Route) =>
  render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <FriendsContext.Provider value={value}>
          <RouteProbe start={start} />
          {ui}
        </FriendsContext.Provider>
      </NavigationProvider>
    </AuthContext.Provider>,
  );

/** Toca el botón de una alerta (Alert.alert(title, message, buttons)). */
const pressAlertButton = (text: string) => {
  const buttons = mocks.alert.mock.calls.at(-1)?.[2] as Array<{ text: string; onPress?: () => void }>;
  buttons.find((button) => button.text === text)?.onPress?.();
};

beforeEach(() => {
  mocks.alert.mockReset();
  mocks.toggle.mockClear();
});
afterEach(() => cleanup());

describe("FriendsScreen", () => {
  it("opens on Pendientes with incoming requests and accepts or declines", async () => {
    const value = friendsValue({
      incoming: [entry(BETO, "Beto")],
      outgoing: [entry(CARO, "Caro")],
    });
    renderWith(value, <FriendsScreen />);

    expect(screen.getByRole("tab", { name: /Pendientes/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Te envió una solicitud")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aceptar la solicitud de Beto" }));
    expect(value.accept).toHaveBeenCalledWith(BETO);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar la solicitud a Caro" }));
    expect(value.remove).toHaveBeenCalledWith(CARO);
  });

  it("muestra el texto del estado real de cada amigo (no molestar, ausente)", () => {
    const value = friendsValue({ friends: [entry(BETO, "Beto"), entry(CARO, "Caro")] });
    renderWith(
      value,
      <PresenceContext.Provider
        value={{
          presence: { [BETO]: "dnd", [CARO]: "idle" },
          isConnected: true,
          watch: () => () => {},
          choice: "auto",
          setChoice: () => {},
          reportActivity: () => {},
        }}
      >
        <FriendsScreen initialTab="friends" />
      </PresenceContext.Provider>,
    );
    expect(screen.getByRole("button", { name: "Beto" })).toHaveTextContent("No molestar");
    expect(screen.getByRole("button", { name: "Caro" })).toHaveTextContent("Ausente");
    expect(screen.queryByText("En línea")).not.toBeInTheDocument();
  });

  it("shows the API error of an action by code", async () => {
    const accept = vi.fn(async () => {
      throw new ApiError("x", 404, { code: "friend_request_not_found" });
    });
    renderWith(friendsValue({ incoming: [entry(BETO, "Beto")], accept }), <FriendsScreen />);

    fireEvent.click(screen.getByRole("button", { name: "Aceptar la solicitud de Beto" }));
    await waitFor(() =>
      expect(mocks.alert).toHaveBeenCalledWith("Amigos", "Esa solicitud ya no está disponible."),
    );
  });

  it("lists friends, opens a DM and removes one after confirming", () => {
    const value = friendsValue({ friends: [entry(BETO, "Beto")] });
    renderWith(value, <FriendsScreen />);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Beto" }));
    expect(mocks.alert.mock.calls.at(-1)?.[0]).toBe("Eliminar amigo");
    pressAlertButton("Eliminar");
    expect(value.remove).toHaveBeenCalledWith(BETO);

    fireEvent.click(screen.getByRole("button", { name: "Mandar MD a Beto" }));
    expect(JSON.parse(screen.getByTestId("route").textContent!)).toEqual({
      name: "direct-message",
      recipientId: BETO,
    });
  });

  it("sends a request by username from Agregar", async () => {
    const sendRequest = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("x", 409, { code: "already_friends" }))
      .mockResolvedValueOnce({ user: person(BETO, "Beto"), status: "outgoing" });
    renderWith(friendsValue({ sendRequest }), <FriendsScreen initialTab="add" />);

    const input = screen.getByRole("textbox", { name: "Nombre de usuario" });
    fireEvent.change(input, { target: { value: "beto" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya son amigos.");

    fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud" }));
    expect(
      await screen.findByText("Le enviaste una solicitud de amistad a Beto."),
    ).toBeInTheDocument();
    expect(sendRequest).toHaveBeenCalledWith({ username: "beto" });
  });
});

describe("FriendActions", () => {
  const states: Array<[FriendRelationship, string[]]> = [
    ["none", ["Agregar amigo"]],
    ["outgoing", ["Cancelar solicitud de amistad"]],
    ["incoming", ["Aceptar solicitud de amistad", "Rechazar solicitud de amistad"]],
    ["friends", ["Eliminar amigo"]],
  ];
  it.each(states)("offers the right actions for %s", (relationship, labels) => {
    renderWith(
      friendsValue({ relationshipOf: () => relationship }),
      <FriendActions userId={BETO} userName="Beto" variant="menu" />,
    );
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(labels);
  });

  it("renders nothing for myself or a bot", () => {
    renderWith(
      friendsValue(),
      <>
        <FriendActions userId={ME.toUpperCase()} userName="Yo" />
        <FriendActions isBot userId={BETO} userName="Bot" />
      </>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("closes the menu and sends the request by id", () => {
    const onSelect = vi.fn();
    const value = friendsValue();
    renderWith(value, <FriendActions onSelect={onSelect} userId={BETO} userName="Beto" variant="menu" />);
    fireEvent.click(screen.getByRole("button", { name: "Agregar amigo" }));
    expect(onSelect).toHaveBeenCalled();
    expect(value.sendRequest).toHaveBeenCalledWith({ userId: BETO });
  });
});

describe("FriendRequestWatcher", () => {
  it("alerts a new incoming request and opens Pendientes", async () => {
    let announce!: (user: PublicUser) => void;
    const value = friendsValue({
      onIncomingRequest: (listener) => {
        announce = listener;
        return () => undefined;
      },
    });
    renderWith(value, <FriendRequestWatcher />, { name: "home" });

    await waitFor(() => expect(announce).toBeTypeOf("function"));
    announce(person(BETO, "Beto"));
    expect(mocks.alert).toHaveBeenCalledWith(
      "Solicitud de amistad",
      "Beto te envió una solicitud de amistad.",
      expect.any(Array),
    );
    pressAlertButton("Ver");
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId("route").textContent!)).toEqual({
        name: "friends",
        tab: "pending",
      }),
    );
  });
});

describe("DirectBlockControl", () => {
  it("blocking a friend also removes the friendship", async () => {
    const value = friendsValue({ relationshipOf: () => "friends" });
    renderWith(value, <DirectBlockControl actorId={ME} userId={BETO} userName="Beto" />);

    fireEvent.click(screen.getByRole("button", { name: "Bloquear usuario" }));
    expect(mocks.alert.mock.calls.at(-1)?.[1]).toContain("si son amigos, dejarán de serlo");
    pressAlertButton("Bloquear");

    await waitFor(() => expect(value.remove).toHaveBeenCalledWith(BETO));
    expect(mocks.toggle).toHaveBeenCalled();
  });
});
