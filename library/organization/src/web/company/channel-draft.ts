/**
 * A channel composer's unsent text, kept across leaving the channel and reloading the page.
 *
 * Cached in localStorage per "user × Project × organization × channel" — the user dimension
 * for the same reason the chat drafts carry it (draft-cache.ts): two accounts on one browser
 * must not read each other's unsent words. The storage helpers are the chat drafts' own; a
 * channel draft is their `text` field and nothing else.
 *
 * The write strategy is the session composer's (use-session-draft.ts): typing is debounced, an
 * edit still waiting for its timer is flushed when the channel changes, the view unmounts or the
 * page itself goes, an emptied box deletes the key rather than leaving a shell per channel, and a successful
 * send cancels the pending write first — otherwise it would put the sent text back. What another
 * device or window writes in the same channel is kept and shown the same way as well.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  BoxDraft,
  useAuth,
  watchDraft,
  type DraftChange,
  type OutsideWords,
  type ShowText,
} from "@prismshadow/penguin-web/internal";
import {
  clearDraft,
  loadDraft,
  onPageLeave,
  saveDraft,
  storedDraft,
  type DraftCache,
  type DraftStorage,
} from "@prismshadow/penguin-library-session/web";

const SAVE_DEBOUNCE_MS = 300;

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
export function storeChannelDraft(
  key: string,
  text: string,
  storage?: DraftStorage,
  v?: DraftCache["v"],
): void {
  if (text === "") clearDraft(key, storage);
  else saveDraft(key, { text, ...(v ? { v } : {}) }, storage);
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
  /** What other devices and windows write into this draft, for the box on screen. */
  outside: OutsideWords;
} {
  // No user (should not happen under RequireAuth) disables the cache: never an account-less key.
  const userId = useAuth().user?.userId ?? null;
  const key = userId === null ? null : channelDraftKey(userId, projectId, orgId, channelId);
  const initial = useMemo(() => (key === null ? "" : loadChannelDraft(key)), [key]);

  const textRef = useRef(initial);
  const timer = useRef<number | null>(null);

  const cancelPending = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const box = useMemo(
    () =>
      key === null
        ? null
        : new BoxDraft<Pick<DraftCache, "text" | "v">>(
            {
              read: () => storedDraft(key),
              write: ({ text = "", v }) => storeChannelDraft(key, text, undefined, v),
            },
            { ...loadDraft(key), text: initial },
          ),
    [key, initial],
  );
  const showRef = useRef<ShowText | null>(null);
  const store = useCallback(
    (gone: DraftChange["gone"], replaced?: string | null) => {
      cancelPending();
      const show: ShowText = (text, place) => showRef.current?.(text, place) === true;
      const both = box?.save({ text: textRef.current }, show, gone, replaced);
      if (both) textRef.current = both.text ?? "";
    },
    [cancelPending, box],
  );
  const persistNow = useCallback(() => store(false), [store]);

  // Another channel, or leaving: the cleanup flushes the old channel's pending edit (its
  // closure still holds the old key), then setup starts from the new channel's draft.
  useEffect(() => {
    textRef.current = initial;
    return () => {
      if (timer.current !== null) persistNow();
    };
  }, [initial, persistNow]);

  // The window closes within the debounce: what was typed last is written now.
  useEffect(
    () =>
      onPageLeave(() => {
        if (timer.current !== null) persistNow();
      }),
    [persistNow],
  );

  const onTextChange = useCallback(
    (text: string) => {
      textRef.current = text;
      // Stored at once: words typed next, before that, would pass for the old ones written anew.
      if (text === "") return persistNow();
      cancelPending();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        persistNow();
      }, SAVE_DEBOUNCE_MS);
    },
    [cancelPending, persistNow],
  );

  const discard = useCallback(() => {
    textRef.current = "";
    persistNow();
  }, [persistNow]);

  useEffect(
    () =>
      key === null
        ? undefined
        : watchDraft(key, ({ from, before, gone }) =>
            store(gone, from === "account" ? before : undefined),
          ),
    [key, store],
  );
  const outside = useMemo<OutsideWords>(
    () => ({
      attach: (show) => void (showRef.current = show),
      retry: () => {
        if (box?.isBehind) persistNow();
      },
    }),
    [box, persistNow],
  );

  return { key, initial, onTextChange, discard, outside };
}
