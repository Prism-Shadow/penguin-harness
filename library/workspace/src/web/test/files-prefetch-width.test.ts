// @vitest-environment jsdom
/**
 * Unit tests for file-preview click prefetch (`files-prefetch.ts`) and dock initial width
 * estimation (`estimateDockFilesWidth` + `useElementWidth`).
 */
import { Profiler, act, createElement as h, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFilesPrefetchForTest,
  prefetchWorkspaceFile,
  takePrefetchedDir,
  takePrefetchedTextPreview,
} from "@prismshadow/penguin-library-workspace/web/files/files-prefetch";
import { useElementWidth } from "@prismshadow/penguin-library-workspace/web/files/frame";
import {
  dockBodyWidthFor,
  dockWidthFor,
  panelWidth,
  resetPanelWidth,
  setPanelWidth,
} from "@prismshadow/penguin-library-session/web/dock/use-panel-width";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { DockFrame } from "@prismshadow/penguin-library-session/web/dock/dock-frame";
import {
  AuthProvider,
  filesApi,
  filesScopeKey,
  setNativeBrowserForTest,
  useLiveSize,
} from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

let storage: Storage;

beforeEach(() => {
  storage = memoryStorage();
  stubLocalStorage(storage);
  clearFilesPrefetchForTest();
  resetPanelWidth();
});

afterEach(async () => {
  setNativeBrowserForTest(null);
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearFilesPrefetchForTest();
  resetPanelWidth();
});

describe("files-prefetch", () => {
  it("starts dir listings and text preview once and hands each promise to a single consumer", async () => {
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requests.push(url);
        if (url.includes("/files/content")) {
          return new Response("hello world", {
            status: 200,
            headers: { "content-type": "text/plain", etag: '"v1"' },
          });
        }
        return new Response(
          JSON.stringify({ entries: [{ name: "a.ts", kind: "file", size: 11 }] }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      }),
    );

    const scope = { kind: "session" as const, sessionId: "s-pre" };
    const scopeKey = filesScopeKey(scope);
    const api = filesApi(scope);

    prefetchWorkspaceFile(scope, "src/nested/a.ts");

    // Root + "src" + "src/nested" + file content fetched once each.
    const rootP = takePrefetchedDir(scopeKey, "");
    const srcP = takePrefetchedDir(scopeKey, "src");
    const nestedP = takePrefetchedDir(scopeKey, "src/nested");
    const textP = takePrefetchedTextPreview(api.fileUrl("src/nested/a.ts"), false);

    expect(rootP).not.toBeNull();
    expect(srcP).not.toBeNull();
    expect(nestedP).not.toBeNull();
    expect(textP).not.toBeNull();
    // Single-use: a second take returns null.
    expect(takePrefetchedDir(scopeKey, "")).toBeNull();
    expect(takePrefetchedTextPreview(api.fileUrl("src/nested/a.ts"), false)).toBeNull();

    const [rootRes, textRes] = await Promise.all([rootP!, textP!]);
    expect(rootRes.entries).toHaveLength(1);
    expect(textRes?.content).toBe("hello world");
    expect(requests.length).toBe(4);
  });

  it("R4: an unused prefetched preview is never reused by a later click — a later click refetches", async () => {
    let contentVersion = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/files/content")) {
          contentVersion += 1;
          return new Response(`version-${contentVersion}`, {
            status: 200,
            headers: { "content-type": "text/plain", etag: `"v${contentVersion}"` },
          });
        }
        return new Response(
          JSON.stringify({ entries: [{ name: "a.ts", kind: "file", size: 10 }] }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      }),
    );

    const scope = { kind: "session" as const, sessionId: "s-r4" };
    const api = filesApi(scope);
    const url = api.fileUrl("a.ts");

    // Click #1 prefetches for a.ts, but suppose it goes unused (e.g. cancelled or skipped).
    const click1 = { path: "a.ts" };
    prefetchWorkspaceFile(scope, "a.ts", click1);
    expect(contentVersion).toBe(1);

    // Case A: a later tree click (no click1 token) MUST NOT reuse click1's unused preview!
    expect(takePrefetchedTextPreview(url, false, null)).toBeNull();

    // Case B: a later chip click #2 within 5 s MUST refetch a fresh preview instead of reusing click1's!
    const click2 = { path: "a.ts" };
    prefetchWorkspaceFile(scope, "a.ts", click2);
    expect(contentVersion).toBe(2);
    const p2 = takePrefetchedTextPreview(url, false, click2);
    expect(p2).not.toBeNull();
    expect((await p2!)?.content).toBe("version-2");
  });

  it("R4: WorkspaceBrowser refetches a file when clicked in the tree after an unused chip prefetch", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const SESSION = "s-r4-browser";
    let fetchCount = 0;
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (path === `/api/sessions/${SESSION}/files` && method === "GET") {
        const dir = query.get("path") ?? "";
        return json({
          path: dir,
          entries:
            dir === ""
              ? [{ name: "note.txt", kind: "file", sizeBytes: 12, mtime: "2026-12-20T00:00:00Z" }]
              : [],
        });
      }
      if (path === `/api/sessions/${SESSION}/files/content` && method === "GET") {
        fetchCount += 1;
        return new Response(`live-content-v${fetchCount}`, {
          headers: { "content-type": "text/plain", etag: `"v${fetchCount}"` },
        });
      }
      return apiError(404, "not_found");
    });

    const scope = { kind: "session" as const, sessionId: SESSION };
    await mount(
      h(AuthProvider, null, h(SignedIn, null, h(WorkspaceBrowser, { scope, active: true }))),
    );
    await waitFor(() => document.querySelector('[data-tree-path="note.txt"]') !== null);

    // An unused chip prefetch runs for click1 (never delivered to WorkspaceBrowser).
    prefetchWorkspaceFile(scope, "note.txt", { path: "note.txt" });
    expect(fetchCount).toBe(1);

    // Later user clicks note.txt in the tree: MUST refetch v2 instead of showing stale v1!
    const row = document.querySelector<HTMLElement>('[data-tree-path="note.txt"]')!;
    await act(async () => {
      row.click();
    });
    await waitFor(() => document.body.textContent?.includes("live-content-v2") === true);
    expect(fetchCount).toBe(2);
  });
});

