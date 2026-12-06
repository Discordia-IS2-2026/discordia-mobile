import { useEffect, useState } from 'react';
import {
  getCachedEmoji,
  reactionEmojiAccess,
  reactionErrorCode,
  rememberReactionRejection,
  useAuth,
  useServerEmojiLists,
} from '@discordia/core';
import { useServers } from './servers';
import { usePremium } from './premium/PremiumProvider';

/** Selection uses the active membership catalog, never the historical image cache. */
export function useReactionEmojis(currentServerId: string | null) {
  const { user } = useAuth();
  const { servers } = useServers();
  const premium = usePremium();
  const [premiumDenied, setPremiumDenied] = useState(false);
  useEffect(
    () => setPremiumDenied(false),
    [user?.id, premium?.isPremium, premium?.benefits?.validUntil],
  );
  const serverIds = [
    ...new Set([
      ...servers.map((server) => server.id),
      ...(currentServerId ? [currentServerId] : []),
    ]),
  ];
  const lists = useServerEmojiLists(serverIds);
  const emojis = lists
    .flatMap((list) => list.emojis)
    .filter((emoji) => getCachedEmoji(emoji.id)?.available !== false);
  return {
    emojis,
    access: (token: string) =>
      reactionEmojiAccess(
        token,
        emojis,
        currentServerId,
        premium?.isPremium === true && !premiumDenied,
      ),
    reject: (token: string, error: unknown) => {
      rememberReactionRejection(token, error);
      if (reactionErrorCode(error) === 'premium_required') {
        setPremiumDenied(true);
        void premium?.refresh().catch(() => undefined);
      }
    },
  };
}
