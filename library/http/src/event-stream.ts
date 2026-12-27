/**
 * A route that produces its own events, answered on either transport.
 *
 * The channel-backed streams (http/sse.ts) relay a Channel; the history streams compute their
 * events — a window, then Trace lines — and must be paced by the reader. This gives such a
 * route one sink: over the API socket it is the call's own answer (socket/stream-answer.ts),
 * credit flow, beat and release included; over HTTP it is SSE text, where every write waits
 * for the one before it to be taken, which is HTTP's own backpressure.
 */
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { HEARTBEAT_MS } from "./heartbeat.js";
import { answerOf } from "./socket-stream-answer.js";

/** Where a computing stream route sends its events. */
export interface EventSink {
  /** Aborts when the reader is gone (a cancel, a closed socket or connection). */
  readonly signal: AbortSignal;
  /** Resolves when an event of `size` may be sent (credit flow); rejects once the reader is gone. */
  writable(size: number): Promise<void>;
  /** Writes one frame; `event: null` omits the SSE `event:` line (and uses `"message"` on the API socket). */
  send(event: string | null, id: string | null, data: string): Promise<void>;
  /** A `ping` whenever nothing was sent for `ms`. */
  beat(ms: number): void;
}

/** Answers `c` as an event stream that `run` writes; the stream ends when `run` settles. */
export function eventStream(
  c: Context,
  run: (sink: EventSink) => Promise<void>,
  log: (line: string) => void = () => undefined,
): Response {
  const failed = (err: unknown): void => {
    if (err instanceof Error && err.name === "AbortError") return;
    log(`[stream] ${c.req.path}: ${err instanceof Error ? err.message : String(err)}`);
  };
  const answer = answerOf(c.req.raw);
  if (answer !== null) {
    answer.start(200, { "content-type": "text/event-stream" });
    const sink: EventSink = {
      signal: answer.signal,
      writable: (size) => answer.writable(size),
      send: async (event, id, data) => answer.event(event ?? "message", id, data),
      beat: (ms) => answer.beat(ms),
    };
    void run(sink)
      .catch((err: unknown) => {
        if (!answer.signal.aborted) failed(err);
      })
      .finally(() => answer.end("closed"));
    // The answer is the stream; the Response carries nothing (socket/serve.ts drops it).
    return new Response(null, { status: 200 });
  }
  c.header("X-Accel-Buffering", "no");
  c.header("Cache-Control", "no-cache");
  return streamSSE(c, async (stream) => {
    const controller = new AbortController();
    stream.onAbort(() => controller.abort());
    let beatMs: number | null = null;
    let beatTimer: ReturnType<typeof setTimeout> | null = null;
    const arm = (): void => {
      if (beatTimer !== null) clearTimeout(beatTimer);
      beatTimer = null;
      if (beatMs === null || controller.signal.aborted) return;
      beatTimer = setTimeout(() => void send("ping", null, "{}"), beatMs);
      beatTimer.unref?.();
    };
    let chain: Promise<void> = Promise.resolve();
    const send = (event: string | null, id: string | null, data: string): Promise<void> => {
      chain = chain.then(async () => {
        if (controller.signal.aborted) return;
        await stream.writeSSE({
          ...(event !== null ? { event } : {}),
          data,
          ...(id !== null ? { id } : {}),
        });
        arm();
      });
      return chain;
    };
    const sink: EventSink = {
      signal: controller.signal,
      writable: async () => {
        if (controller.signal.aborted) throw controller.signal.reason;
        await chain;
      },
      send,
      beat: (ms) => {
        beatMs = ms;
        arm();
      },
    };
    try {
      await run(sink);
      await chain;
    } catch (err) {
      if (!controller.signal.aborted) failed(err);
    } finally {
      controller.abort();
      if (beatTimer !== null) clearTimeout(beatTimer);
    }
  });
}

/** How the session behind one connection reaches the stream it authorised. */
export interface StreamRevocation {
  userId: string;
  streams: { add(userId: string, close: () => void): () => void };
  sessionIsLive(): boolean;
}

export interface LiveEventStreamOptions {
  /** Initial `server_event` frames written before live traffic (defaults to `[{ type: "hello" }]`). */
  initialEvents?: readonly { type: string }[];
  /** Heartbeat cadence in ms (defaults to `HEARTBEAT_MS`). */
  heartbeatMs?: number;
  /** Also write `{ type: "heartbeat" }` on every beat (used by streams with client watchdogs). */
  heartbeatEvent?: boolean;
  /** Ends the stream immediately on logout/session revocation and re-checks on every beat. */
  revocation?: StreamRevocation;
  /** Re-checked on every beat; throwing ends the stream (e.g. Project membership removal). */
  authorize?: () => void;
  /** Optional ID generator for `server_event` frames; omit to leave `id:` unset. */
  nextId?: () => string;
}

/**
 * Stateless live `server_event` stream over {@link eventStream} (HTTP SSE + API WebSocket):
 * subscribes, writes initial events + `ping`, keeps the connection alive with periodic beats,
 * and enforces session revocation and per-beat authorization checks in one place.
 */
export function liveEventStream(
  c: Context,
  subscribe: (send: (event: { type: string }) => void, close: () => void) => () => void,
  opts: LiveEventStreamOptions = {},
): Response {
  const initialEvents = opts.initialEvents ?? [{ type: "hello" }];
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  return eventStream(c, async (sink) => {
    let closed = false;
    let finish = (): void => undefined;
    const done = new Promise<void>((resolve) => {
      finish = () => {
        if (closed) return;
        closed = true;
        resolve();
      };
    });

    const release =
      opts.revocation?.streams.add(opts.revocation.userId, finish) ?? (() => undefined);
    const sendEvent = (ev: { type: string }): void => {
      if (closed || sink.signal.aborted) return;
      void sink
        .send("server_event", opts.nextId?.() ?? null, JSON.stringify(ev))
        .catch(() => finish());
    };

    const unsub = subscribe(sendEvent, finish);
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const onAbort = (): void => finish();
    sink.signal.addEventListener("abort", onAbort, { once: true });

    try {
      if (sink.signal.aborted) {
        finish();
        return;
      }
      for (const ev of initialEvents) {
        await sink.send("server_event", opts.nextId?.() ?? null, JSON.stringify(ev));
      }
      await sink.send("ping", null, "{}");

      heartbeat = setInterval(() => {
        if (opts.revocation !== undefined && !opts.revocation.sessionIsLive()) {
          finish();
          return;
        }
        if (opts.authorize !== undefined) {
          try {
            opts.authorize();
          } catch {
            finish();
            return;
          }
        }
        void sink.send("ping", null, "{}").catch(() => finish());
        if (opts.heartbeatEvent === true) {
          sendEvent({ type: "heartbeat" });
        }
      }, heartbeatMs);
      heartbeat.unref?.();

      await done;
    } finally {
      if (heartbeat !== null) clearInterval(heartbeat);
      sink.signal.removeEventListener("abort", onAbort);
      unsub();
      release();
    }
  });
}