describe("S8: dockBodyWidthFor & useElementWidth", () => {
  it("computes right, bottom, fullscreen, dragged-width, and sidebar-rail widths from the same dockWidthFor logic", () => {
    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
    resetPanelWidth();
    // Right dock at hostWidth 960 (1280 - 320 sidebar): matches dockWidthFor(panelWidth(), 960) = 474.
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: false,
        hostWidth: 960,
        crowdsChat: false,
      }),
    ).toBe(dockWidthFor(panelWidth(), 960));
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: false,
        hostWidth: 960,
        crowdsChat: false,
      }),
    ).toBe(474);

    // Live dragged/stored panel width (e.g. 420px): respected immediately via shared widthStore.
    setPanelWidth(420);
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: false,
        hostWidth: 1120,
        crowdsChat: false,
      }),
    ).toBe(420);

    // Sidebar stepping down to rail (rightDockCrowdsChat true): returns 0 so ResizeObserver measures post-step.
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: false,
        hostWidth: 760,
        crowdsChat: true,
      }),
    ).toBe(0);

    // Fullscreen right dock spans full hostWidth.
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: true,
        hostWidth: 960,
        crowdsChat: false,
      }),
    ).toBe(960);

    // Bottom dock alone spans full hostWidth.
    expect(
      dockBodyWidthFor({
        position: "bottom",
        merged: false,
        fullscreen: false,
        hostWidth: 1120,
        rightDockVisible: false,
      }),
    ).toBe(1120);

    // Bottom dock beside an open unmerged right dock spans hostWidth - rightWidth.
    expect(
      dockBodyWidthFor({
        position: "bottom",
        merged: false,
        fullscreen: false,
        hostWidth: 1120,
        rightDockVisible: true,
      }),
    ).toBe(1120 - 420);

    // Unmeasured hostWidth returns 0.
    expect(
      dockBodyWidthFor({
        position: "right",
        merged: false,
        fullscreen: false,
        hostWidth: null,
        crowdsChat: false,
      }),
    ).toBe(0);
  });

  it("seeds initialWidth without resetting to 0 and skips redundant rerender when ResizeObserver matches", async () => {
    setNativeBrowserForTest(true);
    let roCallback: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);

    let renders = 0;
    let latestWidth = -1;
    function Probe({ initial }: { initial: number }) {
      const ref = useRef<HTMLDivElement>(null);
      latestWidth = useLiveSize(useElementWidth(ref, initial), (px) => px ?? 0);
      renders += 1;
      return h("div", { ref });
    }

    await mount(h(Probe, { initial: 474 }));
    expect(latestWidth).toBe(474);
    expect(renders).toBe(1);

    // ResizeObserver reports the exact seeded width -> zero extra render.
    await act(async () => {
      roCallback?.(
        [{ borderBoxSize: [{ inlineSize: 474 }] } as unknown as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    });
    expect(renders).toBe(1);
  });

  it("S8: calls flushSync on first measurement whenever measured width differs from seed even within the same narrow/wide mode", async () => {
    setNativeBrowserForTest(true);
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);

    let latestWidth = -1;
    function Probe({ initial }: { initial: number }) {
      const ref = useRef<HTMLDivElement>(null);
      latestWidth = useLiveSize(useElementWidth(ref, initial), (px) => px ?? 0);
      return h("div", { ref, "data-w": String(latestWidth) });
    }

    // Seed 520 (wide), but real measured width is 680 (also wide, e.g. fullscreen/bottom dock).
    await mount(h(Probe, { initial: 520 }));
    expect(document.querySelector("[data-w]")?.getAttribute("data-w")).toBe("520");

    // Fire ResizeObserver WITHOUT wrapping in act(): flushSync MUST commit synchronously inside RO!
    for (const cb of roCallbacks) {
      cb(
        [{ borderBoxSize: [{ inlineSize: 680 }] } as unknown as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    }
    expect(document.querySelector("[data-w]")?.getAttribute("data-w")).toBe("680");
  });
});

