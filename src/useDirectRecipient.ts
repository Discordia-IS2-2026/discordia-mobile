import { useEffect, useState } from "react";
import {
  ApiError,
  directMessagesApi,
  getUserErrorMessage,
  useAuth,
} from "@discordia/core";
import { useDirectMessages } from "./directMessages";
import { useNav } from "./navigation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useDirectRecipient(
  conversationId?: string,
  recipientId?: string,
) {
  const { user } = useAuth();
  const { go } = useNav();
  const { conversations } = useDirectMessages();
  const [peer, setPeer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const userId = user?.id.toLowerCase();
  const recipient = recipientId?.toLowerCase();
  const knownId =
    recipient && recipient !== userId
      ? conversations.find((item) => item.participantIds.includes(recipient))
          ?.conversationId
      : undefined;

  useEffect(() => {
    const controller = new AbortController();
    setPeer(null);
    setError(null);
    void (async () => {
      if (!userId || !UUID.test(conversationId ?? recipient ?? ""))
        throw new Error("La conversación no es válida.");
      if (conversationId) {
        const conversation = await directMessagesApi.getConversation(
          conversationId,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (!conversation.participantIds.includes(userId))
          throw new Error("No tenés acceso a esta conversación.");
        const other = conversation.participantIds.find((id) => id !== userId);
        if (!other) throw new Error("La conversación no es válida.");
        setPeer(other);
        return;
      }
      if (recipient === userId)
        throw new Error("Elegí otro usuario para iniciar una conversación.");
      if (knownId) {
        go({ name: "direct-message", conversationId: knownId });
        return;
      }
      // A previous conversation may be on an inbox page that hasn't been loaded.
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const page = await directMessagesApi.list(cursor, controller.signal);
        if (controller.signal.aborted) return;
        const existing = page.items.find((item) =>
          item.participantIds.includes(recipient!),
        );
        if (existing) {
          go({
            name: "direct-message",
            conversationId: existing.conversationId,
          });
          return;
        }
        cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor))
          throw new Error("No se pudieron cargar las conversaciones.");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if (!controller.signal.aborted) setPeer(recipient!);
    })().catch((caught: unknown) => {
      if (!controller.signal.aborted)
        setError(
          caught instanceof Error && !(caught instanceof ApiError)
            ? caught.message
            : getUserErrorMessage(
                caught,
                "No se pudo abrir esta conversación.",
              ),
        );
    });
    return () => controller.abort();
  }, [userId, conversationId, recipient, knownId, retryKey, go]);

  return { peer, error, retry: () => setRetryKey((key) => key + 1) };
}
