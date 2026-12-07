import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as core from "@discordia/core";
import { ApiError } from "@discordia/core";
import type { ForwardTarget } from "@discordia/core";

import { ForwardMessageSheet } from "../src/components/ForwardMessageSheet";
import { ForwardedFrame } from "../src/components/ForwardedFrame";

vi.mock("react-native", () => import("./nativeTestHost"));

const mocks = vi.hoisted(() => ({
  forwardMessage: vi.fn(),
  useForwardTargets: vi.fn(),
}));

vi.mock("@discordia/core", async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  forwardMessage: mocks.forwardMessage,
  useForwardTargets: mocks.useForwardTargets,
}));

const general: ForwardTarget = {
  kind: "channel",
  channelId: "c-1",
  channelName: "general",
  serverId: "s-1",
  serverName: "Discordia",
  serverIconUrl: null,
  isThread: false,
};
const ana: ForwardTarget = { kind: "dm", recipientId: "u-2", name: "Ana", avatarUrl: null };
const message = { messageId: "msg-1", content: "mirá esto", attachments: [] };

beforeEach(() => {
  mocks.useForwardTargets.mockReturnValue({ targets: [ana, general], loading: false, error: null });
  mocks.forwardMessage.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ForwardMessageSheet (mobile)", () => {
  it("desde un canal, deja elegir si se muestra el origen (apagado por defecto)", async () => {
    const onClose = vi.fn();
    const onForwarded = vi.fn();
    render(
      <ForwardMessageSheet
        message={message}
        onClose={onClose}
        onForwarded={onForwarded}
        origin={{ kind: "channel", channelId: "c-0" }}
      />,
    );

    expect(screen.getByText("mirá esto")).toBeInTheDocument();
    const toggle = screen.getByRole("switch", { name: "Mostrar de qué servidor viene" });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("radio", { name: "Ana, Mensaje directo" }));
    fireEvent.click(screen.getByRole("button", { name: "Reenviar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.forwardMessage).toHaveBeenCalledWith({
      messageId: "msg-1",
      origin: { kind: "channel", channelId: "c-0" },
      target: ana,
      showSource: true,
    });
    expect(onForwarded).toHaveBeenCalledWith(ana);
  });

  it("desde un chat privado no ofrece mostrar el origen", async () => {
    render(
      <ForwardMessageSheet
        message={message}
        onClose={vi.fn()}
        origin={{ kind: "dm", conversationId: "d-1" }}
      />,
    );

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "#general, Discordia" }));
    fireEvent.click(screen.getByRole("button", { name: "Reenviar" }));

    await waitFor(() =>
      expect(mocks.forwardMessage).toHaveBeenCalledWith(
        expect.objectContaining({ target: general, showSource: false }),
      ),
    );
  });

  it("filtra por nombre y muestra el error sin cerrar", async () => {
    mocks.forwardMessage.mockRejectedValue(
      new ApiError("error", 403, { error: { code: "direct_message_blocked", message: "x" } }),
    );
    const onClose = vi.fn();
    render(
      <ForwardMessageSheet
        message={message}
        onClose={onClose}
        origin={{ kind: "dm", conversationId: "d-1" }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Buscar destino"), { target: { value: "an" } });
    expect(screen.queryByRole("radio", { name: "#general, Discordia" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Ana, Mensaje directo" }));
    fireEvent.click(screen.getByRole("button", { name: "Reenviar" }));

    expect(await screen.findByText("No podés enviarle mensajes a este usuario.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("ForwardedFrame (mobile)", () => {
  it("con origen muestra Reenviado y de dónde viene", () => {
    render(
      <ForwardedFrame
        forwarded={{
          source: { channelId: "c", messageId: "m", channelName: "general", serverName: "Discordia" },
        }}
      >
        <span>hola</span>
      </ForwardedFrame>,
    );

    expect(screen.getByText("↪ Reenviado")).toBeInTheDocument();
    expect(screen.getByText("#general · Discordia")).toBeInTheDocument();
  });

  it("sin origen solo dice Reenviado; sin marca no agrega nada", () => {
    const { rerender } = render(
      <ForwardedFrame forwarded={{ source: null }}>
        <span>hola</span>
      </ForwardedFrame>,
    );
    expect(screen.getByText("↪ Reenviado")).toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();

    rerender(
      <ForwardedFrame forwarded={undefined}>
        <span>hola</span>
      </ForwardedFrame>,
    );
    expect(screen.queryByText("↪ Reenviado")).not.toBeInTheDocument();
  });
});
