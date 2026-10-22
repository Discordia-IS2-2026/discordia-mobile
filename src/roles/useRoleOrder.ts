import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getRoleManagementErrorMessage,
  isRoleOrderAllowed,
  moveRoleInAllowedSlots,
  roleManagementRevision,
} from "@discordia/core";
import type { RoleManagementContext } from "@discordia/core";

export interface UseRoleOrderOptions {
  serverId: string;
  context: RoleManagementContext | null;
  isLoading: boolean;
  loadError: string | null;
  reload: () => Promise<RoleManagementContext | null>;
  reorderRoles: (
    roleIds: string[],
    expectedRevision: string,
  ) => Promise<unknown>;
  onSaved: () => void;
}

export function useRoleOrder({
  serverId,
  context,
  isLoading,
  loadError,
  reload,
  reorderRoles,
  onSaved,
}: UseRoleOrderOptions) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{
    base: RoleManagementContext;
    ids: string[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeRef = useRef(serverId);
  scopeRef.current = serverId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    savingRef.current = false;
    setEditing(false);
    setDraft(null);
    setSaving(false);
    setError(null);
    setAnnouncement("");
  }, [serverId]);

  const base = editing ? (draft?.base ?? null) : context;
  const ids = useMemo(
    () =>
      editing && draft
        ? draft.ids
        : (context?.roles.map((role) => role.id) ?? []),
    [context, draft, editing],
  );
  const stale =
    editing &&
    (!base ||
      !context ||
      roleManagementRevision(base) !== roleManagementRevision(context));
  const dirty =
    editing &&
    Boolean(base && !ids.every((id, index) => id === base.roles[index]?.id));
  const blocked = isLoading || Boolean(loadError);

  const reorderableSlots = useMemo(
    () => new Set(context?.actor.reorderablePositions ?? []),
    [context],
  );
  const reorderableRolesCount = useMemo(
    () =>
      context?.roles.filter(
        (role) =>
          role.capabilities.canReorder && reorderableSlots.has(role.position),
      ).length ?? 0,
    [context, reorderableSlots],
  );
  const canStart =
    !editing &&
    !blocked &&
    reorderableRolesCount > 1 &&
    reorderableSlots.size > 1;

  const adjacentMove = useCallback(
    (roleId: string, direction: "up" | "down"): string[] | null => {
      if (!editing || saving || stale || blocked || !base || !context)
        return null;
      const eligible = new Set(
        base.roles
          .filter((role) => role.capabilities.canReorder)
          .map((role) => role.id),
      );
      const slots = ids.flatMap((id, index) =>
        eligible.has(id) &&
        base.actor.reorderablePositions.includes(ids.length - index - 1)
          ? [index]
          : [],
      );
      const currentSlotIndex = slots.indexOf(ids.indexOf(roleId));
      const targetSlot =
        currentSlotIndex < 0
          ? undefined
          : slots[currentSlotIndex + (direction === "up" ? -1 : 1)];
      if (targetSlot === undefined) return null;
      const next = moveRoleInAllowedSlots(base, ids, roleId, ids[targetSlot]!);
      if (!next || !isRoleOrderAllowed(context, next)) return null;
      return next;
    },
    [base, blocked, context, editing, ids, saving, stale],
  );

  const canMove = useCallback(
    (roleId: string, direction: "up" | "down"): boolean =>
      adjacentMove(roleId, direction) !== null,
    [adjacentMove],
  );

  const start = useCallback(() => {
    if (!context || !canStart) return;
    setEditing(true);
    setDraft({
      base: context,
      ids: context.roles.map((role) => role.id),
    });
    setError(null);
    setAnnouncement("");
  }, [canStart, context]);

  const move = useCallback(
    (roleId: string, direction: "up" | "down") => {
      const next = adjacentMove(roleId, direction);
      if (!next || !base) return;
      const role = base.roles.find((item) => item.id === roleId);
      setDraft({ base, ids: next });
      setError(null);
      setAnnouncement(
        role ? `${role.name} en posición #${next.indexOf(roleId) + 1}` : "",
      );
    },
    [adjacentMove, base],
  );

  const cancel = useCallback(() => {
    if (savingRef.current) return;
    setEditing(false);
    setDraft(null);
    setError(null);
    setAnnouncement("");
  }, []);

  const recover = useCallback(async () => {
    if (savingRef.current) return;
    const expectedServerId = scopeRef.current;
    const fresh = await reload();
    if (!mountedRef.current || scopeRef.current !== expectedServerId) return;
    if (
      !fresh ||
      fresh.serverId !== expectedServerId ||
      fresh.roles.some((role) => role.serverId !== expectedServerId) ||
      !isRoleOrderAllowed(
        fresh,
        fresh.roles.map((role) => role.id),
      )
    ) {
      setError(
        "No pudimos cargar el orden actualizado. Tus cambios se conservaron. Intentá de nuevo.",
      );
      return;
    }
    setDraft({
      base: fresh,
      ids: fresh.roles.map((role) => role.id),
    });
    setError(null);
    setAnnouncement("");
  }, [reload]);

  const save = useCallback(async () => {
    if (
      !editing ||
      !base ||
      !context ||
      !dirty ||
      savingRef.current ||
      stale ||
      blocked
    ) {
      return;
    }
    if (!isRoleOrderAllowed(base, ids) || !isRoleOrderAllowed(context, ids)) {
      setError("No podés guardar este orden porque tus permisos cambiaron.");
      return;
    }
    const expectedServerId = scopeRef.current;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await reorderRoles(ids, roleManagementRevision(base));
      if (!mountedRef.current || scopeRef.current !== expectedServerId) return;
      setEditing(false);
      setDraft(null);
      setAnnouncement("");
      onSaved();
    } catch (caught) {
      if (mountedRef.current && scopeRef.current === expectedServerId) {
        setError(
          getRoleManagementErrorMessage(
            caught,
            "No pudimos guardar el orden de roles.",
          ),
        );
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current && scopeRef.current === expectedServerId) {
        setSaving(false);
      }
    }
  }, [
    base,
    blocked,
    context,
    dirty,
    editing,
    ids,
    onSaved,
    reorderRoles,
    stale,
  ]);

  return {
    editing,
    ids,
    base,
    dirty,
    stale,
    saving,
    error,
    announcement,
    canStart,
    start,
    canMove,
    move,
    cancel,
    recover,
    save,
  };
}
