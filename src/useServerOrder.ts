import { useMemo, useRef, useState } from "react";
import { Alert } from "react-native";
import { getUserErrorMessage, serversApi, useAuth } from "@discordia/core";
import type { ServerSummary } from "@discordia/core";
import {
  byPosition,
  buildOrderPlan,
  canReorder,
  hasOrderChanges,
  orderRows,
  persistOrder,
  ReorderError,
  snapshotFromRows,
} from "./reordering";
import type { OrderRow, OrderSnapshot } from "./reordering";

interface Props extends OrderSnapshot {
  server: ServerSummary;
  onSaved: (snapshot: OrderSnapshot) => void;
  onReload: () => Promise<void>;
}

export function useServerOrder({
  server,
  categories,
  channels,
  onSaved,
  onReload,
}: Props) {
  const { user } = useAuth();
  const original = useRef<OrderSnapshot | null>(null);
  const savingRef = useRef(false);
  const [draft, setDraft] = useState<OrderSnapshot | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Channel/category order is owner-only, unlike role hierarchy management.
  // ServerScreen refreshes ownership on foreground; save revalidates it below.
  const canManage = canReorder(server.ownerId, user?.id);
  const items = useMemo(
    () =>
      orderRows(
        draft ?? {
          categories: byPosition(categories),
          channels: byPosition(channels),
        },
      ),
    [draft, categories, channels],
  );
  const changed = Boolean(
    draft && original.current && hasOrderChanges(original.current, draft),
  );

  function start() {
    if (!canManage || savingRef.current) return;
    original.current = {
      categories: byPosition(categories),
      channels: byPosition(channels),
    };
    setDraft(original.current);
    setError(null);
  }

  function cancel() {
    if (savingRef.current || dragging) return;
    original.current = null;
    setDraft(null);
    setError(null);
  }

  function change(rows: OrderRow[]) {
    if (!canManage || savingRef.current) return;
    setDraft((current) => (current ? snapshotFromRows(rows) : null));
    setError(null);
  }

  async function save() {
    if (
      !canManage ||
      savingRef.current ||
      dragging ||
      !changed ||
      !draft ||
      !original.current
    )
      return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    let attemptedWrite = false;
    try {
      const [latestChannels, latestCategories, servers] = await Promise.all([
        serversApi.listChannels(server.id),
        serversApi.listCategories(server.id),
        serversApi.list(),
      ]);
      const currentServer = servers.find(
        (candidate) => candidate.id === server.id,
      );
      if (!currentServer || !canReorder(currentServer.ownerId, user?.id)) {
        throw new ReorderError(
          "Ya no tenes permisos para reordenar este servidor.",
        );
      }
      const plan = buildOrderPlan(original.current, draft, {
        channels: latestChannels,
        categories: latestCategories,
      });
      attemptedWrite = true;
      await persistOrder(
        plan,
        (move) => serversApi.reorderCategory(server.id, move.id, move.position),
        (move) =>
          serversApi.updateChannel(server.id, move.id, {
            position: move.position,
            categoryId: move.categoryId,
          }),
      );
      const [savedChannels, savedCategories] = await Promise.all([
        serversApi.listChannels(server.id),
        serversApi.listCategories(server.id),
      ]);
      onSaved({ channels: savedChannels, categories: savedCategories });
      original.current = null;
      setDraft(null);
    } catch (caught) {
      if (attemptedWrite) {
        await onReload();
        original.current = null;
        setDraft(null);
        Alert.alert(
          "No se pudo completar el guardado",
          "Algunos movimientos pueden haberse guardado. Se recargo el orden del servidor. Revisa la lista antes de volver a editar.",
        );
      } else {
        setError(
          caught instanceof ReorderError
            ? caught.message
            : getUserErrorMessage(caught, "No pudimos guardar el orden."),
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return {
    items,
    editing: draft !== null,
    canManage,
    dragging,
    saving,
    error,
    changed,
    start,
    cancel,
    save,
    change,
    setDragging,
  };
}
