/**
 * Whose turn it is to read history: a conversation on the screen reads at once, and those left
 * while they loaded wait until it has, then read one at a time, the one left last first.
 *
 * The server answers in the order it is asked, so whatever is read behind would hold up the
 * conversation in front. A read that has to wait is closed and asked anew in its turn: the server
 * builds its window afresh, and the reader drops what it had of the old one (history-read.ts).
 */
import type { openHistoryStream } from "@prismshadow/penguin-web/internal";

type Open = (
  query: Parameters<typeof openHistoryStream>[1],
  handlers: Parameters<typeof openHistoryStream>[2],
) => ReturnType<typeof openHistoryStream>;

interface Read {
  turns: HistoryTurns;
  /** What the conversation needs to be shown, not an older window. */
  first: boolean;
  start: () => void;
  /** Closes the stream; `start` asks anew. */
  stop: () => void;
  running: boolean;
  /** Its window has begun to arrive: letting it end costs less than asking anew. */
  arriving: boolean;
}

export interface HistoryTurns {
  open: Open;
  /** The conversation is on the screen, or has been left. */
  setFront: (front: boolean) => void;
  /** Counts up with each conversation left; `null` in front. */
  readonly left: number | null;
}

/** The reads whose window is still to come. */
const reads = new Set<Read>();
let leaves = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function pass(): void {
  timer = null;
  const behind = [...reads].filter((read) => read.turns.left !== null);
  if (behind.length < reads.size) {
    for (const read of behind) if (read.running && !read.arriving) read.stop();
  } else if (!behind.some((read) => read.running)) {
    behind
      .sort((a, b) => Number(b.first) - Number(a.first) || b.turns.left! - a.turns.left!)[0]
      ?.start();
  }
}

/** After what is under way: a conversation that has its first window asks for the next one. */
function passSoon(): void {
  timer ??= setTimeout(pass, 0);
}

/** The reads of one conversation, `open` as they are asked for. */
export function createHistoryTurns(open: Open): HistoryTurns {
  let left: number | null = null;
  const turns: HistoryTurns = {
    get left() {
      return left;
    },
    setFront: (front) => {
      left = front ? null : ++leaves;
      if (front) for (const read of reads) if (read.turns === turns && !read.running) read.start();
      passSoon();
    },
    open: (query, handlers) => {
      let conn: ReturnType<Open> | null = null;
      const over = () => {
        if (reads.delete(read)) passSoon();
      };
      const read: Read = {
        turns,
        first: query.kind !== "before",
        running: false,
        arriving: false,
        start: () => {
          read.running = true;
          conn = open(query, {
            ...handlers,
            onPage: (page) => {
              read.arriving = true;
              handlers.onPage?.(page);
            },
            onDone: (windowId) => {
              over();
              handlers.onDone?.(windowId);
            },
            onError: (error) => {
              over();
              handlers.onError(error);
            },
          });
        },
        stop: () => {
          read.running = false;
          conn?.close();
          conn = null;
        },
      };
      reads.add(read);
      if (left === null) read.start();
      passSoon();
      return {
        close: () => {
          over();
          read.stop();
        },
      };
    },
  };
  return turns;
}
