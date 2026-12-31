/**
 * Messages no run delivered, on their way back into the message box: what a stopped run or a server
 * that ended left behind (`returnedSteering`).
 *
 * The server keeps each until the composer has it. The composer reads them, puts their words into
 * its box and its stored draft, writes down that it has them, and only then has the server drop
 * them. A page that closes in between finds them offered again, and by the ids it wrote down it
 * knows, as does any other window of this browser, that the words are there already.
 */
import { useEffect, useReducer, useState } from "react";
import type {
  PendingSteeringInfo,
  RecalledMessageResponse,
  ReturnedMessagesResponse,
} from "@prismshadow/penguin-server/api";
import { api, ApiError } from "@prismshadow/penguin-web/internal";

/** After a failure, or while another page has them: the server gives them to one page a minute. */
const ASK_AGAIN_MS = 61_000;

const TAKEN_KEY = "penguin.takenBack";
/** Stands in for the stored list where site data is blocked. */
let unstored: string[] = [];

/** The messages this browser has in a box, by id, until the server has dropped them. */
function takenIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TAKEN_KEY) ?? "[]") as string[];
  } catch {
    return unstored;
  }
}

function storeTaken(ids: string[]): void {
  try {
    localStorage.setItem(TAKEN_KEY, JSON.stringify(ids));
  } catch {
    unstored = ids;
  }
}

const refusedWith = (e: unknown, status: number) => e instanceof ApiError && e.status === status;

/** Has the server drop a message; one that it doesn't have any more is dropped too. */
async function drop(sessionId: string, id: string): Promise<void> {
  await api.recallSteer(sessionId, id).catch((e: unknown) => {
    if (!refusedWith(e, 409) && !refusedWith(e, 404)) throw e;
  });
  storeTaken(takenIds().filter((taken) => taken !== id));
}

async function read(sessionId: string, ids: string[]): Promise<ReturnedMessagesResponse> {
  try {
    return await api.returnedMessages(sessionId);
  } catch (e) {
    if (!refusedWith(e, 404)) throw e;
    // A server from before this: there a message comes with the request that drops it.
    const recall = async (id: string) => ({ id, ...(await api.recallSteer(sessionId, id)) });
    return { messages: await Promise.all(ids.map(recall)) };
  }
}

/** Several messages as one, in their order: they go into the box in one step. */
function joined(messages: readonly RecalledMessageResponse[]): RecalledMessageResponse {
  return {
    text: messages.flatMap((m) => m.text || []).join("\n"),
    images: messages.flatMap((m) => m.images),
    audio: messages.flatMap((m) => m.audio ?? []),
    files: messages.flatMap((m) => m.files),
  };
}

export function useReturnedMessages(
  sessionId: string | undefined,
  returned: readonly PendingSteeringInfo[],
  /** Nothing is on its way out of the box: words put over that would make it another message. */
  free: boolean,
  /** Puts it ahead of what is typed, and stores the draft at once. */
  putInBox: (message: RecalledMessageResponse) => void,
): void {
  const [arrived, setArrived] = useState<ReturnedMessagesResponse["messages"]>([]);
  const [round, askAgain] = useReducer((n: number) => n + 1, 0);
  const offered = returned.map((message) => message.id).join();
  useEffect(() => {
    if (!sessionId || offered === "") return;
    let timer: number | undefined;
    let ended = false;
    const askLater = () => {
      if (!ended) timer = window.setTimeout(askAgain, ASK_AGAIN_MS);
    };
    const ask = async () => {
      const taken = takenIds();
      const [here, there] = [offered.split(","), arrived.map((message) => message.id)];
      await Promise.all(here.filter((id) => taken.includes(id)).map((id) => drop(sessionId, id)));
      const wanted = here.filter((id) => !taken.includes(id) && !there.includes(id));
      if (wanted.length === 0) return;
      const { messages, later } = await read(sessionId, wanted);
      if (messages.length > 0) setArrived((before) => [...before, ...messages]);
      if (later) askLater();
    };
    void ask().catch(askLater);
    return () => {
      ended = true;
      window.clearTimeout(timer);
    };
  }, [sessionId, offered, arrived, round]);
  useEffect(() => {
    if (arrived.length === 0 || !free) return;
    const taken = takenIds();
    const fresh = arrived.filter((message) => !taken.includes(message.id));
    if (fresh.length > 0) putInBox(joined(fresh));
    storeTaken([...taken, ...fresh.map((message) => message.id)]);
    setArrived([]);
  }, [arrived, free, putInBox]);
}
