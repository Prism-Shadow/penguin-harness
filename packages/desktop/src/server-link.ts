/**
 * The shell's end of the desktop link (`GET /api/desktop/link`): one WebSocket to whichever
 * server holds the data root, carrying what the utilityProcess port used to — the shell's
 * pushes (updater status, tray state, host commands) one way, the page's relayed commands the
 * other, one JSON frame per message.
 *
 * The handshake carries the shell's own credential, a short-lived `desktop` session minted into
 * the data root (desktop-session.ts), as the session cookie; the server accepts nothing else on
 * this path. The link is opened the same way whoever started the server.
 *
 * What a close means is the caller's to act on, so it is reported, not handled:
 * - LINK_REPLACED (4001): another desktop shell linked to the same server and took the link.
 *   The caller does not reconnect — two shells on one root would otherwise take it from each
 *   other forever.
 * - anything else, including a failed handshake: the link is lost, and the caller decides
 *   between reconnecting (the server is still there) and choosing a server again.
 *
 * Free of Electron: the WebSocket constructor is a parameter, so a test drives every path.
 */

import { DESKTOP_LINK_PATH, DESKTOP_LINK_REPLACED } from "@prismshadow/penguin-server/api";

/** The close code the server uses for a link another shell took. */
export const LINK_REPLACED = DESKTOP_LINK_REPLACED;

/** The slice of a WHATWG WebSocket the link uses. */
export interface LinkWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: (event: { code: number }) => void): void;
  addEventListener(type: "error", listener: () => void): void;
}

/**
 * Builds the socket. Node's (and so Electron's main process') WebSocket takes request headers in
 * its second argument, which is how the cookie and the origin reach the handshake.
 */
export type LinkSocketFactory = (
  url: string,
  init: { headers: Record<string, string> },
) => LinkWebSocket;

export interface ServerLinkOptions {
  /** The App origin of the server, e.g. `http://localhost:7364`. */
  origin: string;
  /** The `Cookie` header value for the handshake; null when the shell could not mint one. */
  credential(): string | null;
  createSocket: LinkSocketFactory;
  /** The link is up: push the shell's current state now. */
  onOpen(): void;
  onFrame(frame: unknown): void;
  /** The link went down; `replaced` when another shell took it (do not reconnect then). */
  onClose(info: { replaced: boolean; code: number }): void;
  log(line: string): void;
}

const OPEN = 1;

export interface ServerLink {
  readonly origin: string;
  /** Whether the socket is open right now. */
  connected(): boolean;
  /** Sends one frame; dropped while the link is down (the next open pushes current state anyway). */
  send(frame: unknown): void;
  /** Closes the link for good; no onClose follows. */
  close(): void;
}

/** The ws:// URL of the link for an App origin. */
export function linkUrl(origin: string): string {
  const url = new URL(DESKTOP_LINK_PATH, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** Opens the link once. A lost link is reported through onClose; reconnecting is a new call. */
export function openServerLink(opts: ServerLinkOptions): ServerLink {
  let closedByUs = false;
  let reported = false;
  const report = (code: number): void => {
    if (closedByUs || reported) return;
    reported = true;
    opts.onClose({ replaced: code === LINK_REPLACED, code });
  };
  const credential = opts.credential();
  let socket: LinkWebSocket | null = null;
  if (credential === null) {
    opts.log("[shell] the desktop link has no credential; not linking");
    queueMicrotask(() => report(0));
  } else {
    try {
      socket = opts.createSocket(linkUrl(opts.origin), {
        // The origin is the App's own, as the window's requests carry it: the handshake applies
        // the same-origin rule to every WebSocket, and a client that sent none would rely on how
        // a missing header happens to be read.
        headers: { cookie: credential, origin: opts.origin },
      });
    } catch (err) {
      opts.log(`[shell] the desktop link could not be opened: ${String(err)}`);
      queueMicrotask(() => report(0));
    }
  }
  if (socket !== null) {
    const s = socket;
    s.addEventListener("open", () => {
      if (closedByUs) return;
      opts.log(`[shell] desktop link up to ${opts.origin}`);
      opts.onOpen();
    });
    s.addEventListener("message", (event) => {
      if (closedByUs || typeof event.data !== "string") return;
      let frame: unknown;
      try {
        frame = JSON.parse(event.data);
      } catch {
        opts.log("[shell] dropped an unreadable frame from the desktop link");
        return;
      }
      opts.onFrame(frame);
    });
    s.addEventListener("close", (event) => {
      if (!closedByUs) opts.log(`[shell] desktop link closed (code ${event.code})`);
      report(event.code);
    });
    // An error is always followed by a close, which is what gets reported.
    s.addEventListener("error", () => {});
  }
  return {
    origin: opts.origin,
    connected: () => socket !== null && socket.readyState === OPEN && !closedByUs,
    send(frame) {
      if (socket === null || socket.readyState !== OPEN || closedByUs) return;
      socket.send(JSON.stringify(frame));
    },
    close() {
      closedByUs = true;
      try {
        socket?.close(1000, "desktop shell leaving");
      } catch {
        // Already closed.
      }
    },
  };
}
