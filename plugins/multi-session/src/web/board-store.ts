/**
 * What a board shows, kept for as long as something on the page shows it: read once, then read
 * again when an event of the user channel concerns the conversation or one of its workers, when
 * the page comes back into sight and when events were lost.
 *
 * It also says which of the boards of one conversation is drawn in full: the first that was
 * mounted, until it leaves the page.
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
    private readonly onEmpty: () => void,
  ) {}

  readonly get = (): BoardSnapshot => this.snapshot;

  /** One board on the page; the function takes it off. */
  readonly join = (board: symbol, listener: () => void): (() => void) => {
    this.boards = [...this.boards, board];
    this.listeners.add(listener);
    if (this.unsubscribe === undefined) this.start();
    this.set({ first: this.boards[0] });
    return () => {
      this.boards = this.boards.filter((each) => each !== board);
      this.listeners.delete(listener);
      if (this.boards.length > 0) this.set({ first: this.boards[0] });
      else this.end();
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
    this.onEmpty();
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
  let store = stores.get(key);
  if (store === undefined) {
    const made: BoardStore = new BoardStore(sessionId, ids, () => {
      if (stores.get(key) === made) stores.delete(key);
    });
    store = made;
    stores.set(key, store);
  }
  return store;
}
