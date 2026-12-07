import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, gifsApi } from "@discordia/core";
import type { Gif, GifPage, MessageAttachment } from "@discordia/core";

import { GIF_SEARCH_DEBOUNCE_MS, GifPickerSheet } from "../src/components/GifPickerSheet";
import {
  MessageAttachments,
  gifSize,
  pendingAttachments,
  sentAttachments,
} from "../src/components/MessageAttachments";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const gif = (id: string, title = `GIF ${id}`): Gif => ({
  id,
  title,
  url: `https://media2.giphy.com/media/${id}/giphy.mp4`,
  previewUrl: `https://media2.giphy.com/media/${id}/200.mp4`,
  stillUrl: `https://media2.giphy.com/media/${id}/giphy_s.gif`,
  gifUrl: `https://media2.giphy.com/media/${id}/200.gif`,
  previewGifUrl: `https://media2.giphy.com/media/${id}/100.gif`,
  width: 480,
  height: 270,
  sizeBytes: 1000,
});

const page = (ids: string[], next: number | null = null): GifPage => ({
  results: ids.map((id) => gif(id)),
  next,
});

beforeEach(() => {
  vi.spyOn(gifsApi, "trending").mockResolvedValue(page(["t1", "t2"]));
  vi.spyOn(gifsApi, "search").mockResolvedValue(page(["s1"]));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GifPickerSheet (mobile)", () => {
  it("al abrir muestra tendencias con el GIF chico y la atribución de GIPHY", async () => {
    render(<GifPickerSheet onClose={vi.fn()} onSelect={vi.fn()} visible />);

    const tile = await screen.findByRole("button", { name: "GIF t1" });
    expect(tile.querySelector("img")).toHaveAttribute("src", gif("t1").previewGifUrl);
    expect(screen.getByText("Tendencias")).toBeInTheDocument();
    expect(screen.getByText("Powered by GIPHY")).toBeInTheDocument();
  });

  it("cerrado no le pega a GIPHY", () => {
    render(<GifPickerSheet onClose={vi.fn()} onSelect={vi.fn()} visible={false} />);

    expect(gifsApi.trending).not.toHaveBeenCalled();
  });

  it("busca recién cuando se deja de escribir", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<GifPickerSheet onClose={vi.fn()} onSelect={vi.fn()} visible />);
    await screen.findByRole("button", { name: "GIF t1" });

    const input = screen.getByLabelText("Buscar GIFs");
    fireEvent.change(input, { target: { value: "ga" } });
    fireEvent.change(input, { target: { value: "gato" } });
    expect(gifsApi.search).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(GIF_SEARCH_DEBOUNCE_MS));

    expect(await screen.findByRole("button", { name: "GIF s1" })).toBeInTheDocument();
    expect(gifsApi.search).toHaveBeenCalledTimes(1);
    expect(gifsApi.search).toHaveBeenCalledWith("gato", 0, expect.any(AbortSignal));
  });

  it("tocar un GIF lo devuelve completo", async () => {
    const onSelect = vi.fn();
    render(<GifPickerSheet onClose={vi.fn()} onSelect={onSelect} visible />);

    fireEvent.click(await screen.findByRole("button", { name: "GIF t2" }));

    expect(onSelect).toHaveBeenCalledWith(gif("t2"));
  });

  it("sin resultados lo dice", async () => {
    vi.mocked(gifsApi.trending).mockResolvedValue(page([]));
    render(<GifPickerSheet onClose={vi.fn()} onSelect={vi.fn()} visible />);

    expect(await screen.findByText(/No encontramos GIFs/)).toBeInTheDocument();
  });

  it("si GIPHY no está configurado muestra el error en castellano", async () => {
    vi.mocked(gifsApi.trending).mockRejectedValue(
      new ApiError("x", 503, { error: { code: "gifs_unavailable", message: "x" } }),
    );
    render(<GifPickerSheet onClose={vi.fn()} onSelect={vi.fn()} visible />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Los GIFs no están disponibles.");
  });

  it("Cerrar llama a onClose", async () => {
    const onClose = vi.fn();
    render(<GifPickerSheet onClose={onClose} onSelect={vi.fn()} visible />);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    expect(onClose).toHaveBeenCalled();
  });
});

describe("GIFs en los mensajes (mobile)", () => {
  const stored: MessageAttachment = {
    kind: "gif",
    provider: "giphy",
    providerId: "abc",
    url: "https://media2.giphy.com/media/abc/giphy.mp4",
    name: "Gato bailando",
    contentType: "video/mp4",
    sizeBytes: 123456,
    stillUrl: "https://media2.giphy.com/media/abc/giphy_s.gif",
    gifUrl: "https://media2.giphy.com/media/abc/200.gif",
    width: 480,
    height: 270,
  };

  it("muestra el GIF animado (no el MP4) con la etiqueta GIF y sin tarjeta de archivo", () => {
    render(<MessageAttachments attachments={sentAttachments([stored])} />);

    const box = screen.getByLabelText("GIF: Gato bailando");
    expect(box.querySelector("img")).toHaveAttribute("src", stored.gifUrl);
    expect(screen.getByText("GIF")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reproducir/ })).not.toBeInTheDocument();
  });

  it("sin gifUrl (mensaje viejo) cae al cuadro fijo", () => {
    render(
      <MessageAttachments attachments={sentAttachments([{ ...stored, gifUrl: undefined }])} />,
    );

    expect(screen.getByLabelText("GIF: Gato bailando").querySelector("img")).toHaveAttribute(
      "src",
      stored.stillUrl,
    );
  });

  it("el pendiente muestra el GIF elegido en lugar de archivos", () => {
    const pending = pendingAttachments(undefined, gif("abc"));
    render(<MessageAttachments attachments={pending} pending />);

    expect(screen.getByLabelText("GIF: GIF abc").querySelector("img")).toHaveAttribute(
      "src",
      gif("abc").gifUrl,
    );
  });

  it("escala a 240×200 como máximo y conserva la proporción", () => {
    expect(gifSize({ width: 480, height: 270 })).toEqual({ width: 240, height: 135 });
    expect(gifSize({ width: 200, height: 400 })).toEqual({ width: 100, height: 200 });
    expect(gifSize({ width: 100, height: 50 })).toEqual({ width: 100, height: 50 });
    expect(gifSize({})).toEqual({ width: 240, height: 160 });
  });
});
