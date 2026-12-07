import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mediaApi, resetEmojiCache, serversApi } from "@discordia/core";
import type { ServerEmoji, ServerSummary } from "@discordia/core";

import { CustomEmojiText, ReactionEmoji } from "../src/components/CustomEmoji";
import { EmojiPicker } from "../src/components/EmojiPicker";
import { appendEmojiToDraft, emptyMentionDraft, serializeMentionDraft, updateMentionDraft } from "../src/mentionDraft";
import { ServerEmojiSheet } from "../src/components/ServerEmojiSheet";
import { pickedEmojiProblem, pickedEmojiType } from "../src/emojiUpload";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const picker = vi.hoisted(() => ({
  requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: vi.fn(),
}));
vi.mock("expo-image-picker", () => picker);

const server: ServerSummary = { id: "server-1", name: "Night Coders", ownerId: "owner", iconUrl: null };
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const emoji = (n: number, name: string, animated = false): ServerEmoji => ({
  id: ID(n),
  serverId: server.id,
  name,
  url: `http://media/emoji/${n}.png`,
  animated,
  createdBy: "owner",
  createdAt: "2026-11-23T00:00:00.000Z",
});

beforeEach(() => resetEmojiCache());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("borrador con emojis personalizados", () => {
  it("se ve :nombre: y se envía <:nombre:id>; editarlo lo deja como texto", () => {
    const draft = appendEmojiToDraft(updateMentionDraft(emptyMentionDraft(), "gg "), `<:gg:${ID(1)}>`, "gg");
    expect(draft.text).toBe("gg :gg:");
    expect(serializeMentionDraft(draft)).toBe(`gg <:gg:${ID(1)}>`);
    expect(serializeMentionDraft(updateMentionDraft(draft, "gg :g:"))).toBe("gg :g:");
  });
});

