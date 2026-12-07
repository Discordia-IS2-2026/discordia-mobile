import {
  createContext,
  createElement,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PropsWithChildren } from "react";
import { AppState } from "react-native";
import {
  ApiError,
  getUserErrorMessage,
  serversApi,
  subscribeChannelAccessChanges,
  useAuth,
} from "@discordia/core";
import type { VisibleChannel } from "@discordia/core";

interface Snapshot {
  scope: string;
  channels: VisibleChannel[];
  verified: boolean;
  refreshing: boolean;
  error: string | null;
  revision: number;
}

/** One server-wide access query, owned by the workspace (or a standalone screen).
 * A failed refresh preserves the snapshot but blocks sending until revalidated.
 * Forced refreshes fence pre-denial/invalidation requests, including transports
 * that ignore AbortSignal. There is no independent permission calculation here.
 */
function useLocalVisibleChannels(serverId: string, enabled = true) {
  const { user } = useAuth();
  const actorId = user?.id;
  const scope = `${actorId ?? ""}:${serverId}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const initial = (): Snapshot => ({
    scope,
    channels: [],
    verified: false,
    refreshing: true,
    error: null,
    revision: 0,
  });
  const [snapshot, setSnapshot] = useState<Snapshot>(initial);
  const latest = useRef(snapshot);
  const sequence = useRef(0);
  const request = useRef<{
    controller: AbortController;
    promise: Promise<boolean>;
  } | null>(null);

  const refresh = useCallback(
    (force = false): Promise<boolean> => {
      if (!enabled || currentScope.current !== scope || !actorId)
        return Promise.resolve(false);
      if (request.current && !force) return request.current.promise;
      request.current?.controller.abort();
      const controller = new AbortController();
      const generation = ++sequence.current;
      const previous =
        latest.current.scope === scope
          ? latest.current
          : {
              scope,
              channels: [],
              verified: false,
              refreshing: true,
              error: null,
              revision: 0,
            };
      latest.current = { ...previous, refreshing: true, error: null };
      setSnapshot(latest.current);
      const isCurrent = () =>
        !controller.signal.aborted &&
        currentScope.current === scope &&
        sequence.current === generation;
      const promise = (async () => {
        try {
          const channels = await serversApi.listChannels(
            serverId,
            controller.signal,
          );
          if (!isCurrent()) return false;
          latest.current = {
            scope,
            channels,
            verified: true,
            refreshing: false,
            error: null,
            revision: generation,
          };
          setSnapshot(latest.current);
          return true;
        } catch (caught) {
          if (!isCurrent()) return false;
          const denied =
            caught instanceof ApiError &&
            (caught.status === 403 || caught.status === 404);
          latest.current = {
            ...latest.current,
            ...(denied ? { channels: [], verified: true } : {}),
            refreshing: false,
            error: getUserErrorMessage(
              caught,
              "No pudimos comprobar el acceso a los canales. Intentá nuevamente.",
            ),
          };
          setSnapshot(latest.current);
          return false;
        } finally {
          if (sequence.current === generation) request.current = null;
        }
      })();
      request.current = { controller, promise };
      return promise;
    },
    [actorId, scope, serverId, enabled],
  );

  useEffect(() => {
    if (!enabled) return;
    void refresh(true);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh(true);
    });
    const unsubscribe = actorId
      ? subscribeChannelAccessChanges(serverId, actorId, () => {
          void refresh(true);
        })
      : () => {};
    return () => {
      request.current?.controller.abort();
      request.current = null;
      sequence.current++;
      subscription.remove();
      unsubscribe();
    };
  }, [refresh, actorId, serverId, enabled]);

  const isReady = useCallback(
    () =>
      currentScope.current === scope &&
      latest.current.scope === scope &&
      latest.current.verified &&
      !latest.current.refreshing &&
      !latest.current.error,
    [scope],
  );
  const visible = snapshot.scope === scope ? snapshot : initial();
  return { ...visible, refresh, isReady };
}

// The workspace owns this query across server → channel navigation. Standalone
// screens retain their own query; route objects never serve as proof of access.
const VisibleChannelsContext = createContext<ReturnType<
  typeof useLocalVisibleChannels
> | null>(null);

export function VisibleChannelsProvider({
  serverId,
  children,
}: PropsWithChildren<{ serverId: string }>) {
  const access = useLocalVisibleChannels(serverId);
  return createElement(
    VisibleChannelsContext.Provider,
    { value: access },
    children,
  );
}

export function useVisibleChannels(serverId: string) {
  const { user } = useAuth();
  const shared = useContext(VisibleChannelsContext);
  const matching = shared?.scope === `${user?.id ?? ""}:${serverId}`;
  const local = useLocalVisibleChannels(serverId, !matching);
  return shared && matching ? shared : local;
}
