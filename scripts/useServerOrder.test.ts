import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, Channel, ServerSummary } from "@discordia/core";
import { useServerOrder } from "../src/useServerOrder";
import { byPosition, moveItem, reorderRows } from "../src/reordering";

const mocks = vi.hoisted(() => ({
  user: { id: "owner" },
  list: vi.fn(),
  listChannels: vi.fn(),
  listCategories: vi.fn(),
  updateChannel: vi.fn(),
  reorderCategory: vi.fn(),
  alert: vi.fn(),
}));
vi.mock("react-native", () => ({
  Alert: { alert: mocks.alert },
  AppState: { addEventListener: () => ({ remove: vi.fn() }) },
}));
vi.mock("@discordia/core", () => ({
  useAuth: () => ({ user: mocks.user }),
  serversApi: mocks,
  getUserErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

const server: ServerSummary = {
  id: "server",
  name: "Server",
  ownerId: "owner",
  iconUrl: null,
};
const categories: Category[] = [
  { id: "A", serverId: "server", name: "A", position: 0, createdAt: "" },
  { id: "B", serverId: "server", name: "B", position: 1, createdAt: "" },
];
const channels: Channel[] = ["one", "two", "three"].map((id, index) => ({
  id,
  serverId: "server",
  name: id,
  categoryId: index < 2 ? "A" : "B",
  position: index < 2 ? index : 0,
  type: "TEXT",
  topic: null,
  createdAt: "",
}));

describe("Mobile inline order editor", () => {
  let stored: Channel[];
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user.id = "owner";
    stored = structuredClone(channels);
    mocks.list.mockResolvedValue([server]);
    mocks.listChannels.mockImplementation(async () => structuredClone(stored));
    mocks.listCategories.mockResolvedValue(categories);
    mocks.updateChannel.mockImplementation(
      async (
        _serverId: string,
        id: string,
        input: { categoryId: string | null; position: number },
      ) => {
        const source = stored.find((channel) => channel.id === id)!;
        const oldGroup = byPosition(
          stored.filter(
            (channel) =>
              channel.categoryId === source.categoryId && channel.id !== id,
          ),
        );
        const newGroup =
          source.categoryId === input.categoryId
            ? oldGroup
            : byPosition(
                stored.filter(
                  (channel) => channel.categoryId === input.categoryId,
                ),
              );
        newGroup.splice(input.position, 0, {
          ...source,
          categoryId: input.categoryId,
        });
        stored = stored.filter(
          (channel) =>
            channel.categoryId !== source.categoryId &&
            channel.categoryId !== input.categoryId,
        );
        if (source.categoryId !== input.categoryId)
          stored.push(
            ...oldGroup.map((channel, position) => ({ ...channel, position })),
          );
        stored.push(
          ...newGroup.map((channel, position) => ({ ...channel, position })),
        );
      },
    );
  });

  function mount() {
    const onSaved = vi.fn();
    const onReload = vi.fn(async () => {});
    return {
      ...renderHook(() =>
        useServerOrder({ server, categories, channels, onSaved, onReload }),
      ),
      onSaved,
      onReload,
    };
  }

  function moveToB(editor: ReturnType<typeof mount>) {
    act(() => editor.result.current.start());
    const rows = editor.result.current.items;
    const from = rows.findIndex(
      (row) => row.kind === "channel" && row.channel.id === "one",
    );
    const to = rows.findIndex(
      (row) => row.kind === "category" && row.category?.id === "B",
    );
    act(() => editor.result.current.change(reorderRows(rows, from, to)));
  }

  it("edits the visible list locally and cancels without making requests", () => {
    const editor = mount();
    moveToB(editor);
    expect(editor.result.current.editing).toBe(true);
    expect(editor.result.current.changed).toBe(true);
    const row = editor.result.current.items.find(
      (row) => row.kind === "channel" && row.channel.id === "one",
    );
    expect(row?.kind === "channel" && row.channel.categoryId).toBe("B");
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    act(() => editor.result.current.cancel());
    expect(editor.result.current.editing).toBe(false);
    const original = editor.result.current.items.find(
      (row) => row.kind === "channel" && row.channel.id === "one",
    );
    expect(original?.kind === "channel" && original.channel.categoryId).toBe(
      "A",
    );
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("persists membership and order only on confirmation, then ends editing", async () => {
    const editor = mount();
    moveToB(editor);
    await act(async () => {
      await editor.result.current.save();
    });
    expect(mocks.updateChannel).toHaveBeenCalledWith("server", "one", {
      categoryId: "B",
      position: 0,
    });
    expect(
      byPosition(stored.filter((channel) => channel.categoryId === "A")).map(
        (channel) => channel.id,
      ),
    ).toEqual(["two"]);
    expect(
      byPosition(stored.filter((channel) => channel.categoryId === "B")).map(
        (channel) => channel.id,
      ),
    ).toEqual(["one", "three"]);
    expect(editor.onSaved).toHaveBeenCalledWith({
      channels: stored,
      categories,
    });
    expect(editor.result.current.editing).toBe(false);
  });

  it("does not allow a member to activate or save the editor", async () => {
    mocks.user.id = "member";
    const editor = mount();
    act(() => editor.result.current.start());
    expect(editor.result.current.editing).toBe(false);
    await act(async () => {
      await editor.result.current.save();
    });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.updateChannel).not.toHaveBeenCalled();
  });

  it("rechecks current ownership and refuses to save after a transfer", async () => {
    const editor = mount();
    moveToB(editor);
    mocks.list.mockResolvedValue([{ ...server, ownerId: "new-owner" }]);
    await act(async () => {
      await editor.result.current.save();
    });
    expect(editor.result.current.error).toMatch(/permisos/);
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(editor.onSaved).not.toHaveBeenCalled();
    expect(editor.result.current.changed).toBe(true);
    expect(editor.result.current.editing).toBe(true);
  });

  it("does not grant channel/category reordering to a non-owner administrator", async () => {
    mocks.user.id = "admin";
    const editor = mount();
    moveToB(editor);
    expect(editor.result.current.canManage).toBe(false);
    expect(editor.result.current.editing).toBe(false);
    await act(async () => {
      await editor.result.current.save();
    });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(mocks.reorderCategory).not.toHaveBeenCalled();
    expect(editor.onSaved).not.toHaveBeenCalled();
  });

  it("does not save when the server is no longer in the actor's server list", async () => {
    const editor = mount();
    moveToB(editor);
    mocks.list.mockResolvedValue([]);
    await act(async () => {
      await editor.result.current.save();
    });
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(mocks.reorderCategory).not.toHaveBeenCalled();
    expect(editor.result.current.error).toMatch(/permisos/);
  });

  it("keeps the draft on failed ownership verification and permits a manual retry", async () => {
    const editor = mount();
    moveToB(editor);
    mocks.list.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await editor.result.current.save();
    });
    expect(editor.result.current.editing).toBe(true);
    expect(editor.result.current.changed).toBe(true);
    expect(editor.result.current.saving).toBe(false);
    expect(editor.result.current.error).toMatch(/guardar/);
    expect(mocks.updateChannel).not.toHaveBeenCalled();
    expect(mocks.reorderCategory).not.toHaveBeenCalled();
    await act(async () => {
      await editor.result.current.save();
    });
    expect(editor.onSaved).toHaveBeenCalledOnce();
    expect(editor.result.current.editing).toBe(false);
  });

  it("disables duplicate saves and exits the editor after a failed partial save", async () => {
    const editor = mount();
    moveToB(editor);
    mocks.updateChannel.mockRejectedValueOnce(
      new Error("Network request failed"),
    );
    await act(async () => {
      await Promise.all([
        editor.result.current.save(),
        editor.result.current.save(),
      ]);
    });
    expect(mocks.updateChannel).toHaveBeenCalledTimes(1);
    expect(editor.onReload).toHaveBeenCalledOnce();
    expect(editor.result.current.editing).toBe(false);
    expect(editor.result.current.saving).toBe(false);
    expect(mocks.alert).toHaveBeenCalled();
    expect(editor.onSaved).not.toHaveBeenCalled();
  });

  it("rejects a concurrent category change before writing the requested order", async () => {
    const editor = mount();
    act(() => editor.result.current.start());
    const rows = editor.result.current.items;
    const from = rows.findIndex(
      (row) => row.kind === "category" && row.category?.id === "A",
    );
    const to = rows.findIndex(
      (row) => row.kind === "category" && row.category?.id === "B",
    );
    act(() => editor.result.current.change(reorderRows(rows, from, to)));
    mocks.listCategories.mockResolvedValue(
      moveItem(categories, 0, 1).map((category, position) => ({
        ...category,
        position,
      })),
    );
    await act(async () => {
      await editor.result.current.save();
    });
    expect(editor.result.current.error).toMatch(/categorias cambiaron/);
    expect(mocks.reorderCategory).not.toHaveBeenCalled();
  });
});
