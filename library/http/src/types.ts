/**
 * Browser-safe HTTP error, deletion-skip, and session-kind-path contract for
 * `@prismshadow/penguin-library-http`.
 */

/**
 * Unified error response body: `code` is a machine-readable error code, `message` an English
 * user-facing message, and `details`, on the errors that have them, the facts a client acts on
 * beside the code (the Benchmark id a 409 `benchmark_exists` is about, say) — read from there,
 * never parsed out of the message.
 */
export interface ErrorBody {
  error: { code: string; message: string; details?: ErrorDetails };
}

/** An error's structured facts, by name; each code that carries them documents its own. */
export type ErrorDetails = Readonly<Record<string, string>>;

/**
 * An icon, as a listing sends one: where the server serves the image, and how to draw it. An
 * icon never travels as markup. `url` is a path on the server that carries the image's content
 * revision (`?rev=`). Draw it with `<img>`, or — when `tint` is set — as a CSS mask filled with
 * the text colour.
 */
export interface IconRef {
  url: string;
  /** A monochrome SVG (every paint `currentColor` or `none`): drawn as a mask in the text colour. Otherwise drawn as itself. */
  tint: boolean;
}

/** The refusals a removal collects instead of throwing. */
export type SkippedCode = "EACCES" | "EPERM" | "EBUSY";

/** An entry a removal could not remove: its absolute path, and why, as the OS coded it. */
export interface SkippedPath {
  path: string;
  code: SkippedCode;
}

/** The part of a deletion's answer that names what stayed on disk. */
export interface SkippedPaths {
  /** Entries the deletion could not remove, the first `SKIPPED_LIST_MAX` of them. */
  skipped: SkippedPath[];
  /** How many there were in all: more than `skipped.length` when the list was cut. */
  skippedTotal: number;
}

/**
 * Paths whose answer depends on the KIND of session behind the request — the desktop shell's
 * own window (`sessionVia === "desktop"`: its update, tray and privacy relays, folder access,
 * revealing a file), a first-login link (a password change without the old password), or whether a
 * person signed in themselves (hook changes, and the installs that count as agreeing to one). The
 * socket's handshake does not say how the cookie behind it was minted, so these are made over
 * HTTP: the socket answers them 421 `not_on_socket` and the Web App never sends them there.
 */
export function sessionKindPath(pathname: string): boolean {
  return (
    pathname === "/api/me/password" ||
    pathname === "/api/desktop" ||
    pathname.startsWith("/api/desktop/") ||
    /^\/api\/projects\/[^/]+\/dirs\/access$/.test(pathname) ||
    /^\/api\/projects\/[^/]+\/agents\/[^/]+\/(hook-consent|hooks|plugins)(\/|$)/.test(pathname) ||
    pathname.startsWith("/api/admin/users") ||
    (pathname.startsWith("/api/") && pathname.endsWith("/reveal"))
  );
}

export type StreamControlEvent =
  /** Last-Event-ID has been evicted from the buffer: the frontend should re-fetch the history endpoint before continuing to consume this connection. */
  | { type: "resync_required" }
  /** Placeholder handshake on the user channel (reserved for automated task notifications). */
  | { type: "hello" }
  /**
   * The stream's own beat, written by the endpoint's SSE writer every 20 seconds (http/sse.ts)
   * on `/api/events`, and by the hub on a machine's aggregate stream. The socket's ping and the
   * `: ping` comment line are invisible to a stream's consumer, so without this a stream that
   * stopped while its socket stayed healthy would look alive forever: the hub
   * (machines/event-hub.ts) and the browser (web api/socket.ts) each end a stream that misses
   * two beats and re-issue it with its last event id.
   */
  | { type: "heartbeat" };
