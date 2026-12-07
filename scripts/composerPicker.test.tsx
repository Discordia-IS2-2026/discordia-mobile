import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gifsApi, resetEmojiCache, serversApi } from "@discordia/core";
import type { Gif, ServerSummary } from "@discordia/core";

import {
  ComposerPickerSheet,
  rememberedComposerPickerTab,
} from "../src/components/ComposerPickerSheet";
import type {
  ComposerCustomEmojis,
  ComposerPickerTab,
} from "../src/components/ComposerPickerSheet";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

const server: ServerSummary = { id: "server-1", name: "Night Coders", ownerId: "me", iconUrl: null };
const gif: Gif = {
  id: "g1",
  title: "Gato bailando",
  url: "https://media2.giphy.com/media/g1/giphy.mp4",
  previewUrl: "https://media2.giphy.com/media/g1/200.mp4",
  stillUrl: "https://media2.giphy.com/media/g1/giphy_s.gif",
  gifUrl: "https://media2.giphy.com/media/g1/200.gif",
  previewGifUrl: "https://media2.giphy.com/media/g1/100.gif",
  width: 480,
  height: 270,
  sizeBytes: 1000,
};

/** La hoja con el estado de pestaña real, como la usan ChannelScreen y DirectMessageScreen. */
function Harness(props: {
  initial?: ComposerPickerTab;
  custom?: ComposerCustomEmojis;
  onInsertEmoji?: (emoji: string) => void;
  onSendGif?: (gif: Gif) => void;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState<ComposerPickerTab>(props.initial ?? "emoji");
  return (
    <ComposerPickerSheet
      custom={props.custom}
      onClose={props.onClose ?? vi.fn()}
      onInsertEmoji={props.onInsertEmoji ?? vi.fn()}
      onSendGif={props.onSendGif}
      onTabChange={setTab}
      recentEmojis={[]}
      tab={tab}
    />
  );
}

const customFor = (onLocked = vi.fn()): ComposerCustomEmojis => ({
  server,
  servers: [server],
  isPremium: false,
  onLocked,
});

const tabs = () =>
  within(screen.getByLabelText("Tipo de contenido"))
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label"));

beforeEach(() => {
  resetEmojiCache();
  vi.spyOn(gifsApi, "trending").mockResolvedValue({ results: [gif], next: null });
  vi.spyOn(serversApi, "listEmojis").mockImplementation(async (serverId) => ({
    serverId,
    emojis: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        serverId,
        name: "gg",
        url: "http://media/emoji/1.png",
        animated: false,
        createdBy: "me",
        createdAt: "2026-11-23T00:00:00.000Z",
      },
    ],
    capacity: 50,
    canManage: true,
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("hoja de emojis y GIFs del composer (mobile)", () => {
  it("en un canal: tres pestañas, Emojis seleccionada", () => {
    render(<Harness custom={customFor()} onSendGif={vi.fn()} />);
    expect(tabs()).toEqual(["Emojis", "Personalizados", "GIFs"]);
    expect(screen.getByRole("tab", { name: "Emojis" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Buscar emoji")).toBeInTheDocument();
  });

  it("en un MD (sin custom): solo Emojis y GIFs", () => {
    render(<Harness onSendGif={vi.fn()} />);
    expect(tabs()).toEqual(["Emojis", "GIFs"]);
  });

  it("elegir un emoji estándar lo inserta", () => {
    const onInsertEmoji = vi.fn();
    render(<Harness custom={customFor()} onInsertEmoji={onInsertEmoji} onSendGif={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Buscar emoji"), { target: { value: "pulgar" } });
    fireEvent.click(screen.getAllByRole("button", { name: /pulgar/i })[0]);
    expect(onInsertEmoji).toHaveBeenCalledWith(expect.any(String));
  });

  it("Personalizados: muestra los del servidor con gestión e inserta el token", async () => {
    const onInsertEmoji = vi.fn();
    render(<Harness custom={customFor()} onInsertEmoji={onInsertEmoji} onSendGif={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Personalizados" }));
    expect(screen.getByText("Emojis personalizados")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Cargar" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: ":gg:" }));
    expect(onInsertEmoji).toHaveBeenCalledWith("<:gg:00000000-0000-4000-8000-000000000001>");
    // Una sola hoja: la pestaña no abre otro Modal.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("GIFs: elegir uno lo envía", async () => {
    const onSendGif = vi.fn();
    render(<Harness custom={customFor()} onSendGif={onSendGif} />);
    fireEvent.click(screen.getByRole("tab", { name: "GIFs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Gato bailando" }));
    expect(onSendGif).toHaveBeenCalledWith(gif);
  });

  it("recuerda la última pestaña elegida (si sigue disponible)", () => {
    render(<Harness custom={customFor()} onSendGif={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "GIFs" }));
    expect(rememberedComposerPickerTab(["emoji", "custom", "gif"])).toBe("gif");
    // En un MD sin GIFs (o sin la pestaña recordada) vuelve a Emojis.
    expect(rememberedComposerPickerTab(["emoji"])).toBe("emoji");
  });

  it("Cerrar cierra la hoja", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
