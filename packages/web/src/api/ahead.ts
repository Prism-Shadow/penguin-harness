/**
 * Streams opened before their reader is there (openVisitAhead in sse.ts is the one use).
 *
 * What such a stream says is held in order. A reader that then subscribes to the same path is
 * given that stream instead of a new one: first everything held, then what comes, so a record
 * that arrived in between is neither missed nor asked for again. A stream nobody took is closed
 * by whoever opened it, and what it said goes with it.
 */
import { apiSocket } from "./socket";
import type { StreamOptions } from "./socket";
import type { StreamConnection, StreamHandlers } from "./sse";

type Said = (reader: StreamHandlers) => void;

interface AheadStream {
  conn: StreamConnection | null;
  held: Said[];
  reader: StreamHandlers | null;
  /** The read ended, or was refused: the stream is closed and only what it said is left. */
  over: boolean;
  /** Whose stream it is (ApiSocket.generation): never handed on across a sign-in or sign-out. */
  generation: number;
}

export interface AheadConnection extends StreamConnection {
  /** Whether nobody has taken the stream yet. */
  waiting: () => boolean;
}

/** The streams nobody has taken yet, by path. */
const ahead = new Map<string, AheadStream>();

/**
 * Opens a stream for a reader to come. `last` names the event a read with an end closes with: the
 * stream is closed on it, since the socket re-issues any stream the server ends.
 */
export function openAhead(
  path: string,
  options: StreamOptions = {},
  last: readonly string[] = [],
): AheadConnection {
  const stream: AheadStream = {
    conn: null,
    held: [],
    reader: null,
    over: false,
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
  const waiting = (): boolean => ahead.get(path) === stream;
  ahead.get(path)?.conn?.close();
  ahead.set(path, stream);
  const conn = apiSocket.stream(
    path,
    {
      onRecord: (msg, id) => say((reader) => reader.onRecord(msg, id)),
      onServerEvent: (event, id) => say((reader) => reader.onServerEvent(event, id)),
      onEvent: (name, data, id) => {
        say((reader) => reader.onEvent?.(name, data, id));
        if (stream.reader === null && last.includes(name)) end();
      },
      onOpen: () => say((reader) => reader.onOpen?.()),
      onError: (closed) => {
        say((reader) => reader.onError?.(closed));
        // Refused for good: whoever comes asks for itself, and hears it first-hand.
        if (closed && waiting()) ahead.delete(path);
      },
    },
    options,
  );
  stream.conn = conn;
  if (stream.over) conn.close();
  return {
    waiting,
    close: () => {
      if (!waiting()) return;
      ahead.delete(path);
      conn.close();
    },
  };
}

/** Hands a stream opened ahead for `path` to its reader; null when there is none. */
export function takeAhead(path: string, reader: StreamHandlers): StreamConnection | null {
  const stream = ahead.get(path);
  if (stream === undefined) return null;
  ahead.delete(path);
  if (stream.generation !== apiSocket.generation) {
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
