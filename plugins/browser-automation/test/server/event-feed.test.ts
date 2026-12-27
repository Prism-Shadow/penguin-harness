/**
 * Scenarios:
 * - Given two connected host windows and one plain browser tab for a user, when `builtin_browser_open`
 *   is published, then only a single host window receives it (no duplicate-open broadcast).
 * - Given one host window and one plain browser tab, when `builtin_browser_close` is published,
 *   then only the host window receives it.
 * - Given any connected subscribers for a user, when state/telemetry events (`builtin_browser_tabs`,
 *   `builtin_browser_backend`) are published, then every subscriber for that user receives them
 *   and a throwing subscriber never blocks siblings.
 */
import { describe, expect, it } from "vitest";
import type { BuiltinBrowserServerEvent } from "@prismshadow/penguin-server/api";
import { BrowserEventFeed } from "../../src/server/event-feed.js";

describe("BrowserEventFeed", () => {
  it("unicasts builtin_browser_open to a single host window and skips non-host tabs", () => {
    const feed = new BrowserEventFeed();
    const tab: BuiltinBrowserServerEvent[] = [];
    const win1: BuiltinBrowserServerEvent[] = [];
    const win2: BuiltinBrowserServerEvent[] = [];

    feed.subscribe("admin", { host: false, send: (e) => tab.push(e) });
    feed.subscribe("admin", { host: true, send: (e) => win1.push(e) });
    const unsub2 = feed.subscribe("admin", { host: true, send: (e) => win2.push(e) });

    const open: BuiltinBrowserServerEvent = {
      type: "builtin_browser_open",
      requestId: "req-1",
      url: "https://example.com/",
      activate: true,
    };
    feed.publishTo("admin", open);
    expect(tab).toEqual([]);
    expect(win1).toEqual([]);
    expect(win2).toEqual([open]);

    unsub2();
    feed.publishTo("admin", open);
    expect(win1).toEqual([open]);
  });

  it("delivers builtin_browser_close to host windows only and fans out state events with fault isolation", () => {
    const feed = new BrowserEventFeed();
    const tab: BuiltinBrowserServerEvent[] = [];
    const win: BuiltinBrowserServerEvent[] = [];

    feed.subscribe("admin", {
      host: false,
      send: () => {
        throw new Error("broken");
      },
    });
    feed.subscribe("admin", { host: false, send: (e) => tab.push(e) });
    feed.subscribe("admin", { host: true, send: (e) => win.push(e) });

    feed.publishTo("admin", { type: "builtin_browser_close", tabId: 7 });
    expect(tab).toEqual([]);
    expect(win).toEqual([{ type: "builtin_browser_close", tabId: 7 }]);

    const backend: BuiltinBrowserServerEvent = {
      type: "builtin_browser_backend",
      backend: "chrome",
    };
    feed.publishTo("admin", backend);
    expect(tab).toEqual([backend]);
    expect(win).toEqual([{ type: "builtin_browser_close", tabId: 7 }, backend]);
  });
});
