/**
 * A channel composer's unsent text, kept across leaving the channel and reloading the page.
 *
 * Cached in localStorage per "user × Project × organization × channel" — the user dimension
 * for the same reason the chat drafts carry it (draft-cache.ts): two accounts on one browser
 * must not read each other's unsent words. The storage helpers are the chat drafts' own; a
 * channel draft is their `text` field and nothing else.
 *
 * Every key is written at once, as in the session composer (use-session-draft.ts), and an emptied
 * box deletes the key rather than leaving a shell per channel.
 */
import { useCallback, useMemo } from "react";
import { useAuth } from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  loadDraft,
  saveDraft,
  type DraftStorage,
} from "@prismshadow/penguin-library-session/web";

export const channelDraftKey = (
  userId: string,
  projectId: string,
  orgId: string,
  channelId: string,
): string => `penguin.channelDraft.${userId}.${projectId}.${orgId}.${channelId}`;

export function loadChannelDraft(key: string, storage?: DraftStorage): string {
  return loadDraft(key, storage).text ?? "";
}

/** Writes the text, or deletes the key when there is nothing left to keep. */
export function storeChannelDraft(key: string, text: string, storage?: DraftStorage): void {
  if (text === "") clearDraft(key, storage);
  else saveDraft(key, { text }, storage);
}

export function useChannelDraft(
  projectId: string,
  orgId: string,
  channelId: string,
): {
  /** Identifies the draft: the composer remounts on it, so it starts from `initial`. */
  key: string | null;
  initial: string;
  onTextChange: (text: string) => void;
  /** Drops the draft after a successful send. */
  discard: () => void;
} {
  // No user (should not happen under RequireAuth) disables the cache: never an account-less key.
  const userId = useAuth().user?.userId ?? null;
  const key = userId === null ? null : channelDraftKey(userId, projectId, orgId, channelId);
  const initial = useMemo(() => (key === null ? "" : loadChannelDraft(key)), [key]);

  const onTextChange = useCallback(
    (text: string) => {
      if (key !== null) storeChannelDraft(key, text);
    },
    [key],
  );

  const discard = useCallback(() => {
    if (key !== null) clearDraft(key);
  }, [key]);

  return { key, initial, onTextChange, discard };
}
