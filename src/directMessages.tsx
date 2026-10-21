import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PropsWithChildren } from "react";
import { AppState } from "react-native";
import {
  directMessagesApi,
  getUserErrorMessage,
  useAuth,
  useDirectMessagesRealtime,
} from "@discordia/core";
import type {
  DirectConversation,
  DirectEvent,
  DirectMessagesRealtime,
} from "@discordia/core";

interface DirectMessagesValue {
  conversations: DirectConversation[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  load: (cursor?: string) => Promise<void>;
  realtime: DirectMessagesRealtime;
  /** La app está en primer plano: el chat solo marca leído así (sin otro listener de AppState). */
  isAppActive: boolean;
}

const DirectMessagesContext = createContext<DirectMessagesValue | null>(null);

/** One inbox and socket for the authenticated session, across all mobile screens. */
export function DirectMessagesProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<DirectConversation[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumeVersion, setResumeVersion] = useState(0);
  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === "active");
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (cursor?: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(!cursor);
    setLoadingMore(Boolean(cursor));
    setError(null);
    try {
      const page = await directMessagesApi.list(cursor, controller.signal);
      if (controller.signal.aborted) return;
      if (cursor && page.nextCursor === cursor)
        throw new Error("No se pudo continuar la lista de conversaciones.");
      // Preserve a conversation received while the REST snapshot was in flight.
      setConversations((current) => [
        ...current,
        ...page.items.filter(
          (item) =>
            !current.some(
              (known) => known.conversationId === item.conversationId,
            ),
        ),
      ]);
      setNextCursor(page.nextCursor);
    } catch (caught) {
      if (!controller.signal.aborted)
        setError(
          getUserErrorMessage(
            caught,
            "No se pudieron cargar tus conversaciones.",
          ),
        );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  const receive = useCallback((event: DirectEvent) => {
    setConversations((current) => [
      event.conversation,
      ...current.filter(
        (item) => item.conversationId !== event.conversation.conversationId,
      ),
    ]);
  }, []);
  const socket = useDirectMessagesRealtime(receive);
  const syncVersion = socket.syncVersion + resumeVersion;

  useEffect(() => {
    setConversations([]);
    setNextCursor(null);
    void load();
    return () => controllerRef.current?.abort();
  }, [user?.id, load]);

  useEffect(() => {
    if (syncVersion) void load();
  }, [syncVersion, load]);

  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && previous !== "active")
        setResumeVersion((version) => version + 1);
      setIsAppActive(state === "active");
      previous = state;
    });
    return () => subscription.remove();
  }, []);

  return (
    <DirectMessagesContext.Provider
      value={{
        conversations,
        nextCursor,
        loading,
        loadingMore,
        error,
        load,
        realtime: { ...socket, syncVersion },
        isAppActive,
      }}
    >
      {children}
    </DirectMessagesContext.Provider>
  );
}

export function useDirectMessages() {
  const context = useContext(DirectMessagesContext);
  if (!context)
    throw new Error(
      "useDirectMessages must be used within DirectMessagesProvider",
    );
  return context;
}
