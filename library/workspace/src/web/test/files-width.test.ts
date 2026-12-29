// @vitest-environment jsdom
/**
 * A drag of the Files panel's edge commits nothing until the panel goes to one column; and a list
 * asked for earlier never takes the place of a newer one.
 */
import { Profiler, act, createElement as h, type ProfilerProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, setNativeBrowserForTest } from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { WorkspaceBrowser } from "../workspace-browser";

const list = (name: string) => ({
  path: "",
  entries: [{ name, kind: "file", sizeBytes: 9, mtime: "2026-12-22T00:00:00Z" }],
});
const row = (name: string) => document.querySelector(`[data-tree-path="${name}"]`);

function serve(files: () => Response | Promise<Response>) {
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/sessions/s/files") return files();
    if (path === "/api/sessions/s/files/content")
      return new Response("# Guide\n\n## Install\n\nOne paragraph.\n", {
        headers: { "content-type": "text/plain", etag: '"1"' },
      });
    return apiError(404, "not_found");
  });
}
const panel = (reloadSignal = 0, onRender: ProfilerProps["onRender"] = () => {}) =>
  h(
    AuthProvider,
    null,
    h(
      SignedIn,
      null,
      h(
        Profiler,
        { id: "files", onRender },
        h(WorkspaceBrowser, {
          scope: { kind: "session", sessionId: "s" },
          active: true,
          reloadSignal,
        }),
      ),
    ),
  );

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  setNativeBrowserForTest(null);
  await unmountAll();
  vi.unstubAllGlobals();
});

it("renders nothing in a drag until the panel goes to one column", async () => {
  setNativeBrowserForTest(true);
  const observed = new Map<Element, Set<ResizeObserverCallback>>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly cb: ResizeObserverCallback) {}
      observe(el: Element) {
        observed.set(el, (observed.get(el) ?? new Set()).add(this.cb));
      }
      unobserve(el: Element) {
        observed.get(el)?.delete(this.cb);
      }
      disconnect() {
        for (const callbacks of observed.values()) callbacks.delete(this.cb);
      }
    },
  );
  serve(() => json(list("guide.md")));
  let commits = 0;
  await mount(panel(0, () => (commits += 1)));
  await waitFor(() => row("guide.md") !== null);
  await click(row("guide.md")!);
  const reader = '[data-slot="document-reader-body"]';
  await waitFor(() => document.querySelector(reader)?.textContent?.includes("Install") === true);

  /** One frame of the drag: the browser and everything it holds is told its new width. */
  const drag = (px: number) =>
    act(async () => {
      for (const [el, callbacks] of observed) {
        if (!el.isConnected) continue;
        const whole = el.querySelector(reader) !== null && el.querySelector("[data-tree-path]");
        const width = whole ? px : px - 250;
        const entry = {
          target: el,
          borderBoxSize: [{ inlineSize: width, blockSize: 800 }],
          contentRect: { width, height: 800 },
        } as unknown as ResizeObserverEntry;
        for (const cb of [...callbacks]) cb([entry], {} as ResizeObserver);
      }
    });
  // The reader still settles once after its text is there (its outline); the drag begins after that.
  let before: number;
  do {
    before = commits;
    await drag(700);
    await drag(701);
  } while (commits !== before);
  for (let px = 699; px >= 640; px -= 1) await drag(px);
  expect(commits).toBe(before);
  // The same call does reach the browser: under 480 px it has one column.
  await drag(470);
  expect(commits).toBeGreaterThan(before);
});

it("shows the newer list, though the older one comes later", async () => {
  const answers: ((name: string) => void)[] = [];
  serve(() => new Promise((resolve) => answers.push((name) => resolve(json(list(name))))));
  const view = await mount(panel(0));
  await waitFor(() => answers.length === 1);
  await view.rerender(panel(1));
  await waitFor(() => answers.length === 2);
  await act(async () => answers[1]!("fresh.txt"));
  await waitFor(() => row("fresh.txt") !== null);
  await act(async () => answers[0]!("stale.txt"));
  expect([row("fresh.txt") !== null, row("stale.txt")]).toEqual([true, null]);
});
