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
 * A person may have the conversation open on several devices. The server lets one page at a time take
 * a message, and the others ask again later, in case that page went away.
 */
import { useCallback, useMemo, useRef } from "react";
import type { RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { api, ApiError, randomHex, toastApiError } from "@prismshadow/penguin-web/internal";
import type { useSessionDraft } from "./use-session-draft";

export interface ReturnedMessages {
  /**
   * What it says, left where it is; null when it is not to be had (gone, or another person's), and
   * "later" when this time it could not be read, or another page is taking it.
   */
  read: (id: string) => Promise<RecalledMessageResponse | "later" | null>;
  /** Where its words are: in the draft, sent with it since, or neither. */
  whereIs: (id: string) => "here" | "sent" | null;
  /** Writes the draft, with the message in it, at once. */
  putInDraft: (id: string, text: string) => void;
  /** The server need not keep it any longer; false when it did not hear that, or still must. */
  letGo: (id: string) => Promise<boolean>;
}

/**
 * How long after a request that did not get through it is repeated, when no event comes before. The
 * server keeps a message for the page that takes it for three times as long.
 */
export const ASK_AGAIN_MS = 60_000;

type Draft = Pick<
  ReturnType<typeof useSessionDraft>,
  "whereIs" | "holds" | "isStored" | "takeBack" | "confirmTaken"
>;

const TAB_KEY = "penguin.tab";

const has = (e: unknown, status: number) => e instanceof ApiError && e.status === status;

/** The name this tab takes messages under. It is the same after a reload. */
let tab = "";
function tabName(): string {
  try {
    tab ||= sessionStorage.getItem(TAB_KEY) ?? "";
    tab ||= randomHex(16);
    sessionStorage.setItem(TAB_KEY, tab);
  } catch {
    // Site data is blocked: the name lasts as long as the page.
  }
  return tab;
}

export function useReturnedMessages(
  sessionId: string | null,
  draft: Draft,
  /** Told of each message that needs no other keeping here: the box has it, or it is another person's. */
  onSettled?: (id: string) => void,
): ReturnedMessages {
  const { whereIs, holds, isStored, takeBack, confirmTaken } = draft;
  // One window can show the conversation twice, in a page that stores its draft and one that doesn't.
  const page = () => (isStored ? tabName() : `${tabName()}-unstored`);
  const pageRef = useRef(page);
  pageRef.current = page;
  /** Those whose fault has been shown: it is not shown again with each attempt. */
  const told = useRef(new Set<string>());
  const read = useCallback(
    async (id: string) => {
      if (sessionId === null) return null;
      try {
        return await api.readReturned(sessionId, id, pageRef.current()).catch((e: unknown) => {
          // A server from before this: there a message comes with the request that removes it.
          if (has(e, 404)) return api.recallSteer(sessionId, id);
          throw e;
        });
      } catch (e) {
        if (has(e, 409) && (e as ApiError).code === "being_taken") return "later";
        if (has(e, 409)) onSettled?.(id);
        if (has(e, 409) || has(e, 404)) return null;
        if (!told.current.has(id)) toastApiError(e);
        told.current.add(id);
        return "later";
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
  const letGo = useCallback(
    async (id: string) => {
      if (sessionId === null) return true;
      onSettled?.(id);
      if (whereIs(id) === "here" && !holds(id)) {
        await api.readReturned(sessionId, id, pageRef.current()).catch(() => {});
        return false;
      }
      try {
        await api.dropReturned(sessionId, id);
      } catch (e) {
        if (!has(e, 409) && !has(e, 404)) return false;
      }
      confirmTaken(id);
      return true;
    },
    [sessionId, whereIs, holds, confirmTaken, onSettled],
  );
  return useMemo(() => ({ read, whereIs, putInDraft, letGo }), [read, whereIs, putInDraft, letGo]);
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
