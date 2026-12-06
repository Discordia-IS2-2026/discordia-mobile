import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  boostsApi,
  ApiError,
  AuthContext,
  NotificationSettingsProvider,
  OwnershipTransfersContext,
  UnreadProvider,
  configureDiscordia,
  createMemoryStorage,
  storeSession,
} from "@discordia/core";
import type {
  AuthContextValue,
  Channel,
  NotificationSettingsProviderProps,
  NotificationsSocket,
  OwnershipTransfersContextValue,
  Server,
  ServerSummary,
  UnreadProviderProps,
  UserOwnershipTransfer,
} from "@discordia/core";

import { NavigationProvider } from "../src/navigation";
import { HomeScreen } from "../src/screens/HomeScreen";
import { ServerScreen } from "../src/screens/ServerScreen";
import { ServersProvider } from "../src/servers";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../src/voice/useVoice", () => ({
  useVoice: () => ({
    status: "idle",
    activeChannel: null,
    isMuted: false,
    liveMuted: {},
    speaking: {},
    error: null,
    micError: null,
    join: vi.fn(),
    leave: vi.fn(),
    toggleMute: vi.fn(),
    dismissError: vi.fn(),
  }),
}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listChannels: vi.fn(),
  listCategories: vi.fn(),
  getDefaultPermissions: vi.fn(),
  getAuditLogParticipants: vi.fn(),
  update: vi.fn(),
  uploadImage: vi.fn(),
  requestPermission: vi.fn(),
  launchImageLibrary: vi.fn(),
  manipulate: vi.fn(),
  crop: vi.fn(),
  resize: vi.fn(),
  save: vi.fn(),
  /** Bytes de la imagen ya recortada y achicada que lee fetch(file://...). */
  croppedSize: 200_000,
}));

vi.mock("@discordia/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@discordia/core")>();
  return {
    ...actual,
    serversApi: {
      ...actual.serversApi,
      list: mocks.list,
      listChannels: mocks.listChannels,
      listCategories: mocks.listCategories,
      getDefaultPermissions: mocks.getDefaultPermissions,
      getAuditLogParticipants: mocks.getAuditLogParticipants,
      update: mocks.update,
    },
    mediaApi: { ...actual.mediaApi, uploadImage: mocks.uploadImage },
    useServerOrderRealtime: () => undefined,
    useVoicePresence: () => ({ presence: {} }),
    useServerPermissions: () => ({ permissions: null, isLoading: false, error: null }),
  };
});

vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: mocks.requestPermission,
  launchImageLibraryAsync: mocks.launchImageLibrary,
}));

vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
  ImageManipulator: { manipulate: mocks.manipulate },
}));

/** Socket.IO falso del UnreadProvider: deja emitir server.updated como notifications. */
class FakeSocket {
  handlers = new Map<string, Set<(payload: unknown) => void>>();
  active = true;
  on(event: string, handler: (payload: unknown) => void) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
    return this;
  }
  off(event: string, handler: (payload: unknown) => void) {
    this.handlers.get(event)?.delete(handler);
    return this;
  }
  connect() {
    return this;
  }
  disconnect() {
    this.active = false;
    return this;
  }
  emit(event: string, payload: unknown) {
    act(() => this.handlers.get(event)?.forEach((handler) => handler(payload)));
  }
}

const auth: AuthContextValue = {
  user: {
    id: "me",
    name: "Ana",
    email: "ana@test.local",
    role: "user",
    created_at: "2026-01-01T00:00:00.000Z",
  },
  accessToken: "token",
  isAuthenticated: true,
  login: vi.fn(),
  logout: vi.fn(),
  updateUser: vi.fn(),
};

