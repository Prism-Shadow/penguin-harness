// @vitest-environment jsdom
/**
 * Which pages stay mounted, and that the Files panel comes back as it was: with a conversation come
 * back to and after a quit, in this account only, and fresh once its tab was closed.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthProvider,
  S,
  PageWorkspaceContext,
  usePageWorkspace,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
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
import { resetAllFilesViewSnapshots } from "../files/files-view-state";
import { selectMountedPages, staysOpen } from "../page-workspace/session-mount-cap";
import { WorkspaceBrowser } from "../workspace-browser";

const page = (id: string, kind: OpenPage["kind"]): OpenPage => ({
  id,
  kind,
  title: id,
  path: `/${id.replace(":", "/")}`,
});
const chat = (id: string) => page(`chat:${id}`, "session");

it("mounts the conversation on screen and those still leaving, and every other page", () => {
  const pages = [
    page("settings", "system"),
    chat("a"),
    chat("b"),
    page("app:x", "window"),
    chat("c"),
  ];
  const layout = { visible: ["chat:c"], focus: "chat:c", recent: [] };
  const mounted = (leaving?: string[]) =>
    selectMountedPages(pages, layout, "chat:c", leaving).map((p) => p.id);
  expect(mounted()).toEqual(["settings", "app:x", "chat:c"]);
  expect(mounted(["chat:a", "chat:b"])).toEqual(pages.map((p) => p.id));
});

it("keeps a conversation and a running app when the config file is mended", () => {
  const pages = [chat("a"), chat("new"), page("app:x", "window"), page("settings", "system")];
  expect(pages.filter(staysOpen).map((p) => p.id)).toEqual(["chat:a", "app:x"]);
});

describe("the Files panel come back to", () => {
  const SESSION = "session-files-persist";
  const GUIDE = "docs/guide.md";
  const at = (selector: string) => document.querySelector(selector) !== null;
  const row = (path: string) => `[data-tree-path="${path}"]`;
  const READER = "[data-slot='document-reader-content']";

  function stubFiles(gone = false) {
    const entry = { sizeBytes: 20, mtime: "2026-11-16T00:00:00Z" };
    stubFetch(({ path, query }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      const dir = query.get("path") ?? "";
      if (path === `/api/sessions/${SESSION}/files`)
        return json({
          path: dir,
          entries: [
            dir === ""
              ? { ...entry, name: "docs", kind: "dir" }
              : { ...entry, name: "guide.md", kind: "file" },
          ],
        });
      if (path !== `/api/sessions/${SESSION}/files/content`) return apiError(404, "not_found");
      if (gone) return apiError(404, "path_not_found");
      return new Response("# Guide\n", { headers: { "content-type": "text/plain", etag: '"1"' } });
    });
  }
  const panel = (accountScope = "account-1") =>
    mount(
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            PageWorkspaceContext.Provider,
            { value: { accountScope, scope: "p" } as ReturnType<typeof usePageWorkspace> },
            h(WorkspaceBrowser, {
              scope: { kind: "session", sessionId: SESSION },
              active: true,
              inDock: true,
            }),
          ),
        ),
      ),
    );
  async function readGuide() {
    const mounted = await panel();
    await waitFor(() => at(row("docs")));
    await click(document.querySelector(row("docs"))!);
    await waitFor(() => at(row(GUIDE)));
    await click(document.querySelector(row(GUIDE))!);
    await waitFor(() => at(READER));
    return mounted;
  }
  /** The window goes without unmounting anything first; the next one has only what was stored. */
  async function quit() {
    window.dispatchEvent(new Event("pagehide"));
    const stored = Object.entries({ ...localStorage });
    await unmountAll();
    resetAllFilesViewSnapshots();
    localStorage.clear();
    for (const [key, value] of stored) localStorage.setItem(key, value);
  }

  beforeEach(() => {
    resetAllFilesViewSnapshots();
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    stubFiles();
  });
  afterEach(async () => {
    await unmountAll();
    vi.unstubAllGlobals();
  });

  it("shows the file it showed after a quit, in this account only", async () => {
    await readGuide();
    await quit();
    const again = await panel();
    await waitFor(() => at(READER));
    expect(at(row(GUIDE))).toBe(true);
    await again.unmount();
    await panel("account-2");
    await waitFor(() => at(row("docs")));
    expect(at(row(GUIDE))).toBe(false);
  });

  it("says that the file is gone when it was deleted meanwhile", async () => {
    await readGuide();
    await quit();
    stubFiles(true);
    await panel();
    await waitFor(() => document.body.textContent!.includes(S.files.previewGone));
  });

  it("is as it was after another conversation, and fresh once its tab was closed", async () => {
    setDockScope(SESSION);
    openPanel("workspace");
    const first = await readGuide();
    setDockScope("session-other");
    await first.unmount();
    setDockScope(SESSION);
    const second = await panel();
    await waitFor(() => at(row(GUIDE)) && at(READER));
    removeTab(tabKey({ kind: "panel", panel: "workspace" }));
    await second.unmount();
    openPanel("workspace");
    await panel();
    await waitFor(() => at(row("docs")));
    expect([at(row(GUIDE)), at(READER)]).toEqual([false, false]);
  });
});
