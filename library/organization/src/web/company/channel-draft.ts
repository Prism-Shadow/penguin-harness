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
import { useCallback, useEffect, useMemo } from "react";
import {
  BoxDraft,
  leaveDraft,
  messageOut,
  randomHex,
  useAuth,
  watchCached,
  type Leaving,
  type OutsideWords,
  type ShowText,
} from "@prismshadow/penguin-web/internal";
import {
  afterEdit,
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
  { id, text = "" }: Pick<DraftCache, "id" | "text">,
  storage?: DraftStorage,
): void {
  if (text === "") clearDraft(key, storage);
  else saveDraft(key, { ...(id === undefined ? {} : { id }), text }, storage);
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
  /** The text of the box goes out as a message. */
  leave: () => Leaving | null;
  /** Drops the draft after a successful send. */
  discard: () => void;
  /** What other devices and windows write into this draft, for the box on screen. */
  outside: OutsideWords;
} {
  // No user (should not happen under RequireAuth) disables the cache: never an account-less key.
  const userId = useAuth().user?.userId ?? null;
  const key = userId === null ? null : channelDraftKey(userId, projectId, orgId, channelId);
  // Of one channel, whole: what a message to it ends with can come when another one is on screen.
  const own = useMemo(() => {
    const cached = key === null ? {} : loadDraft(key);
    const initial = cached.text ?? "";
    const write = (draft: Pick<DraftCache, "id" | "text">) => storeChannelDraft(key!, draft);
    return {
      initial,
      /** Names the draft: a message goes with the one it was written in. */
      id: cached.id ?? randomHex(16),
      text: initial,
      timer: null as number | null,
      show: null as ShowText | null,
      box:
        key === null
          ? null
          : new BoxDraft(
              { read: () => storedDraft(key), write },
              { ...(cached.id === undefined ? {} : { id: cached.id }), text: initial },
            ),
    };
  }, [key]);

  const cancelPending = useCallback(() => {
    if (own.timer !== null) window.clearTimeout(own.timer);
    own.timer = null;
  }, [own]);
  const persistNow = useCallback(() => {
    cancelPending();
    const show: ShowText = (text, place) => own.show?.(text, place) === true;
    const both = own.box?.save({ id: own.id, text: own.text }, show);
    if (both) [own.id, own.text] = [both.id ?? own.id, both.text ?? ""];
  }, [cancelPending, own]);

  // Another channel, or leaving: the old channel's pending edit is written.
  useEffect(
    () => () => {
      if (own.timer !== null) persistNow();
    },
    [own, persistNow],
  );

  // The window closes within the debounce: what was typed last is written now.
  useEffect(
    () =>
      onPageLeave(() => {
        if (own.timer !== null) persistNow();
      }),
    [own, persistNow],
  );

  const onTextChange = useCallback(
    (text: string) => {
      own.text = text;
      const out = key === null ? undefined : messageOut(key, own.id);
      own.id = afterEdit({ id: own.id, mark: null, out }, text).id;
      cancelPending();
      own.timer = window.setTimeout(persistNow, SAVE_DEBOUNCE_MS);
    },
    [cancelPending, key, own, persistNow],
  );

  const leave = useCallback(() => {
    if (key === null) return null;
    persistNow();
    return leaveDraft(key, own.text);
  }, [key, own, persistNow]);
  const discard = useCallback(() => {
    [own.id, own.text] = [randomHex(16), ""];
    persistNow();
  }, [own, persistNow]);

  useEffect(() => (key === null ? undefined : watchCached(key, persistNow)), [key, persistNow]);
  const outside = useMemo<OutsideWords>(
    () => ({
      attach: (show) => void (own.show = show),
      retry: () => {
        if (own.box?.isBehind) persistNow();
      },
    }),
    [own, persistNow],
  );

  return { key, initial: own.initial, onTextChange, leave, discard, outside };
}
