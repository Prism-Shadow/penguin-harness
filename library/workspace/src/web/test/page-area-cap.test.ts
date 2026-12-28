// @vitest-environment jsdom
/**
 * Session mount cap (`selectMountedPages`) and Files panel view persistence (`files-view-state`
 * + `WorkspaceBrowser` in-dock unmount/remount, and after the window loads again).
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthProvider,
  S,
  PageWorkspaceContext,
  filesScopeKey,
  usePageWorkspace,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
import {
  MAX_MOUNTED_SESSIONS,
  selectMountedPages,
  staysOpen,
} from "@prismshadow/penguin-library-workspace/web/page-workspace/session-mount-cap";
import {
  readFilesViewSnapshot,
  resetAllFilesViewSnapshots,
} from "@prismshadow/penguin-library-workspace/web/files/files-view-state";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import {
  openPanel,
  removeTab,
  setDockScope,
  tabKey,
} from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

const sessionPage = (id: string): OpenPage => ({
  id: `chat:${id}`,
  kind: "session",
  title: id,
  path: `/chat/${id}`,
});

const appPage = (id: string): OpenPage => ({
  id: `app:${id}`,
  kind: "window",
  title: id,
  path: `/app/${id}`,
});

const systemPage = (id: string): OpenPage => ({
  id,
  kind: "system",
  title: id,
  path: `/${id}`,
});

describe("selectMountedPages", () => {
  it("keeps the active session at rest (plus any lingering exit session) while keeping all non-session pages in original order", () => {
    const pages: OpenPage[] = [
      systemPage("settings"),
      sessionPage("s1"),
      sessionPage("s2"),
      appPage("wb1"),
      sessionPage("s3"),
      sessionPage("s4"),
      sessionPage("s5"),
    ];
    const layout = {
      visible: ["chat:s5"],
      focus: "chat:s5",
      recent: ["chat:s5", "chat:s2", "chat:s4", "chat:s3", "chat:s1"],
    };

    expect(MAX_MOUNTED_SESSIONS).toBe(1);
    // At rest: only active session s5 + non-session pages stay mounted.
    const mountedAtRest = selectMountedPages(pages, layout, "chat:s5");
    expect(mountedAtRest.map((p) => p.id)).toEqual(["settings", "app:wb1", "chat:s5"]);

    // While s2's exit fade is running: s2 stays mounted alongside s5 in original order.
    const mountedMidFade = selectMountedPages(
      pages,
      layout,
      "chat:s5",
      MAX_MOUNTED_SESSIONS,
      "chat:s2",
    );
    expect(mountedMidFade.map((p) => p.id)).toEqual(["settings", "chat:s2", "app:wb1", "chat:s5"]);
  });

  it("supports larger caps and returns all pages untouched when session count is at or below the cap", () => {
    const pages: OpenPage[] = [sessionPage("s1"), sessionPage("s2"), appPage("wb1")];
    const layout = { visible: ["chat:s2"], focus: "chat:s2", recent: ["chat:s2", "chat:s1"] };
    expect(selectMountedPages(pages, layout, "chat:s2", 2).map((p) => p.id)).toEqual([
      "chat:s1",
      "chat:s2",
      "app:wb1",
    ]);
  });

  it("never drops a currently visible or focused session even if layout.recent is empty", () => {
    const pages: OpenPage[] = [sessionPage("s1"), sessionPage("s2"), sessionPage("s3")];
    const layout = { visible: ["chat:s1"], focus: "chat:s1", recent: [] };
    const mounted = selectMountedPages(pages, layout, "chat:s1");
    expect(mounted.map((p) => p.id)).toEqual(["chat:s1"]);
  });

  it("N4: retains multiple lingering sessions simultaneously on fast A -> B -> C switches", () => {
    const pages: OpenPage[] = [sessionPage("s1"), sessionPage("s2"), sessionPage("s3")];
    const layout = {
      visible: ["chat:s3"],
      focus: "chat:s3",
      recent: ["chat:s3", "chat:s2", "chat:s1"],
    };
    // Passing an array/set of lingering ids keeps both s1 and s2 mounted until each fade ends.
    const mounted = selectMountedPages(pages, layout, "chat:s3", MAX_MOUNTED_SESSIONS, [
      "chat:s1",
      "chat:s2",
    ]);
    expect(mounted.map((p) => p.id)).toEqual(["chat:s1", "chat:s2", "chat:s3"]);
  });
});

describe("staysOpen", () => {
  it("keeps a conversation and a running app when the config file is mended, and starts a draft and a page of settings over", () => {
    const pages = [sessionPage("s1"), sessionPage("new"), appPage("wb1"), systemPage("settings")];
    expect(pages.filter(staysOpen).map((p) => p.id)).toEqual(["chat:s1", "app:wb1"]);
  });
});

describe("WorkspaceBrowser view persistence across dock unmount + remount", () => {
  const SESSION = "session-files-persist";
  const fakeWorkspace = {
    accountScope: "acct-1",
    scope: "proj-1",
    layout: { pages: [], visible: [], focus: null, recent: [], minimized: [] },
    current: null,
  } as unknown as NonNullable<ReturnType<typeof usePageWorkspace>>;

  function stubFiles(gone: readonly string[] = []) {
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      const base = `/api/sessions/${SESSION}/files`;
      if (path === base && method === "GET") {
        const dir = query.get("path") ?? "";
        if (dir === "") {
          return json({
            path: "",
            entries: [
              { name: "docs", kind: "dir", sizeBytes: 0, mtime: "2026-11-16T00:00:00Z" },
              { name: "README.md", kind: "file", sizeBytes: 20, mtime: "2026-11-16T00:00:00Z" },
            ],
          });
        }
        if (dir === "docs") {
          return json({
            path: "docs",
            entries: [
              { name: "guide.md", kind: "file", sizeBytes: 25, mtime: "2026-11-16T00:00:00Z" },
            ],
          });
        }
      }
      if (path === `${base}/content` && gone.includes(query.get("path") ?? ""))
        return apiError(404, "path_not_found");
      if (path === `${base}/content` && method === "GET") {
        return new Response("# Guide\n\nBody text.\n", {
          headers: { "content-type": "text/plain", etag: 'W/"1"' },
        });
      }
      return apiError(404, "not_found");
    });
  }

  beforeEach(() => {
    resetAllFilesViewSnapshots();
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
  });

  afterEach(async () => {
    await unmountAll();
    resetAllFilesViewSnapshots();
    vi.unstubAllGlobals();
  });

  it("restores expanded folders, selected file, and rendered/source view when mounted inDock inside PageWorkspace", async () => {
    stubFiles();
    const dockedBrowser = () =>
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            PageWorkspaceContext.Provider,
            { value: fakeWorkspace },
            h(WorkspaceBrowser, {
              scope: { kind: "session", sessionId: SESSION },
              active: true,
              inDock: true,
            }),
          ),
        ),
      );

    const m1 = await mount(dockedBrowser());
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    await click(document.querySelector('[data-tree-path="docs"]')!);
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await click(document.querySelector('[data-tree-path="docs/guide.md"]')!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);

    // Switch Markdown preview to Source view.
    const sourceRadio = [...document.querySelectorAll<HTMLButtonElement>("[role='radio']")].find(
      (b) => b.getAttribute("aria-checked") === "false",
    );
    expect(sourceRadio).toBeDefined();
    await click(sourceRadio!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") === null);

    await m1.unmount();

    const snap = readFilesViewSnapshot(
      "acct-1:proj-1",
      filesScopeKey({ kind: "session", sessionId: SESSION }),
    );
    expect(snap).not.toBeNull();
    expect(snap!.expanded).toContain("docs");
    expect(snap!.selectedPath).toBe("docs/guide.md");
    expect(snap!.richView).toBe("source");

    // Remount after eviction: docs is re-expanded and docs/guide.md reopens in source view.
    await mount(dockedBrowser());
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await waitFor(() => {
      const checked = [...document.querySelectorAll<HTMLButtonElement>("[role='radio']")].find(
        (b) => b.getAttribute("aria-checked") === "true",
      );
      return (
        checked !== undefined &&
        checked.textContent !== "" &&
        document.querySelector("[data-slot='document-reader-content']") === null
      );
    });
  });

  it("does not leak state across standalone mounts outside PageWorkspace", async () => {
    stubFiles();
    const standalone = () =>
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
      );

    const m1 = await mount(standalone());
    await waitFor(() => document.querySelector('[data-tree-path="README.md"]') !== null);
    await click(document.querySelector('[data-tree-path="README.md"]')!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);
    await m1.unmount();

    // Fresh standalone mount starts with no selected file.
    await mount(standalone());
    await waitFor(() => document.querySelector('[data-tree-path="README.md"]') !== null);
    expect(document.querySelector("[data-slot='document-reader-content']")).toBeNull();
  });

  /** The window loads again: what it held is gone, what it stored is there. */
  function reload() {
    const stored = Object.entries({ ...localStorage });
    resetAllFilesViewSnapshots();
    for (const [key, value] of stored) localStorage.setItem(key, value);
  }
  const docked = (workspace = fakeWorkspace) =>
    h(
      AuthProvider,
      null,
      h(
        SignedIn,
        null,
        h(
          PageWorkspaceContext.Provider,
          { value: workspace },
          h(WorkspaceBrowser, {
            scope: { kind: "session", sessionId: SESSION },
            active: true,
            inDock: true,
          }),
        ),
      ),
    );
  /** Opens docs/guide.md, then the window goes without unmounting anything first, as in a quit. */
  async function readGuideAndQuit() {
    await mount(docked());
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    await click(document.querySelector('[data-tree-path="docs"]')!);
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await click(document.querySelector('[data-tree-path="docs/guide.md"]')!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);
    window.dispatchEvent(new Event("pagehide"));
    const atQuit = Object.entries({ ...localStorage });
    await unmountAll();
    localStorage.clear();
    for (const [key, value] of atQuit) localStorage.setItem(key, value);
    reload();
  }

  it("shows the file it showed after a quit, in this account only", async () => {
    stubFiles();
    await readGuideAndQuit();
    const again = await mount(docked());
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);
    expect(document.querySelector('[data-tree-path="docs/guide.md"]')).not.toBeNull();
    await again.unmount();
    await mount(docked({ ...fakeWorkspace, accountScope: "acct-2" } as never));
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    expect(document.querySelector('[data-tree-path="docs/guide.md"]')).toBeNull();
  });

  it("says that the file is gone when it was deleted meanwhile", async () => {
    stubFiles();
    await readGuideAndQuit();
    stubFiles(["docs/guide.md"]);
    await mount(docked());
    await waitFor(() => document.body.textContent!.includes(S.files.previewGone));
    expect(document.querySelector(`button[aria-label="${S.files.download}"]`)).toBeNull();
  });

  it("S3: survives a session switch (dock scope changes) while starting fresh when the Files tab is closed and re-added", async () => {
    stubFiles();
    const dockedBrowser = () =>
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            PageWorkspaceContext.Provider,
            { value: fakeWorkspace },
            h(WorkspaceBrowser, {
              scope: { kind: "session", sessionId: SESSION },
              active: true,
              inDock: true,
            }),
          ),
        ),
      );

    // 1. Open Files tab in SESSION's dock scope and interact with it.
    setDockScope(SESSION);
    openPanel("workspace");
    const m1 = await mount(dockedBrowser());
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    await click(document.querySelector('[data-tree-path="docs"]')!);
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await click(document.querySelector('[data-tree-path="docs/guide.md"]')!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);

    // 2. Switch to another session (dock scope moves to s-other BEFORE eviction unmounts SESSION).
    setDockScope("session-other");
    await m1.unmount();

    // Return to SESSION: state MUST survive the session switch!
    setDockScope(SESSION);
    const m2 = await mount(dockedBrowser());
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);

    // 3. Now explicitly CLOSE the Workspace tab (×) while on SESSION, unmounting WorkspaceBrowser.
    removeTab(tabKey({ kind: "panel", panel: "workspace" }));
    await m2.unmount();

    // Re-add the Workspace tab: MUST start fresh (no selected file, docs collapsed)!
    openPanel("workspace");
    await mount(dockedBrowser());
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    expect(document.querySelector('[data-tree-path="docs/guide.md"]')).toBeNull();
    expect(document.querySelector("[data-slot='document-reader-content']")).toBeNull();
  });

  it("R3: re-picking a draft's folder in place starts the Files panel fresh without restoring folder A's old tree or selection", async () => {
    stubFetch(async ({ method, path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      const wsBase = "/api/projects/proj-1/workspace-files";
      if (path === wsBase && method === "GET") {
        const ws = query.get("workspace") ?? "";
        const dir = query.get("path") ?? "";
        if (ws === "/tmp/folder-a" && dir === "") {
          return json({
            path: "",
            entries: [{ name: "docs", kind: "dir", sizeBytes: 0, mtime: "2026-11-16T00:00:00Z" }],
          });
        }
        if (ws === "/tmp/folder-a" && dir === "docs") {
          return json({
            path: "docs",
            entries: [
              { name: "guide.md", kind: "file", sizeBytes: 25, mtime: "2026-11-16T00:00:00Z" },
            ],
          });
        }
        if (ws === "/tmp/folder-b" && dir === "") {
          return json({
            path: "",
            entries: [
              { name: "other.txt", kind: "file", sizeBytes: 10, mtime: "2026-11-16T00:00:00Z" },
            ],
          });
        }
      }
      if (path === `${wsBase}/content` && method === "GET") {
        return new Response("# Folder A guide\n", {
          headers: { "content-type": "text/plain", etag: 'W/"1"' },
        });
      }
      return apiError(404, "not_found");
    });

    const renderDraftFolder = (workspace: string) =>
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            PageWorkspaceContext.Provider,
            { value: fakeWorkspace },
            h(WorkspaceBrowser, {
              scope: { kind: "workspace", projectId: "proj-1", workspace, machineId: null },
              active: true,
              inDock: true,
            }),
          ),
        ),
      );

    setDockScope("new");
    openPanel("workspace");
    const view = await mount(renderDraftFolder("/tmp/folder-a"));
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    await click(document.querySelector('[data-tree-path="docs"]')!);
    await waitFor(() => document.querySelector('[data-tree-path="docs/guide.md"]') !== null);
    await click(document.querySelector('[data-tree-path="docs/guide.md"]')!);
    await waitFor(() => document.querySelector("[data-slot='document-reader-content']") !== null);

    // Re-pick folder B in place, then re-pick folder A in place: folder A MUST start fresh!
    await view.rerender(renderDraftFolder("/tmp/folder-b"));
    await waitFor(() => document.querySelector('[data-tree-path="other.txt"]') !== null);
    await view.rerender(renderDraftFolder("/tmp/folder-a"));
    await waitFor(() => document.querySelector('[data-tree-path="docs"]') !== null);
    expect(document.querySelector('[data-tree-path="docs/guide.md"]')).toBeNull();
    expect(document.querySelector("[data-slot='document-reader-content']")).toBeNull();
  });
});
