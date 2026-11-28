import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  clearUserProfilesCache,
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
  clearUserProfilesCache();
  vi.spyOn(usersApi, "getByIds").mockResolvedValue([
    { id: "owner", name: "Nicolás Fernández", avatar_url: null },
    { id: "target", name: "Lucía Gómez", avatar_url: null },
  ]);
});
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
  render(
    <NavigationProvider>
      <AuditLogScreen server={server} />
    </NavigationProvider>,
  );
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

it("clears already loaded records if permission is revoked and allows retry", async () => {
  vi.spyOn(serversApi, "listAuditLog")
    .mockResolvedValueOnce({ data: [row], nextCursor: null })
    .mockRejectedValueOnce(new ApiError("forbidden", 403, null))
    .mockResolvedValue({ data: [], nextCursor: null });
  render(
    <NavigationProvider>
      <AuditLogScreen server={server} />
    </NavigationProvider>,
  );
  await screen.findByText("Baneo de servidor");
  await userEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "No tenés permiso",
  );
  expect(screen.queryByText("Baneo de servidor")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
  );
});

it("treats audit as a server route and exits it after membership revocation", () => {
  const route = { name: "audit-log" as const, server };
  expect(routeServerId(route)).toBe(server.id);
  expect(sanitizeRevokedRoute(route, new Set([server.id]))).toEqual({
    name: "home",
  });
});
