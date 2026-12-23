/**
 * Messages no run delivered, on their way back into the message box: what a stopped run or a server
 * that ended left behind (`returnedSteering`).
 *
 * The server keeps such a message until the composer holds it. The composer reads it first, puts
 * its words into the box and into the stored draft in one step, and only then has the server let
 * it go. A page that closes in between finds the message offered again, and by the id in the draft
 * it knows that the words are there already. A request that did not get through is repeated the next
 * time the server offers the message.
 *
 * A page whose draft is not stored has only its box. The message stays on the server until it has been
 * sent from there, and the page goes on taking it, so that no other page does.
 *
 * A person may have the conversation open on several devices, and in several windows of one browser.
 * The server lets one browser at a time take a message, and the browser one window at a time. The
 * others ask again later, in case that one went away.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { api, ApiError, randomHex, toastApiError } from "@prismshadow/penguin-web/internal";
import type { useSessionDraft } from "./use-session-draft";

export interface ReturnedMessages {
  /**
   * What it says, left where it is; null when it is not to be had (gone, or another person's), and
   * "taken" while another page is taking it. "soon" when it could not be read for the first time,
   * "later" when that has happened before.
   */
  read: (id: string) => Promise<RecalledMessageResponse | "taken" | "soon" | "later" | null>;
  /** Where its words are: in the draft, sent with it since, or neither. */
  whereIs: (id: string) => "here" | "sent" | null;
  /** Writes the draft, with the message in it, at once. */
  putInDraft: (id: string, text: string) => void;
  /** The server need not keep it any longer; false when it did not hear that, or still must. */
  letGo: (id: string) => Promise<boolean>;
  /**
   * Runs `take` while no other window of this browser is at the same message; false when one is. A
   * message that only this page's box has keeps the other windows off it for as long as that is so.
   */
  alone: (id: string, take: () => Promise<void>) => Promise<boolean>;
}

/**
 * How long after a request that did not get through it is repeated, when no event comes before. The
 * server keeps a message for the page that takes it for three times as long.
 */
export const ASK_AGAIN_MS = 60_000;

/** The same after the first request for a message that did not get through. */
export const ASK_SOON_MS = 3_000;

type Draft = Pick<
  ReturnType<typeof useSessionDraft>,
  "whereIs" | "holds" | "isStored" | "takeBack" | "confirmTaken"
>;

const NAME_KEY = "penguin.takesBackAs";

const has = (e: unknown, status: number) => e instanceof ApiError && e.status === status;

/** Absent on a page served over plain http. */
const locksOf = () => (navigator as { locks?: LockManager }).locks;

/**
 * The name this page takes messages under, the same after a reload. Where the browser has locks they
 * tell its windows apart, and all of them have one name: what one of them leaves, the next one takes at
 * once. Elsewhere each tab has its own, and in a tab that shows the conversation twice, so has the page
 * that does not store its draft.
 */
let name = "";
function takerName(isStored: boolean): string {
  const locked = locksOf() !== undefined;
  try {
    const storage = locked ? localStorage : sessionStorage;
    name = storage.getItem(NAME_KEY) ?? (name || randomHex(16));
    storage.setItem(NAME_KEY, name);
  } catch {
    // Site data is blocked: the name lasts as long as the page.
    name ||= randomHex(16);
  }
  return locked || isStored ? name : `${name}-unstored`;
}

export function useReturnedMessages(
  sessionId: string | null,
  draft: Draft,
  /** Told of each message that needs no other keeping here: the box has it, or it is another person's. */
  onSettled?: (id: string) => void,
): ReturnedMessages {
  const { whereIs, holds, isStored, takeBack, confirmTaken } = draft;
  const storedRef = useRef(isStored);
  storedRef.current = isStored;
  /** Those that could not be read. One fault is shown for all of them, and not with each attempt. */
  const unread = useRef(new Set<string>());
  const read = useCallback(
    async (id: string) => {
      if (sessionId === null) return null;
      try {
        const taker = takerName(storedRef.current);
        const message = await api.readReturned(sessionId, id, taker).catch((e: unknown) => {
          // A server from before this: there a message comes with the request that removes it.
          if (has(e, 404)) return api.recallSteer(sessionId, id);
          throw e;
        });
        unread.current.delete(id);
        return message;
      } catch (e) {
        if (has(e, 409) && (e as ApiError).code === "being_taken") return "taken";
        if (has(e, 409)) onSettled?.(id);
        if (has(e, 409) || has(e, 404)) {
          unread.current.delete(id);
          return null;
        }
        if (unread.current.has(id)) return "later";
        if (unread.current.size === 0) toastApiError(e);
        unread.current.add(id);
        return "soon";
      }
    },
    [sessionId, onSettled],
  );
  const putInDraft = useCallback(
    (id: string, text: string) => {
      takeBack(id, text);
      onSettled?.(id);
    },
    [takeBack, onSettled],
  );
  const onlyInBox = useCallback(
    (id: string) => whereIs(id) === "here" && !holds(id),
    [whereIs, holds],
  );
  /** Those of which this page has the lock, each with what gives it up. */
  const locked = useRef(new Map<string, () => void>());
  useEffect(
    () => () => {
      const all = locked.current;
      locked.current = new Map();
      all.forEach((unlock) => unlock());
    },
    [sessionId],
  );
  const letGo = useCallback(
    async (id: string) => {
      if (sessionId === null) return true;
      onSettled?.(id);
      if (onlyInBox(id)) {
        await api.readReturned(sessionId, id, takerName(storedRef.current)).catch(() => {});
        return false;
      }
      try {
        await api.dropReturned(sessionId, id);
      } catch (e) {
        if (!has(e, 409) && !has(e, 404)) return false;
      }
      confirmTaken(id);
      locked.current.get(id)?.();
      return true;
    },
    [sessionId, onlyInBox, confirmTaken, onSettled],
  );
  const alone = useCallback(
    async (id: string, take: () => Promise<void>) => {
      const locks = locksOf();
      const ours = locked.current;
      if (locks === undefined || ours.has(id)) {
        await take();
        return true;
      }
      return new Promise<boolean>((resolve, reject) => {
        const work = async (lock: Lock | null) => {
          if (lock === null) return resolve(false);
          await take();
          resolve(true);
          if (locked.current !== ours || !onlyInBox(id)) return;
          await new Promise<void>((unlock) => ours.set(id, unlock));
          ours.delete(id);
        };
        locks.request(`take back ${id}`, { ifAvailable: true }, work).catch(reject);
      });
    },
    [onlyInBox],
  );
  return useMemo(
    () => ({ read, whereIs, putInDraft, letGo, alone }),
    [read, whereIs, putInDraft, letGo, alone],
  );
}
