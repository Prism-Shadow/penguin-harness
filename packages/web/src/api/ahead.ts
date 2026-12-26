/**
 * Streams opened before their reader is there (openVisitAhead in sse.ts is the one use).
 *
 * What such a stream says is held in order. A reader that then subscribes to the same path is
 * given that stream instead of a new one: first everything held, then what comes, so a record
 * that arrived in between is neither missed nor asked for again. A stream nobody took is closed
 * by whoever opened it, and what it said goes with it.
 *
 * What a read with an end said is handed on for `FRESH_MS` only: another program may write to what
 * was read, and nothing tells the page. A read that failed is not handed on at all, nor is a
 * stream that was answered with an error.
 */
import { apiSocket } from "./socket";
import type { StreamOptions } from "./socket";
import type { StreamConnection, StreamHandlers } from "./sse";

/** How old the answer of a read that ended may be, counted from the asking. */
export const FRESH_MS = 2_000;

type Said = (reader: StreamHandlers) => void;

interface AheadStream {
  conn: StreamConnection | null;
  held: Said[];
  reader: StreamHandlers | null;
  /** The read ended: the stream is closed and only what it said is left. */
  over: boolean;
  /** When it was asked for, or last held on to. */
  since: number;
  /** Whose stream it is (ApiSocket.generation): never handed on across a sign-in or sign-out. */
  generation: number;
}

export interface AheadConnection extends StreamConnection {
  /** Whether a reader who comes now is given the stream: nobody took it, and it is not too old. */
  waiting: () => boolean;
  /** The reader is on the way: the answer's age counts from now. */
  hold: () => void;
}

/** The streams nobody has taken yet, by path. */
const ahead = new Map<string, AheadStream>();

const fresh = (stream: AheadStream): boolean =>
  !stream.over || performance.now() - stream.since <= FRESH_MS;

/**
 * Opens a stream for a reader to come. `last` names the event a read with an end closes with: the
 * stream is closed on it, since the socket re-issues any stream the server ends. The event `error`
 * says that such a read failed.
 */
export function openAhead(
  path: string,
  options: StreamOptions = {},
  last?: string,
): AheadConnection {
  const stream: AheadStream = {
    conn: null,
    held: [],
    reader: null,
    over: false,
    since: performance.now(),
    generation: apiSocket.generation,
  };
  const say = (said: Said): void => {
    if (stream.reader !== null) said(stream.reader);
    else stream.held.push(said);
  };
  const end = (): void => {
    stream.over = true;
    stream.conn?.close();
  };
  const mine = (): boolean => ahead.get(path) === stream;
  /** Whoever comes asks for itself, and hears it first-hand. */
  const giveUp = (): void => {
    if (mine()) ahead.delete(path);
  };
  ahead.get(path)?.conn?.close();
  ahead.set(path, stream);
  const conn = apiSocket.stream(
    path,
    {
      onRecord: (msg, id) => say((reader) => reader.onRecord(msg, id)),
      onServerEvent: (event, id) => say((reader) => reader.onServerEvent(event, id)),
      onEvent: (name, data, id) => {
        say((reader) => reader.onEvent?.(name, data, id));
        if (last === undefined || stream.reader !== null) return;
        if (name === last || name === "error") end();
        if (name === "error") giveUp();
      },
      onOpen: () => say((reader) => reader.onOpen?.()),
      onRefused: (refusal) => {
        if (stream.reader !== null) return stream.reader.onRefused?.(refusal);
        end();
        giveUp();
      },
      onError: (closed) => {
        say((reader) => reader.onError?.(closed));
        if (closed) giveUp();
      },
    },
    options,
  );
  stream.conn = conn;
  if (stream.over) conn.close();
  return {
    waiting: () => mine() && fresh(stream),
    hold: () => void (stream.since = performance.now()),
    close: () => {
      if (!mine()) return;
      ahead.delete(path);
      conn.close();
    },
  };
}

/** Hands a stream opened ahead for `path` to its reader; null when there is none to hand on. */
export function takeAhead(path: string, reader: StreamHandlers): StreamConnection | null {
  const stream = ahead.get(path);
  if (stream === undefined) return null;
  ahead.delete(path);
  if (stream.generation !== apiSocket.generation || !fresh(stream)) {
    stream.conn?.close();
    return null;
  }
  let closed = false;
  // Not before the caller holds its connection, as with a stream it opens itself. No frame can
  // come in between: a frame is a task of its own.
  queueMicrotask(() => {
    const held = stream.held;
    stream.held = [];
    for (const said of held) {
      if (closed) return;
      said(reader);
    }
    stream.reader = reader;
  });
  return {
    close: () => {
      closed = true;
      stream.conn?.close();
    },
  };
}
