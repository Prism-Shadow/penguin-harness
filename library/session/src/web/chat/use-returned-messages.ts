/**
 * Messages no run delivered, on their way back into the message box: what a stopped run or a server
 * that ended left behind (`returnedSteering`).
 *
 * The server keeps such a message until the composer holds it. The composer reads it first, puts
 * its words into the box and into the stored draft in one step, and only then has the server let
 * it go. A page that closes in between finds the message offered again, and by the id in the draft
 * it knows that the words are there already. A request that did not get through is repeated the next
 * time the server offers the message.
 */
import { useCallback, useMemo, useRef } from "react";
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { api, ApiError, toastApiError } from "@prismshadow/penguin-web/internal";
import type { useSessionDraft } from "./use-session-draft";

export interface ReturnedMessages {
  /**
   * What it says, left where it is; null when it is not to be had (gone, or another person's), and
   * "later" when this time it could not be read.
   */
  read: (id: string) => Promise<RecalledMessageResponse | "later" | null>;
  /** Whether the stored draft has its words. */
  isInDraft: (id: string) => boolean;
  /** Writes the draft, with the message in it, at once. */
  putInDraft: (id: string, text: string) => void;
  /** The server need not keep it any longer; false when it did not hear that. */
  letGo: (id: string) => Promise<boolean>;
}

/** How long after a request that did not get through it is repeated, when no event comes before. */
export const ASK_AGAIN_MS = 60_000;

type Draft = Pick<ReturnType<typeof useSessionDraft>, "tookBack" | "takeBack" | "confirmTaken">;

const has = (e: unknown, status: number) => e instanceof ApiError && e.status === status;

export function useReturnedMessages(sessionId: string | null, draft: Draft): ReturnedMessages {
  const { tookBack, takeBack, confirmTaken } = draft;
  /** Those whose fault has been shown: it is not shown again with each attempt. */
  const told = useRef(new Set<string>());
  const read = useCallback(
    async (id: string) => {
      if (sessionId === null) return null;
      try {
        return await api.readReturned(sessionId, id).catch((e: unknown) => {
          // A server from before this: there a message comes with the request that removes it.
          if (has(e, 404)) return api.recallSteer(sessionId, id);
          throw e;
        });
      } catch (e) {
        if (has(e, 409) || has(e, 404)) return null;
        if (!told.current.has(id)) toastApiError(e);
        told.current.add(id);
        return "later";
      }
    },
    [sessionId],
  );
  const letGo = useCallback(
    async (id: string) => {
      if (sessionId === null) return true;
      try {
        await api.dropReturned(sessionId, id);
      } catch (e) {
        if (!has(e, 409) && !has(e, 404)) return false;
      }
      confirmTaken(id);
      return true;
    },
    [sessionId, confirmTaken],
  );
  return useMemo(
    () => ({ read, isInDraft: tookBack, putInDraft: takeBack, letGo }),
    [read, tookBack, takeBack, letGo],
  );
}

/**
 * Runs `take` while no other window of this browser takes the same message. Where the browser has
 * no locks (a page served over plain http), at once.
 */
export async function inOneWindow(id: string, take: () => Promise<void>): Promise<void> {
  const locks = (navigator as { locks?: LockManager }).locks;
  if (locks === undefined) await take();
  else await locks.request(`take back ${id}`, take);
}