describe("a drag of the panel's edge", () => {
  it("renders nothing in the file browser until the panel goes to one column", async () => {
    setNativeBrowserForTest(true);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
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
    const SESSION = "s-drag";
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (path === `/api/sessions/${SESSION}/files` && method === "GET") {
        const dir = query.get("path") ?? "";
        return json({
          path: dir,
          entries:
            dir === ""
              ? [{ name: "guide.md", kind: "file", sizeBytes: 9, mtime: "2026-12-22T00:00:00Z" }]
              : [],
        });
      }
      if (path === `/api/sessions/${SESSION}/files/content` && method === "GET") {
        return new Response("# Guide\n\n## Install\n\nOne paragraph.\n", {
          headers: { "content-type": "text/plain", etag: '"1"' },
        });
      }
      return apiError(404, "not_found");
    });

    let commits = 0;
    await mount(
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            Profiler,
            { id: "files", onRender: () => (commits += 1) },
            h(WorkspaceBrowser, { scope: { kind: "session", sessionId: SESSION }, active: true }),
          ),
        ),
      ),
    );
    await waitFor(() => document.querySelector('[data-tree-path="guide.md"]') !== null);
    await act(async () => {
      document.querySelector<HTMLElement>('[data-tree-path="guide.md"]')!.click();
    });
    const reader = '[data-slot="document-reader-body"]';
    await waitFor(() => document.querySelector(reader)?.textContent?.includes("Install") === true);

    /** One frame of the drag: the browser and everything it holds is told its new width. */
    const drag = (px: number) =>
      act(async () => {
        for (const [el, callbacks] of observed) {
          if (!el.isConnected) continue;
          const wide =
            el.querySelector(reader) !== null && el.querySelector("[data-tree-path]") !== null;
          const entry = {
            target: el,
            borderBoxSize: [{ inlineSize: wide ? px : px - 250, blockSize: 800 }],
            contentRect: { width: wide ? px : px - 250, height: 800 },
          } as unknown as ResizeObserverEntry;
          for (const cb of [...callbacks]) cb([entry], {} as ResizeObserver);
        }
      });
    await drag(700);
    // The reader still settles once after its text is there (its outline); the drag begins after that.
    // Two widths without a commit: React draws a part once more at the first set that changes nothing.
    let before: number;
    do {
      before = commits;
      await drag(700);
      await drag(701);
    } while (commits !== before);
    commits = 0;
    for (let px = 699; px >= 640; px -= 1) await drag(px);
    expect(commits).toBe(0);
    // The same call does reach the browser: under 480 px it has one column.
    await drag(470);
    expect(commits).toBeGreaterThan(0);
  });
});

