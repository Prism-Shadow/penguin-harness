/**
 * SSE stream revocation wiring shared by authenticated streaming routes across domain libraries
 * (`MachinesModule`, `SessionForwardRoutes`, `AmspRoutes`, and host SSE routes).
 */
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { Auth } from "./auth.js";
import { bearerToken, sessionCookies } from "./middleware.js";

/** Narrow structural port of `LiveStreams` (`@prismshadow/penguin-library-trace/history-stream`). */
export interface LiveStreamsPort {
  add(userId: string, close: () => void): () => void;
}

/** How the session behind one connection reaches the stream it authorised. */
export interface SseRevocation<S extends LiveStreamsPort = LiveStreamsPort> {
  /** The user this connection was authenticated as. */
  userId: string;
  /** Holds the stream for as long as it is open. */
  streams: S;
  /** Whether the session behind this connection still exists and has not expired. Never renews it. */
  sessionIsLive(): boolean;
}

/**
 * The revocation wiring an authenticated SSE route hands `sseEndpoint` or machine stream proxies.
 */
export function streamRevocation<S extends LiveStreamsPort>(
  c: Context,
  user: { userId: string },
  deps: { liveStreams: S; auth: Auth },
): SseRevocation<S> {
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
