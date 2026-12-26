/**
 * The shell's end of the desktop link (src/server-link.ts), over a fake WebSocket.
 *
 * - Given a credential, the link opens to the server's `/api/desktop/link` with the credential as
 *   the session cookie and the App's own origin, and pushes the shell's state once it is up.
 * - Frames from the server reach the shell; frames the shell sends while the link is down are
 *   dropped (the next open pushes the current state anyway).
 * - A link another desktop app took (close code 4001) is reported as replaced, so the shell does
 *   not take it back; any other close is reported as lost, once.
 * - A link the shell closes itself reports nothing, and one with no credential reports lost
 *   without opening a socket.
 */
import { describe, expect, it } from "vitest";
import { LINK_REPLACED, linkUrl, openServerLink } from "../src/server-link.js";
import type { LinkWebSocket, ServerLinkOptions } from "../src/server-link.js";

type Listener = (event: never) => void;

class FakeSocket implements LinkWebSocket {
  readyState = 0;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Listener[]>();
  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
  ) {}
  send(data: string): void {
    this.sent.push(data);
  }
  close(code = 1000): void {
    this.serverCloses(code);
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  private fire(type: string, event: unknown): void {
    for (const l of this.listeners.get(type) ?? []) l(event as never);
  }
  opens(): void {
    this.readyState = 1;
    this.fire("open", {});
  }
  receives(frame: unknown): void {
    this.fire("message", { data: JSON.stringify(frame) });
  }
  serverCloses(code: number): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.fire("close", { code });
  }
}

const ORIGIN = "http://localhost:7364";

function harness(over: Partial<ServerLinkOptions> = {}) {
  const sockets: FakeSocket[] = [];
  const frames: unknown[] = [];
  const closes: Array<{ replaced: boolean; code: number }> = [];
  let opened = 0;
  const link = openServerLink({
    origin: ORIGIN,
    credential: () => "penguin_session=shell-token",
    createSocket: (url, init) => {
      const s = new FakeSocket(url, init.headers);
      sockets.push(s);
      return s;
    },
    onOpen: () => {
      opened += 1;
    },
    onFrame: (frame) => frames.push(frame),
    onClose: (info) => closes.push(info),
    log: () => {},
    ...over,
  });
  return { link, sockets, frames, closes, opened: () => opened };
}

describe("the desktop link, from the shell", () => {
  it("opens to the link path with the shell's credential and the App's origin", () => {
    const h = harness();
    expect(h.sockets).toHaveLength(1);
    expect(h.sockets[0]!.url).toBe("ws://localhost:7364/api/desktop/link");
    expect(h.sockets[0]!.headers).toEqual({
      cookie: "penguin_session=shell-token",
      origin: ORIGIN,
    });
    expect(linkUrl("https://remote.example")).toBe("wss://remote.example/api/desktop/link");
  });

  it("pushes the shell's state once up, and carries frames both ways", () => {
    const h = harness();
    h.link.send({ type: "early" });
    expect(h.sockets[0]!.sent).toEqual([]);
    h.sockets[0]!.opens();
    expect(h.opened()).toBe(1);
    expect(h.link.connected()).toBe(true);
    h.link.send({ type: "desktop-tray-status", showTrayIcon: true });
    expect(h.sockets[0]!.sent.map((s) => JSON.parse(s) as unknown)).toEqual([
      { type: "desktop-tray-status", showTrayIcon: true },
    ]);
    h.sockets[0]!.receives({ type: "desktop-updater-command", action: "install" });
    expect(h.frames).toEqual([{ type: "desktop-updater-command", action: "install" }]);
  });

  it("reports a link another desktop app took as replaced", () => {
    const h = harness();
    h.sockets[0]!.opens();
    h.sockets[0]!.serverCloses(LINK_REPLACED);
    expect(h.closes).toEqual([{ replaced: true, code: LINK_REPLACED }]);
    expect(h.link.connected()).toBe(false);
  });

  it("reports a lost link once, whether the handshake failed or the server went away", () => {
    const refused = harness();
    refused.sockets[0]!.serverCloses(1006);
    refused.sockets[0]!.serverCloses(1006);
    expect(refused.closes).toEqual([{ replaced: false, code: 1006 }]);
    const gone = harness();
    gone.sockets[0]!.opens();
    gone.sockets[0]!.serverCloses(1001);
    expect(gone.closes).toEqual([{ replaced: false, code: 1001 }]);
  });

  it("reports nothing for a link the shell closes itself", () => {
    const h = harness();
    h.sockets[0]!.opens();
    h.link.close();
    expect(h.closes).toEqual([]);
    expect(h.link.connected()).toBe(false);
  });

  it("opens no socket without a credential, and reports the link lost", async () => {
    const h = harness({ credential: () => null });
    expect(h.sockets).toEqual([]);
    await Promise.resolve();
    expect(h.closes).toEqual([{ replaced: false, code: 0 }]);
  });
});
