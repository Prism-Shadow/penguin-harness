// The questions as the server keeps them, and the open one's answer while it is written.
import { useCallback, useEffect, useRef, useState } from "react";
import { draftOf, emptyLive, foldLive, type LiveRecord, type LiveView } from "./live.js";
import type { Strings } from "./strings.js";

export interface Message {
  role: "user" | "assistant";
  text: string;
  at: string;
}
export type Status = "open" | "running" | "answered" | "failed" | "resolved";
export interface Ticket {
  id: string;
  title: string;
  status: Status;
  sessionId: string;
  messages: Message[];
  error: string | null;
  stopped?: boolean;
  unread?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Reader {
  on(event: "event", listener: (event: { record: LiveRecord }) => void): void;
  on(event: "reset" | "error", listener: () => void): void;
  close(): void;
}
interface PageSdk {
  followSession(sessionId: string, options: { tailLimit: number }): Reader;
  abortSession(sessionId: string): Promise<boolean>;
}

// The page SDK the server serves beside this workbench; an older server has none, and then the
// page polls. Imported only when a question is followed, by a name in a variable so that no tool
// tries to resolve the file ahead of time.
const SDK_URL: string = "../sdk/workbench.js";
let sdkLoad: Promise<PageSdk | null> | null = null;
let withoutSdk = false;
const loadSdk = () =>
  (sdkLoad ??= import(SDK_URL).then(
    (module) => module as PageSdk,
    () => {
      withoutSdk = true;
      return null;
    },
  ));

// The open question is followed live and refreshes the page the moment its task ends, so the
// list can be polled slowly; without the page SDK it is polled at the old pace.
const POLL_MS = 5000;
const FALLBACK_POLL_MS = 2500;
// The answer is saved a moment after the task ends: look again a few times before giving up.
const SETTLE_RETRY_MS = [0, 400, 1200, 2500];

/** An error whose message is a sentence for the person; any other's is for the console. */
class Told extends Error {}

export function toldBy(error: unknown, copy: Strings): string {
  if (error instanceof Told) return error.message;
  console.error(error);
  return copy.error;
}

async function api<T>(copy: Strings, route: string, body?: object): Promise<T> {
  const response = await fetch(
    "../api" + route,
    body && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  let data;
  try {
    data = JSON.parse(await response.text());
  } catch {
    throw new Told(copy.connectionError(response.status));
  }
  if (!response.ok) throw new Told(data.error?.message || data.error || copy.error);
  return data as T;
}

export interface Tickets {
  /** Null until they have been read once. */
  tickets: Ticket[] | null;
  /** Why the last read failed. */
  unread: string | null;
  /** A change is on its way. */
  busy: boolean;
  refresh: () => Promise<Ticket[] | null>;
  /** Sends a change and takes its answer in; throws what went wrong. Null while another is on its way. */
  send: (route: string, body: object) => Promise<Ticket | null>;
  /** The question's answer was opened. Holds nothing up: no press waits for it. */
  seen: (id: string) => void;
}

export function useTickets(copy: Strings): Tickets {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const words = useRef(copy);
  words.current = copy;
  const sending = useRef(false);
  // A read that began before a change, or before a newer read, says nothing any more.
  const version = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++version.current;
    try {
      const read = await api<{ tickets: Ticket[] }>(words.current, "/tickets");
      if (mine !== version.current) return null;
      setTickets((now) =>
        JSON.stringify(now) === JSON.stringify(read.tickets) ? now : read.tickets,
      );
      setUnread(null);
      return read.tickets;
    } catch (error) {
      if (mine === version.current) setUnread(toldBy(error, words.current));
      return null;
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden && !sending.current) await refresh();
      timer = setTimeout(poll, withoutSdk ? FALLBACK_POLL_MS : POLL_MS);
    };
    void poll();
    return () => clearTimeout(timer);
  }, [refresh]);

  const send = useCallback(async (route: string, body: object) => {
    if (sending.current) return null;
    sending.current = true;
    version.current++;
    setBusy(true);
    try {
      const ticket = await api<Ticket>(words.current, route, body);
      setTickets((now) =>
        now?.some(({ id }) => id === ticket.id)
          ? now.map((other) => (other.id === ticket.id ? ticket : other))
          : [ticket, ...(now ?? [])],
      );
      return ticket;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, []);

  const seen = useCallback((id: string) => {
    setTickets((now) => now && now.map((one) => (one.id === id ? { ...one, unread: false } : one)));
    // Should this fail, the next read says so: the row calls it new once more.
    api(words.current, "/tickets/" + id, { action: "read" }).catch(console.error);
  }, []);

  return { tickets, unread, busy, refresh, send, seen };
}

const useShown = () => {
  const [shown, setShown] = useState(!document.hidden);
  useEffect(() => {
    const change = () => setShown(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  return shown;
};

export interface Live {
  activity: LiveView["activity"];
  draft: string;
  /** Null where the server can't stop a question. */
  stop: (() => Promise<boolean>) | null;
}

/** Follows a question while it is researched and the page is shown; everything else is polling. */
export function useLive(ticket: Ticket, refresh: Tickets["refresh"]): Live {
  const { id, sessionId } = ticket;
  const following = useShown() && ticket.status === "running";
  const [view, setView] = useState(emptyLive);
  const [sdk, setSdk] = useState<PageSdk | null>(null);

  useEffect(() => {
    if (!following) return;
    let current = true;
    let reader: Reader | null = null;
    let live = emptyLive();
    let queued = false;
    const show = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (current) setView(live);
      });
    };
    // The task ended: show the answer now instead of at the next poll.
    const settle = async () => {
      for (const wait of SETTLE_RETRY_MS) {
        if (wait) await new Promise((done) => setTimeout(done, wait));
        if (!current || live.running) return;
        const read = await refresh();
        if (read && read.find((item) => item.id === id)?.status !== "running") return;
      }
    };
    setView(live);
    void loadSdk().then((loaded) => {
      if (!current || !loaded) return;
      setSdk(loaded);
      try {
        // The latest task is enough: it holds the Request being written.
        reader = loaded.followSession(sessionId, { tailLimit: 1 });
        reader.on("event", ({ record }) => {
          live = foldLive(live, record);
          if (!record.origin?.length && record.payload?.type === "task_end") void settle();
          show();
        });
        reader.on("reset", () => {
          live = emptyLive();
          show();
        });
        // Refused for good (the conversation is gone): polling carries on.
        reader.on("error", () => undefined);
      } catch {
        // Polling carries on.
      }
    });
    return () => {
      current = false;
      reader?.close();
    };
  }, [following, id, sessionId, refresh]);

  return {
    activity: view.running === false ? null : view.activity,
    draft: draftOf(view),
    stop: sdk && (() => sdk.abortSession(sessionId)),
  };
}
