/**
 * SSE endpoint adapter for per-Session live streams (`/api/sessions/:id/stream`, `/amsp`,
 * and `/api/amsp/v1/sessions/:id/stream`), built directly on `eventStream`
 * (`@prismshadow/penguin-library-http/event-stream`) so HTTP SSE and API WebSocket share
 * one implementation.
 */
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { ServerEvent } from "../api/types.js";
import type { SessionStreamEvent } from "@prismshadow/penguin-library-session";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { eventStream, type StreamRevocation } from "@prismshadow/penguin-library-http/event-stream";
import { HEARTBEAT_MS } from "@prismshadow/penguin-library-http/heartbeat";
import type { StreamImages } from "@prismshadow/penguin-library-session/runtime/stream-images";
import type { LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { bearerToken, sessionCookies } from "@prismshadow/penguin-library-auth/middleware";

export { HEARTBEAT_MS };

/** An event stream's socket that sends nothing for this long is destroyed (app.ts): two missed beats. */
export const STREAM_IDLE_MS = 2 * HEARTBEAT_MS;

/** How the session behind one connection reaches the stream it authorised. */
export interface SseRevocation extends StreamRevocation {
  streams: LiveStreams;
}

export interface SseEndpointOptions {
  /** Initial server events to send privately after the subscription is established (in order). */
  initialEvents?: ServerEvent[];
  /** Omitted only where there is no authenticated session to revoke. */
  revocation?: SseRevocation;
  /** Re-run on every beat; throwing ends the stream. */
  authorize?: () => void;
  /** AMSP mode: records and `ping` only; missed `Last-Event-ID` throws HTTP 409 `resync_required`. */
  amsp?: boolean;
  /** AMSP only: transforms each record frame's `data` (amsp/image-urls.ts). */
  amspData?: (data: string) => string;
  /** Web App internal Session stream only: replaces inline images with `/stream-image/<sha256>` links. */
  imageLinks?: { images: Pick<StreamImages, "linkedData">; sessionId: string };
}

/** Stream source surface consumed by {@link sseEndpoint}. */
export interface StreamedSession {
  subscribe(listener: (evt: SessionStreamEvent) => void): () => void;
  replayAfter(lastEventId: string): { hit: boolean; events: SessionStreamEvent[] };
  /** Current `<epoch>-<seq>` cursor of the session's replay ring (stamped on unicast frames). */
  cursor?: () => string;
}

/** Adapts `SessionManager`'s per-Session stream methods to {@link StreamedSession}. */
export function sessionStreamOf(
  manager: {
    subscribeSession(sessionId: string, listener: (evt: SessionStreamEvent) => void): () => void;
    replaySessionAfter(
      sessionId: string,
      lastEventId: string,
    ): { hit: boolean; events: SessionStreamEvent[] };
    streamCursor?: (sessionId: string) => string;
  },
  sessionId: string,
): StreamedSession {
  return {
    subscribe: (listener) => manager.subscribeSession(sessionId, listener),
    replayAfter: (lastEventId) => manager.replaySessionAfter(sessionId, lastEventId),
    ...(manager.streamCursor !== undefined
      ? { cursor: () => manager.streamCursor!(sessionId) }
      : {}),
  };
}

function writtenData(evt: SessionStreamEvent, opts: SseEndpointOptions): string {
  if (opts.amsp === true && opts.amspData) return opts.amspData(evt.data);
  const links = opts.imageLinks;
  return links === undefined ? evt.data : links.images.linkedData(evt, links.sessionId);
}

export const resyncRequired = (): HttpError =>
  new HttpError(
    409,
    "resync_required",
    "The id to resume from has left the server's buffer: read the history, then open the stream without it.",
  );

export function streamRevocation(
  c: Context,
  user: { userId: string },
  deps: { liveStreams: LiveStreams; auth: Auth },
): SseRevocation {
  const cookies =
    bearerToken(c.req.header("authorization")) !== null
      ? []
      : sessionCookies(getCookie(c), c.req.url);
  const token =
    cookies.find((cookie) => deps.auth.sessionIsLive(cookie.token))?.token ??
    cookies[0]?.token ??
    null;
  return {
    userId: user.userId,
    streams: deps.liveStreams,
    sessionIsLive: () => token === null || deps.auth.sessionIsLive(token),
  };
}

export const isAmspRecord = (evt: SessionStreamEvent): boolean => evt.event === undefined;

function stillAuthorized(opts: SseEndpointOptions): boolean {
  if (opts.revocation !== undefined && !opts.revocation.sessionIsLive()) return false;
  try {
    opts.authorize?.();
    return true;
  } catch {
    return false;
  }
}

/** Stream a Session's live events over HTTP SSE or API WebSocket via `eventStream`. */
export function sseEndpoint(
  c: Context,
  source: StreamedSession,
  opts: SseEndpointOptions = {},
): Response {
  const rawLastEventId = c.req.header("Last-Event-ID") ?? c.req.query("lastEventId");
  const lastEventId =
    rawLastEventId !== undefined && rawLastEventId.trim() !== "" ? rawLastEventId : undefined;
  if (opts.amsp === true && lastEventId !== undefined && !source.replayAfter(lastEventId).hit) {
    throw resyncRequired();
  }

  return eventStream(c, async (sink) => {
    let closed = false;
    let finish = (): void => {};
    const done = new Promise<void>((resolve) => {
      finish = () => {
        if (closed) return;
        closed = true;
        resolve();
      };
    });

    const release = opts.revocation?.streams.add(opts.revocation.userId, finish) ?? (() => {});
    let unsubscribe: (() => void) | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const onAbort = (): void => finish();
    sink.signal.addEventListener("abort", onAbort, { once: true });

    try {
      if (sink.signal.aborted) {
        finish();
        return;
      }
      const sendFrame = (evt: SessionStreamEvent): void => {
        if (closed || sink.signal.aborted) return;
        if (opts.amsp === true && !isAmspRecord(evt)) return;
        void sink
          .send(evt.event ?? null, evt.id, writtenData(evt, opts))
          .catch(() => finish());
      };
      // Unicast control/snapshot frames reuse the session's own `<epoch>-<seq>` cursor rather
      // than a per-connection random epoch, so Last-Event-ID stays replayable across ordinary
      // disconnects and weaveLiveTail sees the matching session epoch.
      const sendUnicast = (event: ServerEvent): void => {
        if (closed || sink.signal.aborted) return;
        void sink
          .send("server_event", source.cursor?.() ?? null, JSON.stringify(event))
          .catch(() => finish());
      };

      // Subscribe first (to avoid dropping events in a race with broadcasts), then replay
      // synchronously — event order: buffered replay (or resync_required) -> initial events -> ping -> live.
      unsubscribe = source.subscribe(sendFrame);
      if (lastEventId !== undefined) {
        const replay = source.replayAfter(lastEventId);
        if (!replay.hit) {
          if (opts.amsp === true) {
            finish();
            return;
          }
          sendUnicast({ type: "resync_required" });
        } else {
          for (const evt of replay.events) sendFrame(evt);
        }
      }
      if (opts.amsp !== true) {
        for (const event of opts.initialEvents ?? []) sendUnicast(event);
      }
      void sink.send("ping", null, "{}").catch(() => finish());

      heartbeat = setInterval(() => {
        if (!stillAuthorized(opts)) {
          finish();
          return;
        }
        void sink.send("ping", null, "{}").catch(() => finish());
      }, HEARTBEAT_MS);

      await done;
    } finally {
      if (heartbeat !== null) clearInterval(heartbeat);
      sink.signal.removeEventListener("abort", onAbort);
      unsubscribe?.();
      release();
    }
  });
}