const MEDIA = "http://localhost:9000/discordia-media";
const alpha: ServerSummary = {
  id: "s1",
  name: "Alpha",
  iconUrl: null,
  bannerUrl: null,
  ownerId: "me",
};
const general: Channel = {
  id: "c1",
  serverId: "s1",
  name: "general",
  type: "TEXT",
  topic: null,
  categoryId: null,
  position: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const saved = (overrides: Partial<Server> = {}): Server => ({
  ...alpha,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-10-30T15:00:00.000Z",
  ...overrides,
});

let sockets: FakeSocket[];

function renderApp(children: ReactNode) {
  const notificationApi = {
    list: vi.fn(async () => ({ servers: [], channels: [] })),
    putServer: vi.fn(async () => ({})),
    deleteServer: vi.fn(async () => undefined),
    putChannel: vi.fn(async () => ({})),
    deleteChannel: vi.fn(async () => undefined),
  };
  const readStates: NonNullable<UnreadProviderProps["api"]> = {
    list: vi.fn(async () => ({ servers: [] })),
    ack: vi.fn(async () => undefined),
    ackAll: vi.fn(async () => undefined),
    ackDirect: vi.fn(async () => undefined),
  } as unknown as NonNullable<UnreadProviderProps["api"]>;
  render(
    <AuthContext.Provider value={auth}>
      <UnreadProvider
        api={readStates}
        createSocket={() => {
          const socket = new FakeSocket();
          sockets.push(socket);
          return socket as unknown as NotificationsSocket;
        }}
      >
        <NotificationSettingsProvider
          api={notificationApi as unknown as NonNullable<NotificationSettingsProviderProps["api"]>}
        >
          <NavigationProvider>
            <ServersProvider>{children}</ServersProvider>
          </NavigationProvider>
        </NotificationSettingsProvider>
      </UnreadProvider>
    </AuthContext.Provider>,
  );
}

/** Abre "Ajustes del servidor" desde la cabecera de ServerScreen. */
async function openSettings() {
  await screen.findByText("# general");
  fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
  return screen.findByRole("dialog");
}

const nameInput = () => screen.findByRole("textbox", { name: "Nombre del servidor" });
const button = (name: string) => screen.getByRole("button", { name });
const pickedAsset = (overrides: Record<string, unknown> = {}) => ({
  uri: "file:///picked.jpg",
  mimeType: "image/jpeg",
  width: 2048,
  height: 2048,
  fileSize: 12 * 1024 * 1024,
  ...overrides,
});
const pickReturns = (asset: Record<string, unknown> | null) =>
  mocks.launchImageLibrary.mockResolvedValueOnce(
    asset ? { canceled: false, assets: [asset] } : { canceled: true, assets: null },
  );

beforeEach(() => {
  sockets = [];
  configureDiscordia({
    apiUrl: "https://example.test",
    messagingUrl: "https://example.test",
    storage: createMemoryStorage(),
  });
  mocks.list.mockResolvedValue([alpha]);
  mocks.listChannels.mockResolvedValue([general]);
  mocks.listCategories.mockResolvedValue([]);
  mocks.getDefaultPermissions.mockResolvedValue({
    serverId: "s1",
    permissions: [],
    canManage: true,
  });
  mocks.update.mockReset();
  mocks.getAuditLogParticipants.mockReset().mockResolvedValue({ actorIds: [], userIds: [] });
  mocks.uploadImage.mockReset();
  mocks.requestPermission.mockReset().mockResolvedValue({ granted: true });
  mocks.launchImageLibrary.mockReset();
  mocks.croppedSize = 200_000;
  let saves = 0;
  mocks.save
    .mockReset()
    .mockImplementation(async () => ({ uri: `file:///cropped-${++saves}.webp`, width: 1, height: 1 }));
  const context = {
    crop: mocks.crop.mockReset().mockImplementation(() => context),
    resize: mocks.resize.mockReset().mockImplementation(() => context),
    renderAsync: async () => ({ saveAsync: mocks.save }),
  };
  mocks.manipulate.mockReset().mockReturnValue(context);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith("file://")
        ? { blob: async () => new Blob([new Uint8Array(mocks.croppedSize)]) }
        : new Response(JSON.stringify({ data: [], nextCursor: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
    ),
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ServerScreen: información del servidor (SCRUM-53)", () => {
  it("abre auditoría desde los ajustes y vuelve al mismo panel", async () => {
    storeSession({ user: auth.user!, access_token: "token", refresh_token: "refresh", expires_in: 3600 });
    renderApp(<ServerScreen server={alpha} />);
    const settings = await openSettings();
    expect(await within(settings).findByLabelText("Apartado de registro de auditoría")).toBeVisible();
    fireEvent.click(await within(settings).findByRole("button", {
      name: "Ver registro de auditoría del servidor",
    }));
    const auditDialog = within(screen.getAllByRole("dialog").at(-1)!);
    expect(await auditDialog.findByText("Registro de auditoría")).toBeVisible();
    expect(await auditDialog.findByText("No hay acciones de moderación registradas.")).toBeVisible();
    fireEvent.click(auditDialog.getByRole("button", { name: "Volver a administrar servidor" }));
    expect(await screen.findByText("Ajustes del servidor")).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver registro de auditoría del servidor" })).toBeVisible();
  });

  it("oculta auditoría si falla la consulta de permisos", async () => {
    mocks.getDefaultPermissions.mockRejectedValue(new ApiError("unavailable", 503, null));
    renderApp(<ServerScreen server={alpha} />);
    const settings = await openSettings();
    await within(settings).findByRole("alert");
    expect(within(settings).queryByRole("button", {
      name: "Ver registro de auditoría del servidor",
    })).toBeNull();
    expect(mocks.getAuditLogParticipants).not.toHaveBeenCalled();
  });

  it("los permisos para todos los miembros no ofrecen los que solo se conceden con un rol", async () => {
    renderApp(<ServerScreen server={alpha} />);
    const dialog = await openSettings();
    await within(dialog).findByRole("switch", {
      name: "Permitir que los miembros mencionen roles",
    });
    for (const title of ["Gestionar mensajes", "Gestionar emojis"])
      expect(within(dialog).queryByText(title)).toBeNull();
  });

  it("solo aparece con canManage", async () => {
    mocks.getDefaultPermissions.mockResolvedValue({
      serverId: "s1",
      permissions: [],
      canManage: false,
    });
    renderApp(<ServerScreen server={alpha} />);
    const dialog = await openSettings();
    await within(dialog).findByText("Invitar al servidor");
    await waitFor(() => expect(mocks.getDefaultPermissions).toHaveBeenCalled());
    expect(within(dialog).queryByText("Información del servidor")).toBeNull();
    expect(within(dialog).queryByRole("textbox", { name: "Nombre del servidor" })).toBeNull();
    expect(within(dialog).queryByRole("button", {
      name: "Ver registro de auditoría del servidor",
    })).toBeNull();
  });

  it("guarda solo el nombre y lo muestra en la cabecera y el rail sin esperar el socket", async () => {
    mocks.update.mockResolvedValueOnce(saved({ name: "Nuevo nombre" }));
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    const input = await nameInput();
    expect(screen.getByText("5/100 caracteres")).toBeInTheDocument();
    expect(button("Guardar cambios")).toHaveAttribute("aria-disabled", "true");

    fireEvent.change(input, { target: { value: "  Nuevo nombre " } });
    fireEvent.click(button("Guardar cambios"));

    await screen.findByText("Cambios guardados.");
    expect(mocks.update).toHaveBeenCalledWith("s1", { name: "Nuevo nombre" });
    expect(mocks.uploadImage).not.toHaveBeenCalled();
    fireEvent.click(button("Cerrar"));
    expect(screen.getByRole("tab", { name: /^Nuevo nombre/ })).toBeInTheDocument();
    expect(screen.getAllByText("Nuevo nombre").length).toBeGreaterThan(0);
  });

  it("valida el nombre como el backend: de 1 a 100 caracteres", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    const input = await nameInput();

    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getByRole("alert")).toHaveTextContent("El nombre no puede estar vacío.");
    expect(button("Guardar cambios")).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(input, { target: { value: "x".repeat(101) } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "El nombre puede tener hasta 100 caracteres.",
    );
    fireEvent.change(input, { target: { value: "x".repeat(100) } });
    expect(screen.getByText("100/100 caracteres")).toBeInTheDocument();
    expect(button("Guardar cambios")).not.toHaveAttribute("aria-disabled");
  });

  it("el ícono se elige con el editor nativo 1:1, se achica a 512×512 en WebP y se sube recortado", async () => {
    mocks.uploadImage.mockResolvedValueOnce(`${MEDIA}/server_icon/new.webp`);
    mocks.update.mockResolvedValueOnce(saved({ iconUrl: `${MEDIA}/server_icon/new.webp` }));
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(pickedAsset());

    fireEvent.click(button("Cambiar ícono"));

    const preview = await screen.findByRole("img", { name: "Ícono de Alpha" });
    expect(preview).toHaveAttribute("src", "file:///cropped-1.webp");
    expect(mocks.launchImageLibrary).toHaveBeenCalledWith({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    expect(mocks.manipulate).toHaveBeenCalledWith("file:///picked.jpg");
    expect(mocks.crop).not.toHaveBeenCalled();
    expect(mocks.resize).toHaveBeenCalledWith({ width: 512, height: 512 });
    expect(mocks.save).toHaveBeenCalledWith({ compress: 0.92, format: "webp" });

    fireEvent.click(button("Guardar cambios"));
    await screen.findByText("Cambios guardados.");
    const [purpose, file, blob] = mocks.uploadImage.mock.calls[0]!;
    expect(purpose).toBe("server_icon");
    expect(file).toEqual({ contentType: "image/webp", sizeBytes: 200_000 });
    expect((blob as Blob).type).toBe("image/webp");
    expect(mocks.update).toHaveBeenCalledWith("s1", {
      iconUrl: `${MEDIA}/server_icon/new.webp`,
    });
  });

  it("el banner se elige 16:9, se encuadra si el editor no respetó la proporción y no pasa de 1600×900", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    // 4:3, como devuelve el editor de iOS (solo recorta cuadrado o libre).
    pickReturns(pickedAsset({ width: 4000, height: 3000 }));

    fireEvent.click(button("Cambiar banner"));

    expect(await screen.findByRole("img", { name: "Banner de Alpha" })).toHaveAttribute(
      "src",
      "file:///cropped-1.webp",
    );
    expect(mocks.launchImageLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ allowsEditing: true, aspect: [16, 9] }),
    );
    expect(mocks.crop).toHaveBeenCalledWith({
      originX: 0,
      originY: 375,
      width: 4000,
      height: 2250,
    });
    expect(mocks.resize).toHaveBeenCalledWith({ width: 1600, height: 900 });
  });

  it("una imagen chica no se agranda", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(pickedAsset({ width: 320, height: 320, mimeType: "image/png" }));
    fireEvent.click(button("Cambiar ícono"));
    await screen.findByRole("img", { name: "Ícono de Alpha" });
    expect(mocks.resize).not.toHaveBeenCalled();
  });

  it("un formato inválido se rechaza al volver del picker, antes de procesarlo", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(pickedAsset({ mimeType: "image/gif", uri: "file:///anim.gif" }));

    fireEvent.click(button("Cambiar ícono"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El ícono tiene que ser una imagen JPEG, PNG o WebP de hasta 5 MB.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent(/server_icon/);
    expect(mocks.manipulate).not.toHaveBeenCalled();
    expect(button("Guardar cambios")).toHaveAttribute("aria-disabled", "true");
  });

  it("los 5 MB se miden sobre la imagen ya recortada: una foto de 12 MB pasa, un recorte de más de 5 MB no", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();

    pickReturns(pickedAsset());
    fireEvent.click(button("Cambiar banner"));
    await screen.findByRole("img", { name: "Banner de Alpha" });
    expect(screen.queryByRole("alert")).toBeNull();

    mocks.croppedSize = 5 * 1024 * 1024 + 1;
    pickReturns(pickedAsset({ uri: "file:///huge.png", mimeType: "image/png" }));
    fireEvent.click(button("Cambiar ícono"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El ícono tiene que ser una imagen JPEG, PNG o WebP de hasta 5 MB.",
    );
    expect(screen.queryByRole("img", { name: "Ícono de Alpha" })).toBeNull();
  });

  it("cancelar el picker no cambia nada; sin permiso a las fotos, lo explica", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(null);
    fireEvent.click(button("Cambiar banner"));
    await waitFor(() => expect(mocks.launchImageLibrary).toHaveBeenCalled());
    expect(screen.getByText("Sin banner")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    mocks.requestPermission.mockResolvedValueOnce({ granted: false });
    fireEvent.click(button("Cambiar banner"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Necesitamos acceso a tus fotos para elegir una imagen.",
    );
    expect(mocks.launchImageLibrary).toHaveBeenCalledTimes(1);
  });

  it("quitar el ícono y el banner manda null", async () => {
    mocks.list.mockResolvedValue([
      { ...alpha, iconUrl: `${MEDIA}/server_icon/old.png`, bannerUrl: `${MEDIA}/server_banner/old.png` },
    ]);
    mocks.update.mockResolvedValueOnce(saved());
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar ícono" }));
    fireEvent.click(button("Quitar banner"));
    fireEvent.click(button("Guardar cambios"));

    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("s1", { iconUrl: null, bannerUrl: null }),
    );
  });

  it("Descartar cambios vuelve a lo guardado", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Otro" } });
    pickReturns(pickedAsset());
    fireEvent.click(button("Cambiar banner"));
    await screen.findByRole("img", { name: "Banner de Otro" });

    fireEvent.click(button("Descartar cambios"));

    expect(input).toHaveValue("Alpha");
    expect(screen.getByText("Sin banner")).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    [
      "un 403 dice que no hay permisos",
      new ApiError("Forbidden", 403, {
        detail: "only the server owner or an administrator can edit the server",
      }),
      "No tenés permisos para editar este servidor.",
    ],
    [
      "un 400 conocido se traduce",
      new ApiError("Bad Request", 400, {
        detail: "name must contain between 1 and 100 characters",
      }),
      "El nombre tiene que tener entre 1 y 100 caracteres.",
    ],
    [
      "un 400 de imagen fuera de media se traduce",
      new ApiError("Bad Request", 400, {
        detail: `bannerUrl must be a URL from the Discordia media service (${MEDIA}/...)`,
      }),
      "El banner tiene que subirse desde Discordia. Elegí la imagen de nuevo.",
    ],
    [
      "cualquier otro 400 da el texto genérico",
      new ApiError("Bad Request", 400, { detail: "invalid JSON body" }),
      "No pudimos guardar los cambios. Revisá los datos e intentá de nuevo.",
    ],
  ])("%s, sin cerrar la sesión ni perder el borrador", async (_case, error, message) => {
    mocks.update.mockRejectedValueOnce(error);
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    const input = await nameInput();
    fireEvent.change(input, { target: { value: "Borrador" } });
    fireEvent.click(button("Guardar cambios"));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(input).toHaveValue("Borrador");
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it("un 422 de media explica las reglas de esa imagen y no llama al PATCH", async () => {
    mocks.uploadImage.mockRejectedValueOnce(
      new ApiError("Unprocessable", 422, {
        detail: "El archivo supera el máximo de 5 MB permitido para 'server_banner'",
      }),
    );
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(pickedAsset());
    fireEvent.click(button("Cambiar banner"));
    await screen.findByRole("img", { name: "Banner de Alpha" });
    fireEvent.click(button("Guardar cambios"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El banner tiene que ser una imagen JPEG, PNG o WebP de hasta 5 MB.",
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("red o 5xx ofrecen Reintentar y reintentar no vuelve a subir la imagen", async () => {
    mocks.uploadImage.mockResolvedValueOnce(`${MEDIA}/server_icon/new.webp`);
    mocks.update
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockRejectedValueOnce(new ApiError("Bad Gateway", 502, null))
      .mockResolvedValueOnce(saved({ iconUrl: `${MEDIA}/server_icon/new.webp` }));
    renderApp(<ServerScreen server={alpha} />);
    await openSettings();
    await nameInput();
    pickReturns(pickedAsset());
    fireEvent.click(button("Cambiar ícono"));
    await screen.findByRole("img", { name: "Ícono de Alpha" });
    fireEvent.click(button("Guardar cambios"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos guardar los cambios. Revisá tu conexión e intentá de nuevo.",
    );
    fireEvent.click(button("Reintentar"));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));

    await screen.findByText("Cambios guardados.");
    expect(mocks.uploadImage).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls.map(([, input]) => input)).toEqual([
      { iconUrl: `${MEDIA}/server_icon/new.webp` },
      { iconUrl: `${MEDIA}/server_icon/new.webp` },
      { iconUrl: `${MEDIA}/server_icon/new.webp` },
    ]);
  });
});

describe("ServerScreen: nivel de boost (US ver nivel)", () => {
  it("muestra nivel, boosts acumulados y lo que falta, y abre el detalle", async () => {
    vi.spyOn(boostsApi, "get").mockResolvedValue({
      serverId: "s1",
      boostCount: 7,
      level: 1,
      benefits: { emojiCapacity: 100, customBanner: false },
      nextLevel: {
        level: 2,
        requiredBoosts: 15,
        benefits: { emojiCapacity: 150, customBanner: true },
        missingBoosts: 8,
      },
      levels: [],
      myBoosts: [],
    });
    renderApp(<ServerScreen server={alpha} />);
    expect(await screen.findByText("Nivel 1 · 7 boosts")).toBeInTheDocument();
    expect(screen.getByText("Faltan 8 boosts para el nivel 2")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Boosts del servidor: Nivel 1/ }),
    ).toBeInTheDocument();
  });

  it("si no se pueden cargar los boosts la pantalla sigue igual", async () => {
    vi.spyOn(boostsApi, "get").mockRejectedValue(new Error("down"));
    renderApp(<ServerScreen server={alpha} />);
    await screen.findByText("# general");
    expect(screen.queryByRole("button", { name: /^Boosts del servidor:/ })).toBeNull();
  });
});

describe("ServerScreen: banner y cambios en vivo (SCRUM-53)", () => {
  const update = (minute: number, overrides: Record<string, unknown> = {}) => ({
    serverId: "s1",
    name: "Renombrado",
    iconUrl: `${MEDIA}/server_icon/live.webp`,
    bannerUrl: `${MEDIA}/server_banner/live.webp`,
    updatedAt: new Date(Date.UTC(2026, 9, 30, 15, minute)).toISOString(),
    ...overrides,
  });

  it("el banner aparece arriba de los canales; sin banner la cabecera queda como siempre", async () => {
    mocks.list.mockResolvedValue([{ ...alpha, bannerUrl: `${MEDIA}/server_banner/b.webp` }]);
    renderApp(<ServerScreen server={alpha} />);
    const banner = await screen.findByRole("img", { name: "Banner de Alpha" });
    expect(banner).toHaveAttribute("src", `${MEDIA}/server_banner/b.webp`);
    const channel = await screen.findByText("# general");
    expect(
      banner.compareDocumentPosition(channel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    cleanup();
    mocks.list.mockResolvedValue([alpha]);
    renderApp(<ServerScreen server={alpha} />);
    await screen.findByText("# general");
    expect(screen.queryByRole("img", { name: /^Banner de/ })).toBeNull();
  });

  it("server.updated de otro miembro actualiza la cabecera, el banner y el rail; uno viejo se ignora", async () => {
    renderApp(<ServerScreen server={alpha} />);
    await screen.findByText("# general");
    await waitFor(() => expect(sockets).toHaveLength(1));

    sockets[0]!.emit("server.updated", update(10));

    expect(await screen.findByRole("img", { name: "Banner de Renombrado" })).toHaveAttribute(
      "src",
      `${MEDIA}/server_banner/live.webp`,
    );
    expect(screen.getByRole("tab", { name: /^Renombrado/ })).toBeInTheDocument();
    const railIcon = within(screen.getByRole("tab", { name: /^Renombrado/ })).getByRole(
      "presentation",
    );
    expect(railIcon).toHaveAttribute("src", `${MEDIA}/server_icon/live.webp`);

    sockets[0]!.emit("server.updated", update(5, { name: "Nombre viejo" }));
    expect(screen.queryByText("Nombre viejo")).toBeNull();
    expect(screen.getByRole("tab", { name: /^Renombrado/ })).toBeInTheDocument();

    sockets[0]!.emit("server.updated", update(11, { bannerUrl: null }));
    expect(screen.queryByRole("img", { name: /^Banner de/ })).toBeNull();
  });

  it("server.updated actualiza Inicio: nombre e ícono en la lista y en el rail", async () => {
    renderApp(<HomeScreen />);
    await screen.findAllByText("Alpha");
    await waitFor(() => expect(sockets).toHaveLength(1));

    sockets[0]!.emit("server.updated", update(10));

    await waitFor(() => expect(screen.queryByText("Alpha")).toBeNull());
    expect(screen.getAllByText("Renombrado").length).toBeGreaterThan(0);
    const icons = screen
      .getAllByRole("presentation")
      .filter((image) => image.getAttribute("src") === `${MEDIA}/server_icon/live.webp`);
    expect(icons.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ServerScreen: transferencias de propiedad pendientes", () => {
  const transfer = (overrides: Partial<UserOwnershipTransfer>): UserOwnershipTransfer => ({
    id: "t1",
    serverId: "s1",
    serverName: "Alpha",
    serverIconUrl: null,
    fromOwnerId: "other",
    toUserId: "me",
    status: "PENDING",
    createdAt: "2026-12-05T10:00:00.000Z",
    resolvedAt: null,
    ...overrides,
  });
  const renderWith = (value: Partial<OwnershipTransfersContextValue>) =>
    renderApp(
      <OwnershipTransfersContext.Provider
        value={{
          transfers: [],
          loading: false,
          loadError: false,
          pendingCount: 0,
          unreadCount: 0,
          reload: vi.fn(),
          markRead: vi.fn(async () => undefined),
          onUpdated: () => () => undefined,
          ...value,
        }}
      >
        <ServerScreen server={alpha} />
      </OwnershipTransfersContext.Provider>,
    );

  it("con solicitudes recibidas en este servidor: punto en la flechita y punto rojo, sin número, en Ajustes", async () => {
    renderWith({
      transfers: [
        transfer({}),
        transfer({ id: "t4" }),
        // Recibida, pero de otro servidor: cuenta en el total global, no en este badge.
        transfer({ id: "t5", serverId: "s9", serverName: "Otro" }),
        // Enviada por mí: no pide nada.
        transfer({ id: "t6", fromOwnerId: "me", toUserId: "other" }),
      ],
      pendingCount: 3,
    });
    await screen.findByText("# general");

    const chevron = screen.getByRole("button", {
      name: "Menú del servidor, tiene transferencias pendientes",
    });
    // El punto se suma al botón: sigue abriendo los ajustes.
    fireEvent.click(chevron);
    const settings = await screen.findByRole("dialog");
    const transfers = within(settings).getByRole("button", {
      name: "Ver transferencias pendientes, tiene solicitudes pendientes",
    });
    expect(
      within(transfers).getByRole("img", { name: "tiene solicitudes pendientes" }),
    ).toBeInTheDocument();
    expect(transfers).not.toHaveTextContent(/\d/);
  });

  it("sin solicitudes recibidas en este servidor la flechita queda igual y Ajustes no muestra el punto", async () => {
    renderWith({
      transfers: [
        // Enviada por mí: no pide nada.
        transfer({ id: "t2", fromOwnerId: "me", toUserId: "other" }),
        // Recibida, pero de otro servidor: el total global no se muestra acá.
        transfer({ id: "t3", serverId: "s9", serverName: "Otro" }),
      ],
      pendingCount: 1,
    });
    await screen.findByText("# general");

    fireEvent.click(screen.getByRole("button", { name: "Menú del servidor" }));
    const settings = await screen.findByRole("dialog");
    const transfers = within(settings).getByRole("button", {
      name: "Ver transferencias pendientes",
    });
    expect(within(transfers).queryByRole("img")).toBeNull();
  });
});
