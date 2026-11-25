import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, messagesApi } from "@discordia/core";
import type { MessageComponent } from "@discordia/core";

import { MessageComponents } from "../src/components/MessageComponents";

vi.mock("react-native", () => import("./nativeTestHost"));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const buttons: MessageComponent[] = [
  { type: "button", id: "music:toggle", label: "Pausar o reanudar", emoji: "⏯️" },
  { type: "button", id: "music:skip", label: "Saltar canción", emoji: "⏭️" },
];

describe("botones del reproductor (mobile)", () => {
  it("muestra ⏯️ ⏭️ y al tocar uno avisa al bot", async () => {
    const press = vi.spyOn(messagesApi, "pressComponent").mockResolvedValue(undefined);
    render(<MessageComponents channelId="c1" components={buttons} messageId="m1" />);

    expect(screen.getByText("⏯️")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Saltar canción" }));

    expect(press).toHaveBeenCalledWith("c1", "m1", "music:skip");
    await waitFor(() => expect(press).toHaveBeenCalledTimes(1));
  });

  it("si el botón ya no está activo lo dice", async () => {
    vi.spyOn(messagesApi, "pressComponent").mockRejectedValue(new ApiError("nf", 404, null));
    render(<MessageComponents channelId="c1" components={buttons} messageId="m1" />);

    fireEvent.click(screen.getByRole("button", { name: "Pausar o reanudar" }));

    expect(await screen.findByText("Este botón ya no está activo.")).toBeInTheDocument();
  });

  it("sin botones no muestra nada; aislado, no se pueden tocar", () => {
    const press = vi.spyOn(messagesApi, "pressComponent").mockResolvedValue(undefined);
    const { container, unmount } = render(<MessageComponents channelId="c1" messageId="m1" />);
    expect(container).toBeEmptyDOMElement();
    unmount();

    render(
      <MessageComponents
        channelId="c1"
        components={buttons}
        disabledReason="Estás aislado"
        messageId="m1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Saltar canción" }));
    expect(press).not.toHaveBeenCalled();
  });
});
