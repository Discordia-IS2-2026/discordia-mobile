import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Alert } from "react-native";
import type { AlertButton } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Poll } from "@discordia/core";

import { CreatePollSheet } from "../src/components/CreatePollSheet";
import { PollCard } from "../src/components/PollCard";

vi.mock("react-native", () => import("./nativeTestHost"));

const ME = "me-1";

const basePoll = (overrides: Partial<Poll> = {}): Poll => ({
  question: "¿Qué comemos?",
  answers: [
    { answerId: 1, text: "Pizza", emoji: "🍕", voterIds: ["otro"] },
    { answerId: 2, text: "Empanadas", emoji: null, voterIds: [] },
  ],
  allowMultiselect: false,
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  endedAt: null,
  ...overrides,
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PollCard (mobile)", () => {
  it("elige una respuesta y vota", async () => {
    const onVote = vi.fn().mockResolvedValue(undefined);
    render(<PollCard currentUserId={ME} isAuthor={false} onVote={onVote} poll={basePoll()} />);

    expect(screen.getByText("Elegí una respuesta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Empanadas" }));
    expect(screen.getByRole("radio", { name: "Empanadas" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Votar" }));

    await waitFor(() => expect(onVote).toHaveBeenCalledWith([2]));
  });

  it("con su voto muestra resultados y deja quitarlo", async () => {
    const onVote = vi.fn().mockResolvedValue(undefined);
    const poll = basePoll();
    poll.answers[1]!.voterIds = [ME];
    render(<PollCard currentUserId={ME} isAuthor={false} onVote={onVote} poll={poll} />);

    expect(screen.getByText("Ya votaste")).toBeInTheDocument();
    expect(screen.getByText("✓ Tu voto")).toBeInTheDocument();
    expect(screen.getByText("2 votos")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Quitar voto"));

    await waitFor(() => expect(onVote).toHaveBeenCalledWith([]));
  });

  it("terminada: marca la ganadora y no deja votar", () => {
    render(
      <PollCard
        currentUserId={ME}
        isAuthor
        onEnd={vi.fn()}
        onVote={vi.fn()}
        poll={basePoll({ endedAt: new Date().toISOString() })}
      />,
    );

    expect(screen.getByText("Resultados finales")).toBeInTheDocument();
    expect(screen.getByText("Ganadora")).toBeInTheDocument();
    expect(screen.queryByText("Votar")).not.toBeInTheDocument();
    expect(screen.queryByText("Finalizar")).not.toBeInTheDocument();
  });

  it("el autor la finaliza después de confirmar", async () => {
    const onEnd = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons?: AlertButton[]) => {
      buttons?.find((button) => button.style === "destructive")?.onPress?.();
    });
    render(<PollCard currentUserId={ME} isAuthor onEnd={onEnd} onVote={vi.fn()} poll={basePoll()} />);

    fireEvent.click(screen.getByText("Finalizar"));

    await waitFor(() => expect(onEnd).toHaveBeenCalled());
  });
});

describe("CreatePollSheet (mobile)", () => {
  it("publica pregunta, respuestas, duración y selección múltiple", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<CreatePollSheet onClose={onClose} onCreate={onCreate} recentEmojis={[]} visible />);

    fireEvent.change(screen.getByLabelText("Pregunta"), { target: { value: "¿Qué comemos?" } });
    fireEvent.change(screen.getByLabelText("Respuesta 1"), { target: { value: "Pizza" } });
    fireEvent.change(screen.getByLabelText("Respuesta 2"), { target: { value: "Empanadas" } });
    fireEvent.click(screen.getByText("＋ Agregar otra respuesta"));
    expect(screen.getByLabelText("Respuesta 3")).toBeInTheDocument();
    fireEvent.click(screen.getByText("1 semana"));
    fireEvent.click(screen.getByRole("switch", { name: "Permitir varias respuestas" }));
    fireEvent.click(screen.getByText("Publicar"));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({
        question: "¿Qué comemos?",
        answers: [
          { text: "Pizza", emoji: null },
          { text: "Empanadas", emoji: null },
        ],
        allowMultiselect: true,
        durationHours: 168,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("sin dos respuestas no se puede publicar", () => {
    const onCreate = vi.fn();
    render(<CreatePollSheet onClose={vi.fn()} onCreate={onCreate} recentEmojis={[]} visible />);

    fireEvent.change(screen.getByLabelText("Pregunta"), { target: { value: "¿Qué comemos?" } });
    fireEvent.change(screen.getByLabelText("Respuesta 1"), { target: { value: "Pizza" } });
    fireEvent.click(screen.getByText("Publicar"));

    expect(onCreate).not.toHaveBeenCalled();
  });
});
