/**
 * Per-user live event feed owned by the browser-automation plugin (`GET /api/builtin-browser/events`).
 *
 * Replaces pushing `BuiltinBrowserServerEvent` through the host's global `Channels` / `user:` stream:
 * - State and telemetry events fan out to every connected reader for that user;
 * - Side-effectful `<webview>` creation (`builtin_browser_open`) is unicast to a single connected
 *   Electron host window (`host: true`) instead of broadcast across every open window, avoiding
 *   duplicate guest creation races;
 * - `builtin_browser_close` targets connected host windows only.
 */
import type { BuiltinBrowserServerEvent } from "@prismshadow/penguin-server/api";

export interface BrowserEventSubscriber {
  /** Whether this client hosts `<webview>` guests (desktop Electron window). */
  host: boolean;
  send(event: BuiltinBrowserServerEvent): void;
  close?(): void;
}

export class BrowserEventFeed {
  private readonly users = new Map<string, Set<BrowserEventSubscriber>>();

  subscribe(userId: string, sub: BrowserEventSubscriber): () => void {
    let set = this.users.get(userId);
    if (set === undefined) {
      set = new Set();
      this.users.set(userId, set);
    }
    set.add(sub);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const cur = this.users.get(userId);
      if (cur === undefined) return;
      cur.delete(sub);
      if (cur.size === 0) this.users.delete(userId);
    };
  }

  publishTo(userId: string, event: BuiltinBrowserServerEvent): void {
    const set = this.users.get(userId);
    if (set === undefined || set.size === 0) return;
    if (event.type === "builtin_browser_open") {
      // Unicast to one connected `<webview>` host window (most recently attached wins).
      let target: BrowserEventSubscriber | undefined;
      for (const sub of set) {
        if (sub.host) target = sub;
      }
      if (target !== undefined) this.deliver(target, event);
      return;
    }
    if (event.type === "builtin_browser_close") {
      for (const sub of [...set]) {
        if (sub.host) this.deliver(sub, event);
      }
      return;
    }
    for (const sub of [...set]) {
      this.deliver(sub, event);
    }
  }

  close(): void {
    for (const set of [...this.users.values()]) {
      for (const sub of [...set]) {
        try {
          sub.close?.();
        } catch {
          // Best effort on shutdown.
        }
      }
    }
    this.users.clear();
  }

  private deliver(sub: BrowserEventSubscriber, event: BuiltinBrowserServerEvent): void {
    try {
      sub.send(event);
    } catch {
      // Isolate a broken subscriber from siblings.
    }
  }
}
