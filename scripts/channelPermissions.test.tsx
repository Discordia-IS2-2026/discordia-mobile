import { useEffect } from "react";
import type * as Core from "@discordia/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getByRoleName } from "./fastQueries";
import {
  ApiError,
  AuthContext,
  clearServerPermissionsCache,
  configureDiscordia,
  createMemoryStorage,
  serversApi,
  storeSession,
} from "@discordia/core";
import type {
  AuthContextValue,
  Channel,
  ChannelPermissionsSnapshot,
  ServerSummary,
} from "@discordia/core";
import { NavigationProvider, useNav } from "../src/navigation";
import type { Route } from "../src/navigation";
import { ChannelPermissionsScreen } from "../src/screens/ChannelPermissionsScreen";
import { ServerScreen } from "../src/screens/ServerScreen";

const mocks = vi.hoisted(() => ({
  alert: vi.fn(),
  back: new Set<() => boolean>(),
}));
vi.mock("react-native", async () => ({
  ...(await import("./nativeTestHost")),
  Alert: { alert: mocks.alert },
  BackHandler: {
    addEventListener: (_: string, listener: () => boolean) => {
      mocks.back.add(listener);
      return { remove: () => mocks.back.delete(listener) };
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({ status: "idle", activeChannel: null, join: vi.fn() }),
}));
vi.mock("@discordia/core", async (original) => ({
  ...(await original<typeof Core>()),
  useServerOrderRealtime: () => undefined,
  useVoicePresence: () => ({ presence: {} }),
  useUnread: () => ({
    isChannelUnread: () => false,
    channelMentionCount: () => 0,
    unreadServerIds: new Set(),
    totalMentionCount: 0,
    totalDirectUnreadCount: 0,
  }),
}));

const server: ServerSummary = {
  id: "server-a",
  name: "Comunidad",
  ownerId: "owner",
  iconUrl: null,
};
const channel: Channel = {
  id: "channel-text",
  serverId: server.id,
  name: "general",
  type: "TEXT",
  topic: null,
  categoryId: null,
  position: 0,
  createdAt: "",
};
const voice: Channel = {
  ...channel,
  id: "channel-voice",
  name: "Reunión",
  type: "VOICE",
  position: 1,
};
const user = {
  id: "actor",
  name: "Ana",
  email: "ana@example.invalid",
  role: "user" as const,
  created_at: "",
};
const auth: AuthContextValue = {
  user,
  accessToken: "test",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};
let snapshot: ChannelPermissionsSnapshot;

function makeSnapshot(target = channel): ChannelPermissionsSnapshot {
  return {
    channelId: target.id,
    channelType: target.type,
    version: 5,
    availablePermissions:
      target.type === "TEXT"
        ? ["VIEW_CHANNEL", "SEND_MESSAGES", "MENTION_ROLES", "MENTION_EVERYONE"]
        : ["VIEW_CHANNEL", "CONNECT_VOICE"],
    data: ["Moderador", "Miembro"].map((name, index) => ({
      channelId: target.id,
      roleId: `role-${index}`,
      name,
      position: 1 - index,
      configured: index === 0,
      allow: index === 0 ? ["VIEW_CHANNEL"] : [],
      deny: [],
    })),
  };
}
function Harness({ initial }: { initial: Route }) {
  const { route, go } = useNav();
  useEffect(() => go(initial), [initial, go]);
  return (
    <>
      <button
        onClick={() =>
          go({
            name: "server",
            server: { ...server, id: "server-b", name: "Otro" },
          })
        }
      >
        Ir a otro servidor
      </button>
      <button
        onClick={() =>
          go({ name: "channel-permissions", channel: voice, server })
        }
      >
        Ir a otro canal
      </button>
      {route.name === "channel-permissions" ? (
        <ChannelPermissionsScreen
          key={`${route.server.id}:${route.channel.id}`}
          channel={route.channel}
          server={route.server}
        />
      ) : route.name === "server" && route.server.id === server.id ? (
        <ServerScreen server={server} />
      ) : (
        <span>{route.name === "server" ? "Servidor B" : route.name}</span>
      )}
    </>
  );
}
function start(
  initial: Route = { name: "channel-permissions", server, channel },
) {
  return render(
    <NavigationProvider>
      <AuthContext.Provider value={auth}>
        <Harness initial={initial} />
      </AuthContext.Provider>
    </NavigationProvider>,
  );
}
function chooseRole(name: string) {
  fireEvent.click(getByRoleName("button", /^Seleccionar rol:/));
  fireEvent.click(getByRoleName("radio", name));
}
function discard(accept = true) {
  const buttons = mocks.alert.mock.calls.at(-1)![2] as {
    text: string;
    onPress?: () => void;
  }[];
  act(() =>
    buttons
      .find((button) => button.text === (accept ? "Descartar" : "Cancelar"))!
      .onPress?.(),
  );
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  clearServerPermissionsCache();
  configureDiscordia({
    apiUrl: "https://example.invalid",
    messagingUrl: "https://example.invalid",
    storage: createMemoryStorage(),
  });
  storeSession({
    user,
    access_token: "test",
    refresh_token: "test",
    expires_in: 3600,
  });
  mocks.alert.mockReset();
  mocks.back.clear();
  snapshot = makeSnapshot();
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    permissions: [],
    canManage: true,
  });
  vi.spyOn(serversApi, "getChannelPermissions").mockImplementation(
    async (_serverId, id) =>
      structuredClone(id === voice.id ? makeSnapshot(voice) : snapshot),
  );
  vi.spyOn(serversApi, "batchChannelPermissions").mockImplementation(
    async (_serverId, _channelId, input) => {
      snapshot = {
        ...snapshot,
        version: snapshot.version + 1,
        data: snapshot.data.map((role) => {
          const change = input.changes.find(
            (item) => item.roleId === role.roleId,
          );
          return !change
            ? role
            : "reset" in change
              ? { ...role, configured: false, allow: [], deny: [] }
              : {
                  ...role,
                  configured: true,
                  allow: change.allow,
                  deny: change.deny,
                };
        }),
      };
      return structuredClone(snapshot);
    },
  );
  vi.spyOn(serversApi, "listChannels").mockResolvedValue([channel, voice]);
  vi.spyOn(serversApi, "listCategories").mockResolvedValue([]);
  vi.spyOn(serversApi, "list").mockResolvedValue([server]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Etapa 4 — permisos nativos por canal", () => {
  it.each(["owner", "administrator"])(
    "permite el acceso de %s con canManage verificado y abre opciones de TEXT y VOICE sin entrar al canal",
    async (actor) => {
      start({
        name: "server",
        server: actor === "owner" ? { ...server, ownerId: user.id } : server,
      });
      const text = await screen.findByText("# general");
      await act(async () => {});
      fireEvent.contextMenu(text.closest("[tabindex]")!);
      fireEvent.click(
        await screen.findByRole("button", { name: "Editar permisos" }),
      );
      expect(
        await screen.findByText("Permisos de #general"),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole("button", {
          name: /Seleccionar rol: Moderador/,
        }),
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: "Volver al servidor" }),
      );
      const voiceRow = await screen.findByText("🔊 Reunión");
      fireEvent.contextMenu(voiceRow.closest("[tabindex]")!);
      fireEvent.click(
        await screen.findByRole("button", { name: "Editar permisos" }),
      );
      expect(
        await screen.findByText("Permisos de 🔊 Reunión"),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole("radio", {
          name: "Conectarse a voz: Heredar",
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("radio", { name: "Enviar mensajes: Heredar" }),
      ).not.toBeInTheDocument();
    },
  );

  it("Gestionar mensajes es un override conocido de los canales de texto, junto a Fijar mensajes", async () => {
    snapshot.availablePermissions = ["VIEW_CHANNEL", "PIN_MESSAGES", "MANAGE_MESSAGES"];
    snapshot.data[0]!.deny = ["MANAGE_MESSAGES"];
    start();
    expect(
      await screen.findByRole("radio", { name: "Gestionar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    expect(
      screen.getByRole("radio", { name: "Fijar mensajes: Heredar" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("radio", { name: "Gestionar mensajes: Permitir" }),
    );
    expect(
      screen.getByRole("radio", { name: "Gestionar mensajes: Permitir" }),
    ).toHaveTextContent("✓ Permitir");
  });

  it.each(["MANAGE_ROLES", "VIEW_CHANNEL"])(
    "no habilita el editor con %s sin canManage",
    async (permission) => {
      vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue({
        serverId: server.id,
        permissions: [],
        actorPermissions: [permission],
        canManage: false,
      });
      start();
      expect(
        await screen.findByText(/Solo el owner o un administrador/),
      ).toBeInTheDocument();
      expect(serversApi.getChannelPermissions).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: /^Seleccionar rol:/ }),
      ).not.toBeInTheDocument();
    },
  );

  it("conserva borradores al cambiar de rol y guarda un batch completo, versionado y sin duplicados", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    chooseRole("Miembro");
    fireEvent.click(
      screen.getByRole("radio", { name: "Ver canales: Permitir" }),
    );
    chooseRole("Moderador");
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    expect(
      screen.getByRole("radio", { name: "Ver canales: Permitir" }),
    ).toHaveTextContent("✓ Permitir");
    expect(
      screen.getByRole("radio", { name: "Mencionar roles: Heredar" }),
    ).toBeInTheDocument();
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
    const response = deferred<ChannelPermissionsSnapshot>();
    vi.mocked(serversApi.batchChannelPermissions).mockReturnValueOnce(
      response.promise,
    );
    const save = screen.getByRole("button", { name: "Guardar cambios" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledTimes(1);
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledWith(
      server.id,
      channel.id,
      {
        expectedVersion: 5,
        changes: [
          {
            roleId: "role-0",
            allow: ["VIEW_CHANNEL"],
            deny: ["SEND_MESSAGES"],
          },
          { roleId: "role-1", allow: ["VIEW_CHANNEL"], deny: [] },
        ],
      },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole("button", { name: "Ir a otro servidor" }));
    expect(screen.queryByText("Servidor B")).not.toBeInTheDocument();
    await act(async () => {
      response.resolve({
        ...snapshot,
        version: 6,
        data: snapshot.data.map((role) => ({
          ...role,
          configured: true,
          allow: ["VIEW_CHANNEL"],
          deny: role.roleId === "role-0" ? ["SEND_MESSAGES"] : [],
        })),
      });
    });
    expect(
      await screen.findByText("Permisos del canal guardados"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("radio", { name: "Enviar mensajes: Heredar" }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      vi.mocked(serversApi.batchChannelPermissions).mock.calls[1]![2]
        .expectedVersion,
    ).toBe(6);
  });

  it("restablece de forma diferida, deshace el rol y cancela todos los borradores solo con confirmación", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Restablecer permisos del rol",
      }),
    );
    expect(
      screen.getByRole("radio", { name: "Ver canales: Heredar" }),
    ).toHaveTextContent("✓ Heredar");
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Deshacer cambios del rol" }),
    );
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Restablecer permisos del rol" }),
    );
    chooseRole("Miembro");
    fireEvent.click(
      screen.getByRole("radio", { name: "Ver canales: Permitir" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cambios" }));
    discard(false);
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cambios" }));
    discard();
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    chooseRole("Moderador");
    fireEvent.click(
      screen.getByRole("button", { name: "Restablecer permisos del rol" }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      vi.mocked(serversApi.batchChannelPermissions).mock.calls[0]![2].changes,
    ).toEqual([{ roleId: "role-0", reset: true }]);
  });

  it.each([
    "Volver al servidor",
    "Ir a otro servidor",
    "Ir a otro canal",
    "Atrás físico",
  ])("protege el borrador al navegar con %s", async (action) => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    const leave = () =>
      action === "Atrás físico"
        ? act(() => mocks.back.forEach((callback) => callback()))
        : fireEvent.click(screen.getByRole("button", { name: action }));
    leave();
    discard(false);
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    leave();
    discard();
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  it("conserva el borrador tras un fallo de red y permite reintentar manualmente", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    vi.mocked(serversApi.batchChannelPermissions).mockRejectedValueOnce(
      new Error("network"),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      await screen.findByText("Permisos del canal guardados"),
    ).toBeInTheDocument();
    expect(
      vi
        .mocked(serversApi.batchChannelPermissions)
        .mock.calls.map((call) => call[2].expectedVersion),
    ).toEqual([5, 5]);
  });

  it("maneja 409, conserva borradores si falla la recuperación y solo los reemplaza tras una recarga exitosa confirmada", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    vi.mocked(serversApi.batchChannelPermissions).mockRejectedValueOnce(
      new ApiError("conflict", 409, {
        code: "CHANNEL_PERMISSIONS_VERSION_CONFLICT",
      }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      await screen.findByText(/Otro administrador modificó/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    discard(false);
    expect(serversApi.getChannelPermissions).toHaveBeenCalledTimes(1);
    vi.mocked(serversApi.getChannelPermissions).mockRejectedValueOnce(
      new Error("network"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    await act(async () => discard());
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    snapshot.version = 7;
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    await act(async () => discard());
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Heredar" }),
    ).toHaveTextContent("✓ Heredar");
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("radio", { name: "Enviar mensajes: Permitir" }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      vi.mocked(serversApi.batchChannelPermissions).mock.calls[1]![2]
        .expectedVersion,
    ).toBe(7);
  });

  it.each([403, 404])(
    "bloquea el guardado ante %s sin perder el borrador",
    async (status) => {
      start();
      fireEvent.click(
        await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
      );
      vi.mocked(serversApi.batchChannelPermissions).mockRejectedValueOnce(
        new ApiError("unavailable", status, null),
      );
      await act(async () =>
        fireEvent.click(
          screen.getByRole("button", { name: "Guardar cambios" }),
        ),
      );
      expect(
        await screen.findByText(
          status === 403
            ? /Ya no tenés autorización/
            : /El canal o uno de los roles/,
        ),
      ).toBeInTheDocument();
      expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Guardar cambios" }),
      ).toHaveAttribute("aria-disabled", "true");
      expect(
        screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
      ).toHaveAttribute("aria-disabled", "true");
    },
  );

  it("actualiza roles y jerarquía sin sobrescribir borradores; detecta el rol eliminado", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    snapshot = {
      ...snapshot,
      version: 6,
      data: [
        { ...snapshot.data[1]!, position: 2 },
        { ...snapshot.data[0]!, position: 1 },
        {
          ...snapshot.data[0]!,
          roleId: "role-new",
          name: "Nuevo",
          position: 0,
        },
      ],
    };
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Actualizar configuración" }),
      ),
    );
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    fireEvent.click(screen.getByRole("button", { name: /^Seleccionar rol:/ }));
    const selector = screen.getByRole("dialog");
    expect(
      within(selector)
        .getAllByRole("radio")
        .map((button) => button.getAttribute("aria-label"))
        .slice(0, 3),
    ).toEqual(["Miembro", "Moderador", "Nuevo"]);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar selector" }));
    snapshot = {
      ...snapshot,
      version: 7,
      data: snapshot.data.filter((role) => role.roleId !== "role-0"),
    };
    // A conflicted draft is intentionally not silently refreshed/rebased.
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    await act(async () => discard());
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Seleccionar rol: Miembro" }),
    ).toBeInTheDocument();
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  it("muestra el estado sin roles y preserva permisos desconocidos sin permitir borrarlos", async () => {
    snapshot.data = [];
    start();
    expect(
      await screen.findByText("No hay roles disponibles en este servidor."),
    ).toBeInTheDocument();
    cleanup();
    clearServerPermissionsCache();
    snapshot = makeSnapshot();
    snapshot.data[0]!.allow.push("FUTURE_PERMISSION");
    start();
    expect(
      await screen.findByText(/Hay permisos que esta versión no reconoce/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restablecer permisos del rol" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  // 153 interacciones de UI (elegir rol y permitir, x51), cada una re-renderiza la
  // pantalla: es trabajo real, no espera. Medido: ~1,1 s solo y 3,4-4,0 s con la suite
  // completa en paralelo (5 corridas), demasiado cerca de los 5 s por defecto. 10 s deja
  // 2,5x de margen sobre lo peor medido y un cuelgue igual falla.
  it("bloquea un batch de 51 roles y conserva todos los borradores sin dividirlo", async () => {
    snapshot.data = Array.from({ length: 51 }, (_, index) => ({
      ...snapshot.data[1]!,
      roleId: `role-${index}`,
      name: `Rol ${index}`,
      position: 50 - index,
    }));
    start();
    await screen.findByRole("button", { name: "Seleccionar rol: Rol 0" });
    for (let index = 0; index < 51; index++) {
      if (index > 0) chooseRole(`Rol ${index}`);
      fireEvent.click(getByRoleName("radio", "Ver canales: Permitir"));
    }
    expect(
      screen.getByText(/Podés guardar hasta 50 roles/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    chooseRole("Rol 0");
    expect(
      screen.getByRole("radio", { name: "Ver canales: Permitir" }),
    ).toHaveTextContent("✓ Permitir");
    fireEvent.click(
      screen.getByRole("button", { name: "Deshacer cambios del rol" }),
    );
    expect(
      screen.queryByText(/Podés guardar hasta 50 roles/),
    ).not.toBeInTheDocument();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(serversApi.batchChannelPermissions).mock.calls[0]![2].changes,
    ).toHaveLength(50);
  }, 10_000);

  it("aplica el límite UTF-8 de Core a un payload sobredimensionado sin recortarlo", async () => {
    // Synthetic oversized identifier to exercise the byte limit independently
    // of role count; normal UUIDs and today's catalog produce smaller bodies.
    snapshot.data = [{ ...snapshot.data[1]!, roleId: "r".repeat(17 * 1024) }];
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Ver canales: Permitir" }),
    );
    expect(
      screen.getByText(/Los cambios superan los 16 KiB/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  it("rechaza el borrador de un rol eliminado al refrescar sin descartarlo silenciosamente", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    snapshot = { ...snapshot, version: 6, data: snapshot.data.slice(1) };
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Actualizar configuración" }),
      ),
    );
    expect(
      screen.getByText(/Un rol que estabas editando ya no está disponible/),
    ).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  it("ignora respuestas antiguas tras cambiar de canal y limpia listeners al salir", async () => {
    const old = deferred<ChannelPermissionsSnapshot>();
    vi.mocked(serversApi.getChannelPermissions).mockReturnValueOnce(
      old.promise,
    );
    const view = start();
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Ir a otro canal" }));
    expect(
      await screen.findByRole("radio", { name: "Conectarse a voz: Heredar" }),
    ).toBeInTheDocument();
    await act(async () => old.resolve(makeSnapshot()));
    expect(
      screen.getByRole("radio", { name: "Conectarse a voz: Heredar" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radio", { name: "Enviar mensajes: Heredar" }),
    ).not.toBeInTheDocument();
    view.unmount();
    expect(mocks.back.size).toBe(0);
  });

  it("oculta el toast de éxito después de cuatro segundos", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    vi.useFakeTimers();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      screen.getByText("Permisos del canal guardados"),
    ).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(4000));
    expect(
      screen.queryByText("Permisos del canal guardados"),
    ).not.toBeInTheDocument();
  });

  it("revalida autoridad al volver a primer plano y conserva el borrador al perderla", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    vi.mocked(serversApi.getDefaultPermissions).mockResolvedValue({
      serverId: server.id,
      permissions: [],
      canManage: false,
    });
    const { setAppState } = await import("./nativeTestHost");
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    expect(
      await screen.findByText(/Solo el owner o un administrador/),
    ).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(serversApi.batchChannelPermissions).not.toHaveBeenCalled();
  });

  it("permite revalidar autoridad tras 409 y fallas de red repetidas sin perder el borrador ni duplicar requests", async () => {
    start();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Enviar mensajes: Denegar" }),
    );
    vi.mocked(serversApi.batchChannelPermissions).mockRejectedValueOnce(
      new ApiError("conflict", 409, {
        code: "CHANNEL_PERMISSIONS_VERSION_CONFLICT",
      }),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })),
    );
    expect(
      await screen.findByText(/Otro administrador modificó/),
    ).toBeInTheDocument();

    const { setAppState } = await import("./nativeTestHost");
    vi.mocked(serversApi.getDefaultPermissions).mockRejectedValueOnce(
      new Error("network"),
    );
    await act(async () => {
      setAppState("background");
      setAppState("active");
    });
    expect(
      await screen.findByText("No se pudieron cargar los permisos."),
    ).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Actualizar configuración" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    ).toHaveAttribute("aria-disabled", "true");

    // A second failed request must leave the same safe, retryable state.
    vi.mocked(serversApi.getDefaultPermissions).mockRejectedValueOnce(
      new Error("network again"),
    );
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Actualizar configuración" }),
      ),
    );
    expect(
      screen.getByText("No se pudieron cargar los permisos."),
    ).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Actualizar configuración" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Once the connection returns, double taps and foreground events must not
    // start parallel authority requests during the manual recovery.
    const authority =
      deferred<Awaited<ReturnType<typeof serversApi.getDefaultPermissions>>>();
    vi.mocked(serversApi.getDefaultPermissions).mockReturnValueOnce(
      authority.promise,
    );
    const callsBefore = vi.mocked(serversApi.getDefaultPermissions).mock.calls
      .length;
    const refresh = screen.getByRole("button", {
      name: "Actualizar configuración",
    });
    act(() => {
      fireEvent.click(refresh);
      fireEvent.click(refresh);
      setAppState("active");
    });
    expect(serversApi.getDefaultPermissions).toHaveBeenCalledTimes(
      callsBefore + 1,
    );
    expect(
      screen.getByRole("button", { name: "Actualizar configuración" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    ).toHaveAttribute("aria-disabled", "true");

    await act(async () =>
      authority.resolve({
        serverId: server.id,
        permissions: [],
        canManage: true,
      }),
    );
    expect(
      screen.queryByText("No se pudieron cargar los permisos."),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Otro administrador modificó/)).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toHaveTextContent("✓ Denegar");
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Denegar" }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Heredar" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Permitir" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(serversApi.getChannelPermissions).toHaveBeenCalledTimes(1);
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledTimes(1);

    // Restoring authority alone never resolves the version conflict. Only the
    // explicit, confirmed refresh may adopt the new snapshot and clear drafts.
    snapshot.version = 7;
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    discard(false);
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    expect(serversApi.getChannelPermissions).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Descartar cambios y actualizar" }),
    );
    await act(async () => discard());
    expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Enviar mensajes: Heredar" }),
    ).toHaveTextContent("✓ Heredar");
    expect(serversApi.batchChannelPermissions).toHaveBeenCalledTimes(1);
  });
});
