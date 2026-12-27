/**
 * What a board shows, kept for as long as something on the page follows it: read once, then read
 * again when an event of the user channel concerns the conversation or one of its workers, when
 * the page comes back into sight and when events were lost.
 *
 * It also says which of the boards in the replies of one conversation is drawn in full: the first
 * that was mounted, until it leaves the page.
 */
import { subscribeUserEvents } from "@prismshadow/penguin-web-plugin";
import type { WorkerView } from "../types";
import { getWorkers } from "./api";

/** Events come in bursts (a Session starts, gets its title, its state changes). */
const SETTLE_MS = 250;

export interface BoardSnapshot {
  workers: readonly WorkerView[] | undefined;
  stale: boolean;
  /** The board drawn in full. */
  first: symbol | undefined;
}

export class BoardStore {
  private snapshot: BoardSnapshot = { workers: undefined, stale: false, first: undefined };
  private readonly listeners = new Set<() => void>();
  private boards: symbol[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The reading under way; an answer that a later one overtook is dropped. */
  private reading = 0;
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly sessionId: string,
    private readonly ids: readonly string[] | undefined,
    /** Told when somebody starts to follow it, and when nobody does any more. */
    private readonly onUse: (used: boolean) => void,
  ) {}

  readonly get = (): BoardSnapshot => this.snapshot;

  /** Reads for this listener, until the function is called. */
  readonly follow = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.unsubscribe === undefined) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.end();
    };
  };

  /** As `follow`, for one board in a reply; the function takes it off the page. */
  readonly join = (board: symbol, listener: () => void): (() => void) => {
    const leave = this.follow(listener);
    this.boards = [...this.boards, board];
    this.set({ first: this.boards[0] });
    return () => {
      this.boards = this.boards.filter((each) => each !== board);
      this.set({ first: this.boards[0] });
      leave();
    };
  };

  readonly read = async (): Promise<void> => {
    const mine = ++this.reading;
    try {
      const { workers } = await getWorkers(this.sessionId, this.ids?.join(","));
      if (mine === this.reading) this.set({ workers, stale: false });
    } catch {
      if (mine === this.reading) this.set({ stale: true });
    }
  };

  private start(): void {
    this.onUse(true);
    const off = subscribeUserEvents((event) => {
      const inner = (event.type === "machine_event" ? event.event : event) as
        { type: string; sessionId?: string } | undefined;
      if (inner === undefined) return;
      if (inner.type === "resync_required" || this.concerns(inner.sessionId)) this.readSoon();
    });
    const seen = () => {
      if (document.visibilityState === "visible") this.readSoon();
    };
    document.addEventListener("visibilitychange", seen);
    this.unsubscribe = () => {
      off();
      document.removeEventListener("visibilitychange", seen);
    };
    void this.read();
  }

  private end(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.onUse(false);
  }

  private concerns(id: string | undefined): boolean {
    return (
      id !== undefined &&
      (id === this.sessionId || (this.snapshot.workers ?? []).some((worker) => worker.id === id))
    );
  }

  /** Not put off by further events, so a busy worker does not keep the board waiting. */
  private readSoon(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.read();
    }, SETTLE_MS);
  }

  private set(change: Partial<BoardSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of [...this.listeners]) listener();
  }
}

const stores = new Map<string, BoardStore>();

/** The one store of a conversation's board, or of a board of Sessions named by id. */
export function boardStore(sessionId: string, ids?: readonly string[]): BoardStore {
  const key = [sessionId, ...(ids ?? [])].join(" ");
  const known = stores.get(key);
  if (known !== undefined) return known;
  const store: BoardStore = new BoardStore(sessionId, ids, (used) => {
    // One that comes back into use after a while is the one again, unless another took its place.
    if (used) stores.set(key, stores.get(key) ?? store);
    else if (stores.get(key) === store) stores.delete(key);
  });
  stores.set(key, store);
  return store;
}
