// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiClient,
  channelPermissionChanges,
  channelPermissionsValidation,
  changePermissionDecision,
  configureDiscordia,
  createMemoryStorage,
  isRoleOrderAllowed,
  moveRoleInAllowedSlots,
  serversApi,
  storeSession,
  useChannelPermissions,
  useMemberRoles,
  useRoleManagement,
  useRoleMembers,
  useServerRoles,
  type ChannelPermissionsSnapshot,
  type RoleManagementContext,
} from "@discordia/core";

// A Node environment deliberately supplies no window/document/localStorage.
// This guards module initialization and pure logic, not native hook rendering.
afterEach(() => vi.restoreAllMocks());

const snapshot: ChannelPermissionsSnapshot = {
  channelId: "channel",
  channelType: "TEXT",
  availablePermissions: ["VIEW_CHANNEL", "SEND_MESSAGES"],
  version: 7,
  data: [
    {
      channelId: "channel",
      roleId: "role",
      name: "Miembro",
      position: 0,
      configured: true,
      allow: ["VIEW_CHANNEL"],
      deny: [],
    },
  ],
};

describe("Core roles compatibility before implementing native screens", () => {
  it("exposes all required hooks without initializing browser storage", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    for (const hook of [
      useRoleManagement,
      useServerRoles,
      useMemberRoles,
      useRoleMembers,
      useChannelPermissions,
    ]) {
      expect(hook).toBeTypeOf("function");
    }
  });

  it("preserves versioned drafts and explicit resets without DOM APIs", () => {
    const override = changePermissionDecision(
      snapshot.data[0]!,
      "SEND_MESSAGES",
      "deny",
    );
    const drafts = { role: override };
    expect(channelPermissionsValidation(snapshot, drafts, null)).toBeNull();
    expect(channelPermissionChanges(snapshot, drafts)).toEqual([
      { roleId: "role", allow: ["VIEW_CHANNEL"], deny: ["SEND_MESSAGES"] },
    ]);
    expect(
      channelPermissionChanges(snapshot, { role: { reset: true } }),
    ).toEqual([{ roleId: "role", reset: true }]);
  });

  it("keeps protected roles fixed when moving through discontinuous slots", () => {
    const context: RoleManagementContext = {
      serverId: "server",
      defaultRoleId: null,
      actor: {
        isOwner: false,
        hasAdministratorRole: false,
        hasManageRolesPermission: true,
        highestRolePosition: 3,
        canCreateRoles: true,
        grantablePermissions: [],
        reorderablePositions: [0, 2],
      },
      roles: [2, 1, 0].map((position) => ({
        id: `role-${position}`,
        serverId: "server",
        name: `Role ${position}`,
        position,
        permissions: [],
        createdAt: "",
        updatedAt: "",
        assignedToActor: false,
        capabilities: {
          canEditPermissions: false,
          selectablePermissions: [],
          requiredPermissions: [],
          canAssignToEligibleMembers: false,
          canRemoveFromEligibleMembers: false,
          canReorder: position !== 1,
        },
      })),
    };
    const ids = context.roles.map((role) => role.id);
    expect(moveRoleInAllowedSlots(context, ids, "role-2", "role-0")).toEqual([
      "role-0",
      "role-1",
      "role-2",
    ]);
    expect(isRoleOrderAllowed(context, ["role-1", "role-2", "role-0"])).toBe(
      false,
    );
  });

  it("uses the shared API for native reads and atomic writes", async () => {
    configureDiscordia({
      apiUrl: "https://example.invalid",
      messagingUrl: "https://example.invalid",
      storage: createMemoryStorage(),
    });
    storeSession({
      user: {
        id: "test-user",
        name: "Test",
        email: "test@example.invalid",
        role: "user",
        created_at: "",
      },
      access_token: "test-only",
      refresh_token: "test-only",
      expires_in: 3600,
    });
    const get = vi.spyOn(apiClient, "get").mockResolvedValue(snapshot);
    const put = vi.spyOn(apiClient, "put").mockResolvedValue(snapshot);
    await serversApi.getChannelPermissions("server", "channel");
    expect(get).toHaveBeenCalledWith(
      "/servers/server/channels/channel/permissions",
      expect.any(Object),
    );
    const body = {
      expectedVersion: 7,
      changes: [{ roleId: "role", reset: true as const }],
    };
    await serversApi.batchChannelPermissions("server", "channel", body);
    expect(put).toHaveBeenCalledWith(
      "/servers/server/channels/channel/permissions/batch",
      body,
      expect.any(Object),
    );
    expect(put).toHaveBeenCalledTimes(1);
    for (const method of [
      "listRoles",
      "getRoleManagementContext",
      "getMemberRoles",
      "listRoleMembers",
      "setDefaultRole",
      "deleteRole",
      "reorderRoles",
    ] as const) {
      expect(serversApi[method]).toBeTypeOf("function");
    }
  });
});