describe("selector (mobile)", () => {
  it("muestra la pestaña del servidor e inserta el token", () => {
    const onSelect = vi.fn();
    render(
      <EmojiPicker
        customEmojis={[emoji(1, "party_blob", true)]}
        onClose={vi.fn()}
        onSelect={onSelect}
        recentEmojis={[`<:viejo:${ID(9)}>`]}
        visible
      />,
    );
    // Un personalizado en recientes no arma la pestaña "Reciente" con un token crudo.
    expect(screen.queryByRole("tab", { name: "Usados recientemente" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Emojis del servidor" }));
    fireEvent.click(screen.getByRole("button", { name: ":party_blob:" }));
    expect(onSelect).toHaveBeenCalledWith(`<a:party_blob:${ID(1)}>`);
  });
});

describe("render de mensajes y reacciones", () => {
  // These assertions cover the native layout contract, not Android font pixels.
  // Actual glyph bounds and font scaling still require a device check.
  it.each([[22, 19], [26, 22]])('keeps a stable %s slot with a smaller %s Unicode glyph', (size, fontSize) => {
    for (const value of ['👍', '❤️', '😂', '🎉', '😮', '😢', '👋🏽', '👨‍👩‍👧‍👦', '🇦🇷', '1️⃣']) {
      const { container, unmount } = render(
        <ReactionEmoji emoji={value} size={size} textStyle={{ color: '#fff', fontSize: 28, lineHeight: 19 }} />,
      );
      const slot = container.firstElementChild!;
      const slotStyle = JSON.parse(slot.getAttribute('data-native-view-style')!);
      expect(slotStyle).toMatchObject({ width: size, height: size, alignItems: 'center', justifyContent: 'center' });
      expect(slotStyle.overflow).not.toBe('hidden');
      const text = screen.getByText(value);
      const textStyle = JSON.parse(text.getAttribute('data-native-style')!);
      expect(textStyle).toMatchObject({ fontSize, flexShrink: 0, color: '#fff' });
      expect(textStyle.fontSize).toBeLessThan(slotStyle.width);
      for (const property of ['lineHeight', 'width', 'height', 'maxWidth', 'maxHeight']) {
        expect(textStyle[property]).toBeUndefined();
      }
      expect(text).not.toHaveAttribute('data-native-number-of-lines');
      expect(text).not.toHaveAttribute('data-native-ellipsize-mode');
      expect(text).not.toHaveAttribute('data-native-adjusts-font-size-to-fit');
      expect(JSON.parse(text.parentElement!.getAttribute('data-native-view-style')!))
        .toMatchObject({ position: 'absolute', flexDirection: 'row', justifyContent: 'center' });
      expect(container.textContent).toBe(value);
      unmount();
    }
  });

  it.each([false, true])('preserves the slot through loading, image and error (animated=%s)', async (animated) => {
    const token = `<${animated ? 'a' : ''}:dance:${ID(1)}>`;
    const url = `http://media/emoji/dance.${animated ? 'gif' : 'png'}`;
    vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({ emojis: [{
      ...emoji(1, 'dance', animated), url, available: false,
    }] });
    const { container } = render(<ReactionEmoji emoji={token} size={26} />);
    const slot = container.firstElementChild!;
    const slotStyle = slot.getAttribute('data-native-view-style');
    expect(JSON.parse(slotStyle!)).toMatchObject({ width: 26, height: 26 });
    expect(screen.getByLabelText(':dance:')).toHaveTextContent('?');
    expect(JSON.parse(screen.getByLabelText(':dance:').getAttribute('data-native-style')!).fontSize).toBe(26);
    expect(container.textContent).not.toContain(token);
    const image = await screen.findByRole('img', { name: ':dance:' });
    expect(image).toHaveAttribute('src', url);
    expect(image).toHaveStyle({ width: '26px', height: '26px' });
    expect(container.firstElementChild).toBe(slot);
    expect(slot.getAttribute('data-native-view-style')).toBe(slotStyle);
    fireEvent.error(image);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByLabelText(':dance:')).toHaveTextContent('?');
    expect(JSON.parse(screen.getByLabelText(':dance:').getAttribute('data-native-style')!).fontSize).toBe(26);
    expect(container.firstElementChild).toBe(slot);
    expect(slot.getAttribute('data-native-view-style')).toBe(slotStyle);
    expect(container.textContent).not.toContain(ID(1));
  });

  it('keeps unknown and unresolved reaction tokens out of the visible and accessible text', async () => {
    vi.spyOn(serversApi, 'resolveEmojis').mockResolvedValue({ emojis: [] });
    const { container } = render(<ReactionEmoji emoji={`<:missing:${ID(2)}>`} />);
    expect(screen.getByLabelText(':missing:')).toHaveTextContent('?');
    await waitFor(() => expect(serversApi.resolveEmojis).toHaveBeenCalled());
    expect(container.textContent).not.toContain(ID(2));
  });

  it("dibuja la imagen, también de un emoji eliminado (CA3)", async () => {
    vi.spyOn(serversApi, "resolveEmojis").mockResolvedValue({
      emojis: [{ ...emoji(1, "gg"), available: false }],
    });
    render(
      <>
        <CustomEmojiText value={`hola <:gg:${ID(1)}> <:nada:${ID(2)}>`} />
        <ReactionEmoji emoji={`<:gg:${ID(1)}>`} />
      </>,
    );
    await waitFor(() => expect(screen.getAllByRole("img", { name: ":gg:" })).toHaveLength(2));
    expect(screen.getByText(":nada:")).toBeInTheDocument();
  });
});

describe("validación del archivo elegido (CA2)", () => {
  it("formato y tamaño", () => {
    expect(pickedEmojiType({ uri: "file:///a.gif" })).toBe("image/gif");
    expect(pickedEmojiProblem({ uri: "a", mimeType: "image/png", fileSize: 10 })).toBeNull();
    expect(pickedEmojiProblem({ uri: "a", mimeType: "image/jpeg", fileSize: 10 })).toMatch(/PNG, WebP o GIF/);
    expect(pickedEmojiProblem({ uri: "a", mimeType: "image/png", fileSize: 6 * 1024 * 1024 })).toMatch(/5 MB/);
  });
});

describe("hoja de emojis del servidor (desde el + del composer)", () => {
  const other: ServerSummary = { id: "server-2", name: "Juegos", ownerId: "x", iconUrl: null };
  const lists = (canManage: boolean, own: ServerEmoji[] = [emoji(1, "gg")]) => {
    vi.spyOn(serversApi, "listEmojis").mockImplementation(async (serverId) =>
      serverId === server.id
        ? { serverId, emojis: own, capacity: 50, canManage }
        : { serverId, emojis: [{ ...emoji(5, "rocket"), serverId }], capacity: 50, canManage: false },
    );
  };
  const renderSheet = (isPremium = false) => {
    const onSelect = vi.fn();
    const onLocked = vi.fn();
    render(
      <ServerEmojiSheet
        isPremium={isPremium}
        onClose={vi.fn()}
        onLocked={onLocked}
        onSelect={onSelect}
        server={server}
        servers={[server, other]}
        visible
      />,
    );
    return { onSelect, onLocked };
  };

  it("un miembro común lo inserta; los de otros servidores piden Premium (CA4)", async () => {
    lists(false);
    const { onSelect, onLocked } = renderSheet();
    fireEvent.click(await screen.findByRole("button", { name: ":gg:" }));
    expect(onSelect).toHaveBeenCalledWith(`<:gg:${ID(1)}>`);
    expect(screen.queryByRole("button", { name: "Cargar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: ":rocket:, requiere Premium" }));
    expect(onLocked).toHaveBeenCalledOnce();
  });

  it("CA1 y CA3: con permiso carga y elimina desde la hoja", async () => {
    lists(true);
    picker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///party.png", mimeType: "image/png", fileSize: 3, fileName: "party.png" }],
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ blob: async () => new Blob([new Uint8Array(3)]) })));
    const presign = vi.spyOn(mediaApi, "presign").mockResolvedValue({
      upload_url: "u", public_url: "p", object_key: "emoji/k.png", expires_in_seconds: 300,
    });
    const upload = vi.spyOn(mediaApi, "uploadToPresignedUrl").mockResolvedValue();
    const create = vi.spyOn(serversApi, "createEmoji").mockResolvedValue(emoji(2, "party"));
    const remove = vi.spyOn(serversApi, "deleteEmoji").mockResolvedValue();
    renderSheet();

    expect(await screen.findByText("1 de 50")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cargar" }));
    fireEvent.click(screen.getByRole("button", { name: "Elegir imagen del emoji" }));
    await waitFor(() => expect(screen.getByLabelText("Nombre del emoji")).toHaveValue("party"));
    fireEvent.click(screen.getByRole("button", { name: "Cargar emoji" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(server.id, "party", "emoji/k.png"));
    expect(presign).toHaveBeenCalledWith("emoji", { contentType: "image/png", sizeBytes: 3 });
    const [, uploadedFile, uploadedType] = upload.mock.calls[0];
    expect(uploadedFile).toBeInstanceOf(Blob);
    expect((uploadedFile as Blob).size).toBe(3);
    expect((uploadedFile as Blob).type).toBe("image/png");
    expect(uploadedType).toBe("image/png");
    expect(await screen.findByText("2 de 50")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar :gg:" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar emoji" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(server.id, ID(1)));
    expect(await screen.findByText("1 de 50")).toBeInTheDocument();
  });
});
