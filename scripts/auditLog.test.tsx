import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  AuthContext,
  clearServerPermissionsCache,
  clearUserProfilesCache,
  configureDiscordia,
  createMemoryStorage,
  refreshServerPermissions,
  storeSession,
  serversApi,
  usersApi,
} from "@discordia/core";
import type { AuditLogEntry } from "@discordia/core";
import {
  NavigationProvider,
  routeServerId,
  sanitizeRevokedRoute,
} from "../src/navigation";
import { AuditLogScreen } from "../src/screens/AuditLogScreen";

vi.mock("react-native", () => import("./nativeTestHost"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const server = {
  id: "server",
  ownerId: "owner",
  name: "Comunidad",
  iconUrl: null,
};
const row: AuditLogEntry = {
  id: "one",
  action: "SERVER_BANNED",
  actorId: "owner",
  userId: "target",
  occurredAt: "2026-11-27T12:00:00.000Z",
  reason: "Convivencia",
  until: null,
};
beforeEach(() => {
  configureDiscordia({
    apiUrl: "http://localhost:3000",
    messagingUrl: "http://localhost:4030",
    storage: createMemoryStorage(),
  });
  clearServerPermissionsCache();
  clearUserProfilesCache();
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    canManage: false,
    permissions: [],
  });
  vi.spyOn(serversApi, "getAuditLogParticipants").mockResolvedValue({
    actorIds: ["owner", "other", null],
    userIds: ["target", "other"],
  });
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: "owner", name: "Nicolás Fernández", avatar_url: null },
    { id: "target", name: "Lucía Gómez", avatar_url: null },
    { id: "other", name: "Carlos Méndez", avatar_url: null },
  ]);
});

function renderAudit(id = "owner", role: "user" | "staff" = "user") {
  const user = {
    id,
    role,
    name: "Usuario actual",
    email: "user@example.com",
    created_at: "2026-11-27T12:00:00Z",
  };
  storeSession({
    user,
    access_token: "access",
    refresh_token: "refresh",
    expires_in: 3600,
  });
  return render(
    <AuthContext.Provider
      value={{
        user,
        accessToken: "access",
        isAuthenticated: true,
        login: vi.fn(),
        logout: vi.fn(),
        updateUser: vi.fn(),
      }}
    >
      <NavigationProvider>
        <AuditLogScreen server={server} />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows compact records with names, date and reason, and loads pages without a refresh button", async () => {
  const api = vi
    .spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: "next" })
    .mockResolvedValueOnce({
      data: [{ ...row, id: "two", action: "SERVER_UNBANNED" }],
      nextCursor: null,
    })
    .mockResolvedValue({ data: [], nextCursor: null });
  renderAudit();
  expect(
    await screen.findByLabelText("Responsable: Nicolás Fernández"),
  ).toBeVisible();
  expect(
    await screen.findByLabelText("Usuario afectado: Lucía Gómez"),
  ).toBeVisible();
  expect(screen.getByText("Convivencia")).toBeVisible();
  expect(screen.getByText("MOTIVO")).toBeVisible();
  expect(screen.queryByText("Deslizá para ver todas las columnas.")).not.toBeInTheDocument();
  expect(screen.getByLabelText(/^Fecha y hora:/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Cargar más" }));
  expect(await screen.findByText("Baneo levantado")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Actualizar" }),
  ).not.toBeInTheDocument();
  expect(api).toHaveBeenCalledTimes(2);
});

it("clears already loaded records and blocks controls if the API denies access", async () => {
  vi.spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: null })
    .mockRejectedValueOnce(new ApiError("forbidden", 403, null));
  renderAudit();
  await screen.findByText("Baneo de servidor");
  await userEvent.click(screen.getByRole("button", { name: /Filtrar Acción/ }));
  await userEvent.click(
    screen.getByRole("radio", { name: "Expulsión de servidor" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "No tenés permiso",
  );
  expect(screen.queryByText("Baneo de servidor")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Actualizar" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Cargar más" }),
  ).not.toBeInTheDocument();
});

it.each(["user", "staff"] as const)(
  "denies direct screen access for %s without server moderation permissions",
  async (role) => {
    const api = vi
      .spyOn(serversApi, "listAuditLog")
      .mockResolvedValue({ data: [row], nextCursor: null });
    renderAudit("member", role);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No tenés permiso",
    );
    expect(api).not.toHaveBeenCalled();
    expect(serversApi.getAuditLogParticipants).not.toHaveBeenCalled();
    expect(usersApi.getByIds).not.toHaveBeenCalled();
    expect(screen.queryByText("Baneo de servidor")).not.toBeInTheDocument();
  },
);

