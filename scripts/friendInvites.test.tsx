import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, FriendsContext, friendInvitesApi } from "@discordia/core";
import type { FriendsContextValue } from "@discordia/core";

import { FriendInviteSection } from "../src/friends/FriendInviteSection";

// US Amigos, link de invitación (mobile): compartir, revocar y pegar un link.

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  share: vi.fn(async () => ({ action: "sharedAction" })),
}));
vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
  Share: { share: mocks.share },
}));

const CODE = "Ab3_dE-fGh1jK2lM3nO4pQ";
const ANA = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Ana",
  avatar_url: null,
};

const friendsValue = (): FriendsContextValue => ({
  friends: [],
  incoming: [],
  outgoing: [],
  loading: false,
  loadError: false,
  pendingCount: 0,
  relationshipOf: () => "none",
  isBusy: () => false,
  sendRequest: vi.fn(),
  accept: vi.fn(),
  remove: vi.fn(),
  reload: vi.fn(),
  onIncomingRequest: () => () => undefined,
});

const renderSection = (value = friendsValue()) => {
  render(
    <FriendsContext.Provider value={value}>
      <FriendInviteSection />
    </FriendsContext.Provider>,
  );
  return value;
};

const paste = (text: string) =>
  fireEvent.change(screen.getByLabelText("Link de invitación"), {
    target: { value: text },
  });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mocks.alert.mockReset();
  mocks.share.mockClear();
});

describe("FriendInviteSection", () => {
  it("shares the web link of my invite", async () => {
    vi.spyOn(friendInvitesApi, "mine").mockResolvedValue({
      code: CODE,
      expires_at: "2026-11-29T12:00:00.000Z",
    });
    renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Compartir mi link" }));
    await waitFor(() => expect(mocks.share).toHaveBeenCalledOnce());
    const [{ message }] = mocks.share.mock.calls[0] as unknown as [
      { message: string },
    ];
    expect(message).toContain(`/friend-invite/${CODE}`);
  });

  it("revokes after confirming", async () => {
    const revoke = vi
      .spyOn(friendInvitesApi, "revoke")
      .mockResolvedValue(undefined);
    renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Revocar" }));
    const buttons = mocks.alert.mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === "Revocar")?.onPress?.();
    await waitFor(() => expect(revoke).toHaveBeenCalledOnce());
  });

  it("pasting a link shows who invites and accepting reloads the list", async () => {
    const preview = vi.spyOn(friendInvitesApi, "preview").mockResolvedValue({
      inviter: ANA,
      expires_at: "2026-11-29T12:00:00.000Z",
      status: "none",
    });
    const accept = vi
      .spyOn(friendInvitesApi, "accept")
      .mockResolvedValue({ user: ANA, status: "friends" });
    const value = renderSection();

    paste(`https://discordia.example/friend-invite/${CODE}`);
    fireEvent.click(screen.getByRole("button", { name: "Ver invitación" }));
    expect(
      await screen.findByText("Te invitó a ser su amigo."),
    ).toBeInTheDocument();
    expect(preview).toHaveBeenCalledWith(CODE);

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    expect(
      await screen.findByText("Ahora sos amigo de Ana."),
    ).toBeInTheDocument();
    expect(accept).toHaveBeenCalledWith(CODE);
    expect(value.reload).toHaveBeenCalled();
  });

  it("own link or existing friend: no accept button", async () => {
    vi.spyOn(friendInvitesApi, "preview").mockResolvedValue({
      inviter: ANA,
      expires_at: "2026-11-29T12:00:00.000Z",
      status: "self",
    });
    renderSection();
    paste(CODE);
    fireEvent.click(screen.getByRole("button", { name: "Ver invitación" }));
    expect(await screen.findByText("Es tu propio link.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Agregar" }),
    ).not.toBeInTheDocument();
  });

  it("text that is not a link disables the lookup", () => {
    renderSection();
    paste("hola");
    expect(
      screen.getByText("Eso no parece un link de invitación de amistad."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ver invitación" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("an expired link explains it", async () => {
    vi.spyOn(friendInvitesApi, "preview").mockRejectedValue(
      new ApiError("no", 404, { code: "friend_invite_not_found" }),
    );
    renderSection();
    paste(CODE);
    fireEvent.click(screen.getByRole("button", { name: "Ver invitación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "venció o fue revocado",
    );
  });
});
