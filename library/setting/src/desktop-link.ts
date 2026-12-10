/**
 * The desktop link: the WebSocket a desktop shell opens to this server
 * (`GET /api/desktop/link`, DESKTOP_LINK_PATH), over which it pushes its state and receives the
 * commands the page relays — the frames the Electron utilityProcess port used to carry, one
 * JSON message per WebSocket message.
 *
 * The shell is an ordinary client: it links to whichever server holds its data root, the one
 * it started or one started by `penguin server|web` or a launchd job, and the server behaves
 * the same either way. This object is what makes that possible without touching any of the
 * relay's consumers: it IS a ShellPort — the same `on("message")` / `postMessage` slice of
 * Electron's ParentPort the relay was written against — whose far end is whichever shell is
 * linked right now. The relay (desktop-update-port.ts) is wired to it once, at startup, and a
 * shell arriving or leaving is invisible to it; the built-in browser finds the same port
 * through `shellPortOf`.
 *
 * Rules:
 * - One shell at a time. A new link replaces the current one, which is closed with
 *   LINK_REPLACED (4001); a shell closed that way does not reconnect, so two shells pointed at
 *   the same data root never take the link from each other in a loop.
 * - While nothing is linked a frame posted to the shell is dropped, as on a port nobody reads,
 *   and the service reports the shell gone (DesktopService.setLinked), which turns every
 *   relayed command into a refusal and forgets the departed shell's pushes.
 * - Nothing the shell sends can take the server down: an unparsable frame is logged and dropped,
 *   and a listener that throws is logged and skipped — an exception escaping a socket listener
 *   would be uncaught, and an uncaught exception ends the server.
 *
 * Transport only, and held by the HMR layer: the link outlives a platform swap, which is why
 * it lives in the resource registry beside the service rather than in the platform.
 */
import type { DesktopService } from "./desktop-service.js";
import type { ShellPort } from "./desktop-update-port.js";
import { DESKTOP_LINK_REPLACED } from "./types.js";

/** The WebSocket close code a replaced link is closed with; the shell does not reconnect on it. */
export const LINK_REPLACED = DESKTOP_LINK_REPLACED;

/** The slice of a `ws` WebSocket the link uses (structural, so tests can hand it a fake). */
export interface LinkSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "message", listener: (data: unknown) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
}

type MessageListener = (e: { data: unknown }) => void;

/** `ws` WebSocket.OPEN. */
const OPEN = 1;

function textOf(data: unknown): string | null {
  if (typeof data === "string") return data;
  if (data instanceof Buffer) return data.toString("utf8");
  if (Array.isArray(data) && data.every((part) => part instanceof Buffer)) {
    return Buffer.concat(data as Buffer[]).toString("utf8");
  }
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return null;
}

export class DesktopLink implements ShellPort {
  private socket: LinkSocket | null = null;
  private readonly listeners = new Set<MessageListener>();

  constructor(
    private readonly desktop: DesktopService,
    private readonly log: (line: string) => void,
    /** Called when the link is lost or replaced: the holder of the shell's raw frames forgets them. */
    private readonly onUnlink: () => void = () => {},
  ) {}

  /** Whether a shell is linked right now. */
  connected(): boolean {
    return this.socket !== null;
  }

  /** Takes a freshly upgraded socket as the link, replacing (and closing) the current one. */
  attach(socket: LinkSocket): void {
    const previous = this.socket;
    this.socket = socket;
    if (previous !== null) {
      this.log("[desktop-link] a new desktop shell linked; closing the previous link");
      try {
        previous.close(LINK_REPLACED, "replaced by another desktop shell");
      } catch {
        // Already gone.
      }
    } else {
      this.log("[desktop-link] desktop shell linked");
    }
    // The previous shell's pushes are not this one's: start from nothing, linked.
    this.onUnlink();
    this.desktop.setLinked(false);
    this.desktop.setLinked(true);
    socket.on("message", (data) => this.receive(socket, data));
    socket.on("close", () => this.detach(socket));
    socket.on("error", (err) => this.log(`[desktop-link] socket error: ${err.message}`));
  }

  private detach(socket: LinkSocket): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.log("[desktop-link] desktop shell unlinked");
    this.onUnlink();
    this.desktop.setLinked(false);
  }

  private receive(socket: LinkSocket, raw: unknown): void {
    // A frame from a replaced socket still in flight belongs to a shell that is not this
    // server's any more.
    if (this.socket !== socket) return;
    const text = textOf(raw);
    let data: unknown;
    try {
      if (text === null) throw new Error("not a text frame");
      data = JSON.parse(text);
    } catch (err) {
      this.log(`[desktop-link] dropped an unreadable frame: ${String(err)}`);
      return;
    }
    for (const listener of [...this.listeners]) {
      try {
        listener({ data });
      } catch (err) {
        this.log(`[desktop-link] a frame listener failed: ${String(err)}`);
      }
    }
  }

  on(_event: "message", listener: MessageListener): void {
    this.listeners.add(listener);
  }

  off(_event: "message", listener: MessageListener): void {
    this.listeners.delete(listener);
  }

  removeListener(event: "message", listener: MessageListener): void {
    this.off(event, listener);
  }

  /** Sends one frame to the linked shell; dropped while none is linked. */
  postMessage(message: unknown): void {
    const socket = this.socket;
    if (socket === null || socket.readyState !== OPEN) return;
    socket.send(JSON.stringify(message));
  }
}

/**
 * Where the process's link is published for code that cannot be handed it — a plugin bundles
 * its own copy of `shellPortOf` (desktop-update-port.ts), so a module-level variable here would
 * be a different variable there. A registered symbol is the same in every copy.
 */
export const DESKTOP_LINK_GLOBAL = Symbol.for("penguin.desktop.link");

/** Publishes the process's link (the layer does this once, at startup). */
export function publishDesktopLink(link: ShellPort | null): void {
  (globalThis as Record<symbol, unknown>)[DESKTOP_LINK_GLOBAL] = link ?? undefined;
}