it("allows a server administrator and removes the records when that permission is revoked", async () => {
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    canManage: true,
    permissions: [],
  });
  const api = vi
    .spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: "next" })
    .mockImplementationOnce(() => new Promise(() => {}));
  renderAudit("member");
  await screen.findByText("Baneo de servidor");
  await userEvent.click(screen.getByRole("button", { name: "Cargar más" }));
  const pending = api.mock.calls.at(-1)![2]!;
  vi.spyOn(serversApi, "getDefaultPermissions").mockResolvedValue({
    serverId: server.id,
    canManage: false,
    permissions: [],
  });
  await act(() => refreshServerPermissions(server.id));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "No tenés permiso",
  );
  expect(pending.aborted).toBe(true);
  expect(screen.queryByText("Baneo de servidor")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Actualizar" }),
  ).not.toBeInTheDocument();
});

it("keeps access blocked during a permission lookup failure and allows retrying the check", async () => {
  vi.spyOn(serversApi, "getDefaultPermissions")
    .mockRejectedValueOnce(new ApiError("unavailable", 503, null))
    .mockResolvedValueOnce({
      serverId: server.id,
      canManage: true,
      permissions: [],
    });
  const api = vi
    .spyOn(serversApi, "listAuditLog")
    .mockResolvedValue({ data: [row], nextCursor: null });
  renderAudit("member");
  await screen.findByRole("alert");
  expect(api).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("button", { name: "Reintentar permisos" }),
  );
  expect(await screen.findByText("Baneo de servidor")).toBeVisible();
});

it("treats audit as a server route and exits it after membership revocation", () => {
  const route = { name: "audit-log" as const, server };
  expect(routeServerId(route)).toBe(server.id);
  expect(sanitizeRevokedRoute(route, new Set([server.id]))).toEqual({
    name: "home",
  });
});

it("combines all filters using participants from the full history and resets pagination", async () => {
  const api = vi
    .spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: "next" })
    .mockResolvedValue({ data: [row], nextCursor: null });
  renderAudit();
  await screen.findByText("Baneo de servidor");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Filtrar Responsable/ }),
    ).not.toHaveAttribute("aria-disabled", "true"),
  );
  const select = async (label: string, option: string) => {
    await userEvent.click(
      screen.getByRole("button", { name: new RegExp(`Filtrar ${label}:`) }),
    );
    await userEvent.click(screen.getByRole("radio", { name: option }));
  };
  await select("Acción", "Expulsión de servidor");
  await select("Responsable", "Carlos Méndez");
  await select("Afectado", "Lucía Gómez");
  await select("Fecha y hora", "Más antiguos");
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      server.id,
      undefined,
      expect.any(AbortSignal),
      {
        action: "SERVER_KICKED",
        actorId: "other",
        userId: "target",
        order: "asc",
      },
    ),
  );
  expect(
    screen.queryByRole("button", { name: "Cargar más" }),
  ).not.toBeInTheDocument();
  expect(serversApi.getAuditLogParticipants).toHaveBeenCalledTimes(1);
  await select("Responsable", "No registrado");
  await waitFor(() => expect(api.mock.calls.at(-1)?.[3]?.actorId).toBe("none"));
});

it("shows a filtered empty state and retries a failed participant lookup", async () => {
  vi.spyOn(serversApi, "listAuditLog").mockResolvedValue({
    data: [],
    nextCursor: null,
  });
  vi.spyOn(serversApi, "getAuditLogParticipants")
    .mockRejectedValueOnce(new ApiError("unavailable", 503, null))
    .mockResolvedValue({ actorIds: ["owner"], userIds: ["target"] });
  renderAudit();
  await userEvent.click(
    await screen.findByRole("button", { name: "Reintentar participantes" }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Filtrar Responsable/ }),
    ).not.toHaveAttribute("aria-disabled", "true"),
  );
  await userEvent.click(screen.getByRole("button", { name: /Filtrar Acción/ }));
  await userEvent.click(
    screen.getByRole("radio", { name: "Expulsión de servidor" }),
  );
  expect(
    await screen.findByText("No hay acciones que coincidan con los filtros."),
  ).toBeVisible();
});

it("blocks the whole screen and cancels history when the participant endpoint denies access", async () => {
  const api = vi
    .spyOn(serversApi, "listAuditLog")
    .mockImplementation(() => new Promise(() => {}));
  vi.spyOn(serversApi, "getAuditLogParticipants").mockRejectedValue(
    new ApiError("forbidden", 403, null),
  );
  renderAudit();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "No tenés permiso",
  );
  expect(api.mock.calls[0][2]?.aborted).toBe(true);
  expect(
    screen.queryByRole("button", { name: /Filtrar/ }),
  ).not.toBeInTheDocument();
  expect(usersApi.getByIds).not.toHaveBeenCalled();
});