describe("S6: loadDir refresh never reuses stale in-flight listing", () => {
  it("issues a fresh files.list on refreshAll while an earlier list is in flight and publishes the newer response", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const SESSION = "s-s6-refresh";
    const resolvers: Array<
      (entries: { name: string; kind: "file"; sizeBytes: number; mtime: string }[]) => void
    > = [];
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (
        path === `/api/sessions/${SESSION}/files` &&
        method === "GET" &&
        (query.get("path") ?? "") === ""
      ) {
        const entries = await new Promise<
          { name: string; kind: "file"; sizeBytes: number; mtime: string }[]
        >((resolve) => {
          resolvers.push(resolve);
        });
        return json({ path: "", entries });
      }
      return apiError(404, "not_found");
    });

    const renderBrowser = (reloadSignal: number) =>
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(WorkspaceBrowser, {
            scope: { kind: "session", sessionId: SESSION },
            active: true,
            reloadSignal,
          }),
        ),
      );

    const view = await mount(renderBrowser(0));
    await waitFor(() => resolvers.length === 1);

    // Trigger refreshAll via reloadSignal while Request 1 is still in flight!
    await view.rerender(renderBrowser(1));
    await waitFor(() => resolvers.length === 2);

    // Resolve Request 2 (newer) with fresh.txt, then Request 1 (older) with stale.txt.
    await act(async () => {
      resolvers[1]!([
        { name: "fresh.txt", kind: "file", sizeBytes: 5, mtime: "2026-12-20T00:00:00Z" },
      ]);
    });
    await waitFor(() => document.querySelector('[data-tree-path="fresh.txt"]') !== null);

    await act(async () => {
      resolvers[0]!([
        { name: "stale.txt", kind: "file", sizeBytes: 5, mtime: "2026-12-20T00:00:00Z" },
      ]);
    });
    expect(document.querySelector('[data-tree-path="fresh.txt"]')).not.toBeNull();
    expect(document.querySelector('[data-tree-path="stale.txt"]')).toBeNull();
  });
});

describe("N2: prefetchWorkspaceFile avoids extra ancestor list requests when WorkspaceBrowser is mounted", () => {
  it("prefetches only parentDir and file preview while WorkspaceBrowser is already mounted for the scope", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const SESSION = "s-n2-mounted";
    const listedDirs: string[] = [];
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (path === `/api/sessions/${SESSION}/files` && method === "GET") {
        const dir = query.get("path") ?? "";
        listedDirs.push(dir);
        return json({ path: dir, entries: [] });
      }
      if (path === `/api/sessions/${SESSION}/files/content` && method === "GET") {
        return new Response("hello", {
          headers: { "content-type": "text/plain", etag: '"1"' },
        });
      }
      return apiError(404, "not_found");
    });

    await mount(
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(WorkspaceBrowser, {
            scope: { kind: "session", sessionId: SESSION },
            active: true,
          }),
        ),
      ),
    );
    await waitFor(() => listedDirs.length === 1);
    listedDirs.length = 0;

    // WorkspaceBrowser is already mounted: clicking a deep file chip must NOT prefetch "" or "src".
    prefetchWorkspaceFile({ kind: "session", sessionId: SESSION }, "src/nested/a.ts");
    expect(listedDirs).toEqual(["src/nested"]);
  });
});

describe("N6: DockFrame drops @starting-style entrance class after first transition", () => {
  it("opens from nothing once: after its width has arrived, coming back does not expand again", async () => {
    document.documentElement.style.setProperty("--duration-spring-spatial-default", "315ms");
    try {
      await mount(
        h(DockFrame, {
          position: "right",
          open: true,
          size: "400px",
          contentSize: 400,
          animate: true,
          animateEntrance: true,
          value: "workspace",
          onValueChange: () => {},
          onHide: () => {},
          header: h("div", null, "Header"),
          children: h("div", null, "Body"),
        }),
      );
      const dock = document.querySelector<HTMLElement>('[data-testid="dock"]')!;
      expect(dock.dataset.appear).toBe("true");

      await act(async () => {
        const ev = new Event("transitionend", { bubbles: true }) as TransitionEvent;
        Object.defineProperty(ev, "propertyName", { value: "width" });
        dock.dispatchEvent(ev);
      });
      expect(dock.dataset.appear).toBeUndefined();
    } finally {
      document.documentElement.style.removeProperty("--duration-spring-spatial-default");
    }
  });
});
