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
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: "owner", name: "Nicolás Fernández", avatar_url: null },
    { id: "target", name: "Lucía Gómez", avatar_url: null },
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

it("shows moderation records with names, date and reason, loads pages and refreshes", async () => {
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
    await screen.findByText("Responsable: Nicolás Fernández"),
  ).toBeVisible();
  expect(
    await screen.findByText("Usuario afectado: Lucía Gómez"),
  ).toBeVisible();
  expect(screen.getByText("Motivo: Convivencia")).toBeVisible();
  expect(screen.getByText(/Fecha y hora:/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Cargar más" }));
  expect(await screen.findByText("Baneo levantado")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(
    await screen.findByText("No hay acciones de moderación registradas."),
  ).toBeVisible();
  expect(api).toHaveBeenCalledTimes(3);
});

it("clears already loaded records and blocks controls if the API denies access", async () => {
  vi.spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: null })
    .mockRejectedValueOnce(new ApiError("forbidden", 403, null));
  renderAudit();
  await screen.findByText("Baneo de servidor");
  await userEvent.click(screen.getByRole("button", { name: "Actualizar" }));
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
