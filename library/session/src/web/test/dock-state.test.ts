/**
 * The dock store (features/dock/dock-state.ts): two docks (right and bottom) of uniform tabs —
 * singleton panels, the terminal panel among them — scoped per conversation, the way browser
 * windows manage their own tabs. The module reads localStorage at import time, so the storage
 * is installed first (for the whole file: a reload reads it back) and the module imported after.
 *
 * - A panel opens as a right-dock tab by default and stays a singleton: opening it in the other
 *   dock moves the tab, and reopening shows it where it lives; the scheduled-tasks panel and the
 *   built-in browser open like any other. Closing a tab removes it, and closing the last one
 *   leaves the dock open on its start page, which the dock's own × still puts away.
 * - An open dock with no tabs is visible (its start page); toggling a dock closed keeps its tabs.
 *   Below the breakpoint one toggle stands for both: it opens the bottom dock, and puts both away.
 * - A panel with no tab yet lands in the dock asked for, else at its own default edge (the
 *   terminal's is the bottom), and stays one tab; the shell the terminal panel shows is kept per
 *   conversation.
 * - The whole arrangement switches with the Session and comes back on return; a placeholder
 *   scope's arrangement passes to the first Session chosen (a draft's to the Session it becomes,
 *   never clobbering, and only the draft's own even when the send finishes after the user moved
 *   to another conversation); the handoff says whether the user is still on the draft, which is
 *   what decides whether the route follows to the new Session.
 * - A tab moves to the other dock and activates there (the only tab closes its source dock); a
 *   whole dock moves, merging after the target's tabs; a strip reorders only with a complete,
 *   matching key list.
 * - The panel toggle (Ctrl+`) reports a missing tab so the caller opens the panel, hides the
 *   shown panel's dock and restores it, and brings the panel to the front when another tab
 *   covers it.
 * - A Session tool docked in a panel's place counts as that panel open in its own conversation
 *   (not in another) until it is detached, exactly as the panel's own tab does.
 * - Given Files, an app and the App Center docked in a conversation, a reload shows the same tabs
 *   by their names, the same one in front, each with the address its page was left at; a tool
 *   still stands for its panel. A tab closed before the reload stays closed, and a page nothing
 *   was kept of leaves the arrangement as it was before it came.
 * - Given two conversations with pages, each gets its own back, a machine-qualified window's
 *   too, and coming back a page says so to nobody but the conversation that holds it.
 * - Given more stored conversations than are kept, the least recently touched go, and none of them
 *   takes a window's docks along.
 * - Given a stored page that is not one of this app's (another address, kind or key), its tab is
 *   dropped, not the dock.
 * - Given a page tab in front, it is the page to open; behind another tab, or in a dock put
 *   away, it is not.
 * - Each scope's arrangement round-trips across a reload, the terminal's shown shell included
 *   (sizes are one preference); a stored tab key that is no well-formed id is dropped, not the
 *   dock, while a well-formed id nothing has registered (a plugin's panel not loaded yet) is kept;
 *   a malformed entry reads as empty docks.
 * - Given an arrangement stored with a tab per shell (`terminal:<id>`, before the terminal became
 *   one panel), each dock's first one reads back as the terminal panel's tab in its place, the
 *   shell it showed stays shown, and the right dock's copy wins; a draft's arrangement loses them.
 * - Scope switches and moves are instant (no animation); toggles animate.
 * - There is one view per open dock; a hidden dock keeps its view to stay mounted on, an empty
 *   one has none.
 * - At most one surface is fullscreen, and only an open dock with tabs enters it. It lasts while
 *   that dock is open and no dock it covers comes forward: the right dock's cover is its own row,
 *   so the bottom dock opening or activating leaves it, while the bottom dock's cover reaches the
 *   right dock, so the right dock opening or activating ends it. Hiding the surface ends either;
 *   switching tabs within it does not, nor does closing its last tab, which leaves its start page
 *   at full screen.
 * - An app page closed in its dock leaves the dock open, on its start page when it was the last
 *   tab; one moved away, or one that stood in for a panel the conversation already had, puts the
 *   dock back as it was before the page came.
 * - A page (an app, App Center, a Session tool) opens in the dock that asked for it, else where it
 *   stands, itself or the panel it stands in for, else in the dock of the page it was asked from;
 *   the right dock is for a page nobody placed. A dock it leaves empty goes away.
 * - A dock the user put away (toolbar toggle, its ×, Ctrl+`) stays away while its Session tool
 *   only comes back with the conversation — switching back, a reload, the tool's definition
 *   arriving — and through the tool leaving again; the user asking for the tool, or opening the
 *   dock, brings it forward, after which a switch back shows the tool as before. A conversation
 *   and its machine-qualified window share which docks are put away, not their tabs.
 * - Where the shell has no room for the right dock beside its sidebar, a conversation that comes
 *   with it open comes with it kept back: open in the record and in storage, off screen until its
 *   toggle, a panel asked for or a window with room brings it. So is a panel the app opens by
 *   itself, unless the dock is on screen already. The page the app came up with, a dock with room
 *   and a draft's hand-over keep nothing back.
 * - Where there is no room for both, a sidebar opened by hand takes the right dock's place, also
 *   after a reload; the dock keeps its tabs and comes back with its toggle, with a window that has
 *   room, or as the sidebar is put away by hand.
 * - Given Sessions with different fullscreen docks, switching away and back restores each one's
 *   fullscreen without applying it to a new Session; explicitly exiting stays exited on return.
 * - Given a fullscreen draft, its first send hands fullscreen to the new Session, but never
 *   overwrites an existing Session's fullscreen. A new draft starts at normal size.
 * - Given fullscreen docks, reloading restores their tabs and sizes at normal size.
 * - Given fullscreen docks in several Sessions, crossing the narrow breakpoint clears all of
 *   them; fullscreen chosen in the merged view still survives switching Sessions. The docks land
 *   at once there, as after any other move of a tab to the other edge.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

let dock: typeof import("@prismshadow/penguin-library-session/web/dock/dock-state");

beforeAll(async () => {
  // Not vi.stubGlobal: the package config unstubs globals before every test, and the module
  // (and the reload below) must keep reading this one storage for the whole file.
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: memoryStorage(),
  });
  dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
});

let scopeSeq = 0;
/** A fresh, never-used conversation scope per test — scopes are the isolation boundary. */
beforeEach(() => {
  scopeSeq += 1;
  dock.setDockScope(`test-session-${scopeSeq}`);
});

describe("panel tabs", () => {
  it("opens a panel as a right-dock tab by default and shows it", () => {
    dock.openPanel("workspace");
    expect(dock.panelDock("workspace")).toBe("right");
    expect(dock.isDockVisible("right")).toBe(true);
    expect(dock.dockActiveKey("right")).toBe("workspace");
    expect(dock.isTabShown("workspace")).toBe(true);
  });

  it("keeps panels singletons: opening in the other dock MOVES the tab", () => {
    dock.openPanel("memory", "right");
    dock.openPanel("memory", "bottom");
    expect(dock.panelDock("memory")).toBe("bottom");
    expect(dock.dockTabs("right")).toHaveLength(0);
    expect(dock.dockTabs("bottom")).toHaveLength(1);
  });

  it("reopens a panel where its tab already lives instead of moving it home", () => {
    dock.openPanel("agents", "bottom");
    dock.openPanel("workspace", "bottom");
    dock.openPanel("agents"); // no position: the existing bottom tab activates
    expect(dock.panelDock("agents")).toBe("bottom");
    expect(dock.dockActiveKey("bottom")).toBe("agents");
  });

  it("opens the scheduled-tasks panel like any other", () => {
    dock.openPanel("schedules", "right");
    expect(dock.panelDock("schedules")).toBe("right");
    expect(dock.dockActiveKey("right")).toBe("schedules");
  });

  it("opens the built-in browser like any other", () => {
    dock.openPanel("builtin-browser");
    expect(dock.panelDock("builtin-browser")).toBe("right");
    expect(dock.isTabShown("builtin-browser")).toBe(true);
  });

  it("closing a panel tab removes it; the last one leaves the dock open on its start page", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    dock.closePanel("memory");
    expect(dock.panelDock("memory")).toBeNull();
    expect(dock.dockActiveKey("right")).toBe("workspace");
    expect(dock.isDockVisible("right")).toBe(true);
    dock.closePanel("workspace");
    expect(dock.isDockVisible("right")).toBe(true);
    expect(dock.dockViews()).toEqual([
      { position: "right", merged: false, tabs: [], activeKey: null },
    ]);
    // Only the dock's own controls put it away.
    dock.hideView(dock.dockViews()[0]!);
    expect(dock.isDockVisible("right")).toBe(false);
  });
});

describe("the toolbar's dock toggles and the picker", () => {
  it("an open dock with no tabs is visible (the picker state)", () => {
    expect(dock.isDockVisible("right")).toBe(false);
    dock.toggleDock("right");
    expect(dock.isDockVisible("right")).toBe(true);
    expect(dock.dockTabs("right")).toHaveLength(0);
    expect(dock.dockViews()).toEqual([
      { position: "right", merged: false, tabs: [], activeKey: null },
    ]);
    dock.toggleDock("right");
    expect(dock.isDockVisible("right")).toBe(false);
  });

  it("toggling a dock closed keeps its tabs for the next open", () => {
    dock.openPanel("workspace", "bottom");
    dock.toggleDock("bottom");
    expect(dock.isDockVisible("bottom")).toBe(false);
    expect(dock.dockTabs("bottom")).toHaveLength(1);
    dock.toggleDock("bottom");
    expect(dock.dockActiveKey("bottom")).toBe("workspace");
  });

  it("the narrow layout's one toggle opens the bottom dock and puts both away", () => {
    dock.toggleDock("right");
    expect(dock.mergedDockOpen()).toBe(true);
    dock.toggleMergedView();
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.isDockVisible("bottom")).toBe(false);
    expect(dock.mergedDockOpen()).toBe(false);
    dock.toggleMergedView();
    expect(dock.isDockVisible("bottom")).toBe(true);
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.mergedDockOpen()).toBe(true);
  });
});

describe("the terminal panel", () => {
  it("lands where it is asked, else on the right, and stays one tab", () => {
    dock.openPanel("terminal");
    expect(dock.panelDock("terminal")).toBe("right");
    dock.openPanel("workspace", "right");
    dock.openPanel("terminal"); // reopening shows it where it lives
    expect(dock.dockTabs("right").map(dock.tabKey)).toEqual(["terminal", "workspace"]);
    expect(dock.dockActiveKey("right")).toBe("terminal");
    dock.openPanel("terminal", "bottom"); // a dock asking for it moves it there
    expect(dock.panelDock("terminal")).toBe("bottom");
  });

  it("gives way to the edge a plugin names for its panel, until that has a tab", () => {
    dock.openPanel("notes", undefined, "bottom");
    expect(dock.panelDock("notes")).toBe("bottom");
    dock.openPanel("notes", "right");
    dock.openPanel("notes", undefined, "bottom");
    expect(dock.panelDock("notes")).toBe("right");
  });

  it("keeps the shell it shows per conversation", () => {
    const a = `scope-shell-a-${scopeSeq}`;
    dock.setDockScope(a);
    dock.openPanel("terminal");
    dock.setShownShell("t2");
    dock.setDockScope(`scope-shell-b-${scopeSeq}`);
    expect(dock.shownShell()).toBeNull();
    dock.setDockScope(a);
    expect(dock.shownShell()).toBe("t2");
  });
});

describe("conversation scopes (each window manages its own tabs)", () => {
  it("switches the whole arrangement with the Session, and restores it on return", () => {
    const a = `scope-a-${scopeSeq}`;
    const b = `scope-b-${scopeSeq}`;
    dock.setDockScope(a);
    dock.openPanel("workspace", "right");
    dock.openPanel("terminal", "bottom");

    // A conversation that never arranged anything shows nothing.
    dock.setDockScope(b);
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.isDockVisible("bottom")).toBe(false);
    expect(dock.panelDock("terminal")).toBeNull();

    // B's own arrangement never leaks into A's, and A's comes back intact.
    dock.openPanel("memory", "bottom");
    dock.setDockScope(a);
    expect(dock.panelDock("workspace")).toBe("right");
    expect(dock.panelDock("memory")).toBeNull();
    expect(dock.panelDock("terminal")).toBe("bottom");
  });

  it("hands a placeholder-scope arrangement to the first Session chosen", () => {
    dock.setDockScope(null); // ~none: /chat before it resolves to a conversation
    dock.openPanel("trace", "bottom");
    dock.setDockScope(`scope-resolved-${scopeSeq}`);
    expect(dock.panelDock("trace")).toBe("bottom");
    // Moved, not copied: going back off-conversation shows nothing.
    dock.setDockScope(null);
    expect(dock.panelDock("trace")).toBeNull();
  });

  it("adoptDockScope moves a draft's arrangement to the born Session, never clobbering", () => {
    const draft = `new-${scopeSeq}`;
    const born = `scope-born-${scopeSeq}`;
    dock.setDockScope(draft);
    dock.openPanel("workspace", "right");
    // Still on the draft: the docks follow, and the caller takes the route along.
    expect(dock.adoptDockScope(draft, born)).toBe(true);
    expect(dock.currentDockScope()).toBe(born);
    expect(dock.panelDock("workspace")).toBe("right");
    // The next draft starts clean rather than inheriting it.
    dock.setDockScope(draft);
    expect(dock.panelDock("workspace")).toBeNull();

    // Never clobbers a Session that already has an arrangement of its own.
    const owner = `scope-owner-${scopeSeq}`;
    dock.setDockScope(owner);
    dock.openPanel("memory", "bottom");
    dock.setDockScope(draft);
    dock.openPanel("trace", "right");
    dock.adoptDockScope(draft, owner);
    expect(dock.panelDock("memory")).toBe("bottom");
    expect(dock.panelDock("trace")).toBeNull();
  });

  it("adoptDockScope finishing after the user moved on hands over the draft's docks, not the ones on screen", () => {
    const draft = `new-late-${scopeSeq}`;
    const elsewhere = `scope-elsewhere-${scopeSeq}`;
    const born = `scope-born-late-${scopeSeq}`;
    dock.setDockScope(draft);
    dock.openPanel("builtin-browser", "right");
    // The first send is still on its way when the user opens another conversation.
    dock.setDockScope(elsewhere);
    dock.openPanel("memory", "bottom");
    // Moved on: no follow, so the caller leaves the route where the user went.
    expect(dock.adoptDockScope(draft, born)).toBe(false);
    expect(dock.currentDockScope()).toBe(elsewhere);
    expect(dock.panelDock("memory")).toBe("bottom");
    expect(dock.panelDock("builtin-browser")).toBeNull();
    dock.setDockScope(born);
    expect(dock.panelDock("builtin-browser")).toBe("right");
    expect(dock.panelDock("memory")).toBeNull();
    // Moved, not copied: the next draft starts clean.
    dock.setDockScope(draft);
    expect(dock.panelDock("builtin-browser")).toBeNull();
  });

  it("adoptDockScope leaves a new draft page of the same Project alone when the sending one has closed", () => {
    const draft = `new-again-${scopeSeq}`;
    const born = `scope-born-again-${scopeSeq}`;
    dock.setDockScope(draft);
    dock.openPanel("trace", "bottom");
    // The user opened a fresh draft (same scope) before the first send returned.
    expect(dock.adoptDockScope(draft, born, false)).toBe(false);
    expect(dock.currentDockScope()).toBe(draft);
    expect(dock.panelDock("trace")).toBe("bottom");
    dock.setDockScope(born);
    expect(dock.panelDock("trace")).toBeNull();
  });
});

describe("moving", () => {
  it("moves a single tab to the other dock and activates it there", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    dock.moveTab("workspace", "bottom");
    expect(dock.panelDock("workspace")).toBe("bottom");
    expect(dock.dockActiveKey("bottom")).toBe("workspace");
    // The source dock moved on to its remaining tab.
    expect(dock.dockActiveKey("right")).toBe("memory");
  });

  it("moving the only tab closes its source dock instead of leaving an empty surface", () => {
    dock.openPanel("workspace", "right");
    dock.moveTab("workspace", "bottom");
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.isDockVisible("bottom")).toBe(true);
  });

  it("moves a whole dock, merging after the target's own tabs and keeping the shown tab", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "bottom");
    dock.moveDock("right", "bottom");
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.dockTabs("bottom").map(dock.tabKey)).toEqual(["memory", "workspace"]);
    expect(dock.dockActiveKey("bottom")).toBe("workspace");
  });

  it("reorders a dock's strip only with a complete, matching key list", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    dock.reorderDock("right", ["memory", "workspace"]);
    expect(dock.dockTabs("right").map(dock.tabKey)).toEqual(["memory", "workspace"]);
    // A stale drag (a key that no longer exists) changes nothing.
    dock.reorderDock("right", ["memory", "trace"]);
    expect(dock.dockTabs("right").map(dock.tabKey)).toEqual(["memory", "workspace"]);
  });
});

describe("the panel toggle (Ctrl+`)", () => {
  it("reports a missing tab so the caller opens the panel, then hides and restores", () => {
    expect(dock.togglePanelShown("terminal")).toBe(false);
    dock.openPanel("terminal", "bottom");
    expect(dock.togglePanelShown("terminal")).toBe(true); // shown → hidden
    expect(dock.isDockVisible("bottom")).toBe(false);
    expect(dock.togglePanelShown("terminal")).toBe(true); // hidden → shown again
    expect(dock.isDockVisible("bottom")).toBe(true);
    expect(dock.dockActiveKey("bottom")).toBe("terminal");
  });

  it("brings the panel to the front when another tab covers it, instead of hiding", () => {
    dock.openPanel("terminal", "bottom");
    dock.openPanel("workspace", "bottom"); // workspace now shown, the terminal behind it
    expect(dock.togglePanelShown("terminal")).toBe(true);
    expect(dock.dockActiveKey("bottom")).toBe("terminal");
    expect(dock.isDockVisible("bottom")).toBe(true);
  });
});

describe("persistence", () => {
  it("keeps temporary application tabs in the window and preserves the saved panel selection", async () => {
    const owner = dock.currentDockScope();
    dock.openPanel("memory", "right");
    dock.openPanel("agents", "right");
    dock.activateTab("memory");
    dock.openPanel(":app:penguin_support/support", "right");
    expect(dock.dockActiveKey("right")).toBe(":app:penguin_support/support");
    dock.setDockScope("temporary-app-other");
    dock.setDockScope(owner);
    expect(dock.dockActiveKey("right")).toBe(":app:penguin_support/support");
    vi.resetModules();
    dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    dock.setDockScope(owner);
    expect(dock.dockActiveKey("right")).toBe("memory");
    expect(dock.dockTabs("right").map(dock.tabKey)).toEqual(["memory", "agents"]);
  });
  describe("the pages in the docks", () => {
    const files = {
      id: "app:session-tool/workspace/p//s",
      kind: "system",
      title: "Files",
      path: "/session-tools/workspace?project=p&session=s",
    } as const;
    const board = {
      id: "app:lead/board",
      kind: "window",
      title: "Board",
      path: "/apps?app=lead/board",
    } as const;
    const catalog = {
      id: "catalog",
      kind: "catalog",
      title: "App Center",
      path: "/apps",
      catalogDock: true,
    } as const;
    const key = (page: { id: string }) => ":" + page.id;
    async function reload(owner: string, windowKey?: string) {
      vi.resetModules();
      dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
      dock.setDockScope(owner, windowKey);
    }
    function dockPages() {
      dock.openDockPage(key(files), "workspace");
      dock.keepDockPage(files, "p");
      for (const page of [board, catalog]) {
        dock.openDockPage(key(page), null);
        dock.keepDockPage(page, "p");
      }
    }

    it("come back after a reload with what they showed, and one closed before it does not", async () => {
      const owner = dock.currentDockScope();
      dockPages();
      dock.activateTab(key(board));
      const moved = { ...board, title: "Board: today", path: "/apps?app=lead/board&at=today" };
      dock.keepDockPage(moved, "p");
      dock.closeDockPage(key(catalog));
      await reload(owner);
      expect(dock.dockTabs("right").map(dock.tabKey)).toEqual([key(files), key(board)]);
      expect(dock.isTabShown(key(board))).toBe(true);
      expect(dock.keptDockPage(key(board))).toEqual({ ...moved, projectId: "p" });
      expect(dock.keptDockPage(key(files))).toEqual({ ...files, projectId: "p" });
      expect(dock.isPanelOpen("workspace")).toBe(true);
    });

    it("come back with their app's icon, whose pictures only this server gives", async () => {
      const owner = dock.currentDockScope();
      const shown = {
        workbenchId: "board",
        plugin: "acme-board",
        lucide: { name: "square-kanban", hue: "teal" },
        colorIcon: { url: "/api/icons/board?rev=1", tint: false },
      } as const;
      dockPages();
      dock.keepDockPage(board, "p", { ...shown, title: "Board", build: "ready" } as never);
      // Its title changes before the app runs again: the icon stays.
      dock.keepDockPage({ ...board, title: "Board: today" }, "p");
      await reload(owner);
      expect(dock.keptDockPage(key(board))?.icon).toEqual(shown);
      expect(dock.keptDockPage(key(files))?.icon).toBeUndefined();
      for (const url of ["https://elsewhere.example/icon", "//elsewhere.example/icon"]) {
        dock.keepDockPage(board, "p", { workbenchId: "board", icon: { url, tint: true } });
        await reload(owner);
        expect(dock.keptDockPage(key(board))?.icon).toEqual({ workbenchId: "board" });
      }
    });

    it("come back to their own conversation and to its window, and to no other", async () => {
      const owner = dock.currentDockScope();
      dockPages();
      dock.setDockScope(owner, "a-window");
      const there = { ...files, id: files.id + "/there" };
      dock.openDockPage(key(there), "workspace");
      dock.keepDockPage(there, "p");
      await reload(owner);
      expect(dock.dockTabs("right").map(dock.tabKey)).toEqual([files, board, catalog].map(key));
      expect(dock.keptDockPage(key(there), "a-window")?.path).toBe(there.path);
      expect(dock.keptDockPage(key(there), owner)).toBeNull();
      dock.setDockScope(owner, "a-window");
      expect(dock.dockTabs("right").map(dock.tabKey)).toEqual([key(there)]);
      dock.setDockScope("some-other-conversation");
      expect(dock.dockTabs("right")).toEqual([]);
      expect(dock.keptDockPage(key(files))).toBeNull();
    });

    it("come back to a window too, however many conversations are stored", async () => {
      const owner = dock.currentDockScope();
      dock.setDockScope(owner, "a-late-window");
      dock.openDockPage(key(board), null);
      dock.keepDockPage(board, "p");
      for (let i = 0; i < 50; i += 1) {
        dock.setDockScope(`one-of-many-${i}`);
        dock.openPanel("memory");
      }
      await reload(owner, "a-late-window");
      expect(dock.dockTabs("right").map(dock.tabKey)).toEqual([key(board)]);
      dock.setDockScope("one-of-many-49");
      expect(dock.isTabShown("memory")).toBe(true);
      dock.setDockScope("one-of-many-0");
      expect(dock.dockTabs("right")).toEqual([]);
    });

    it("are dropped when what is stored is no page of this app", async () => {
      const owner = dock.currentDockScope();
      dock.openPanel("memory");
      dockPages();
      const stored = JSON.parse(localStorage.getItem("penguin.dock.layout")!);
      const { pages } = stored.scopes[owner];
      pages[key(files)].page.path = "//elsewhere.example/session-tools/workspace";
      pages[key(board)].page.kind = "session";
      pages[key(catalog)].page.id = "another";
      localStorage.setItem("penguin.dock.layout", JSON.stringify(stored));
      await reload(owner);
      expect(dock.dockTabs("right").map(dock.tabKey)).toEqual(["memory"]);
      expect(dock.isTabShown("memory")).toBe(true);
    });

    it("are to be opened only when in front of a dock on screen", async () => {
      const owner = dock.currentDockScope();
      dock.openPanel("memory");
      dockPages();
      await reload(owner);
      const front = () => dock.frontDockPages().map((page) => page.id);
      expect(front()).toEqual([catalog.id]);
      dock.activateTab(key(files));
      expect(front()).toEqual([files.id]);
      dock.moveTab(key(board), "bottom");
      expect(front()).toEqual([board.id, files.id]);
      dock.activateTab("memory");
      expect(front()).toEqual([board.id]);
      dock.toggleDock("bottom");
      expect(front()).toEqual([]);
    });
  });

  it("round-trips each scope's arrangement — tabs, active, open flags — across a reload", async () => {
    const a = `scope-persist-a-${scopeSeq}`;
    const b = `scope-persist-b-${scopeSeq}`;
    dock.setDockScope(a);
    dock.openPanel("workspace", "right");
    dock.openPanel("terminal", "bottom");
    dock.setShownShell("t-shown");
    dock.toggleDock("bottom"); // hidden, tabs kept
    dock.setBottomRatio(0.5);
    dock.setDockScope(b);
    dock.openPanel("memory", "bottom");

    // Reload: a second module instance reading the same storage back from scratch.
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope(a);
    expect(reloaded.panelDock("workspace")).toBe("right");
    expect(reloaded.isDockVisible("right")).toBe(true);
    expect(reloaded.isDockVisible("bottom")).toBe(false); // hidden stays hidden
    expect(reloaded.panelDock("terminal")).toBe("bottom");
    expect(reloaded.shownShell()).toBe("t-shown");
    expect(reloaded.bottomRatio()).toBe(0.5); // sizes are one preference, not per scope
    reloaded.setDockScope(b);
    expect(reloaded.dockActiveKey("bottom")).toBe("memory");
  });

  it("leaves what another window arranged meanwhile, writing only what it changed itself", async () => {
    const [a, b] = [`two-windows-a-${scopeSeq}`, `two-windows-b-${scopeSeq}`];
    // Both windows are open before either arranges anything.
    vi.resetModules();
    const other = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    dock.setDockScope(a);
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    dock.setBottomRatio(0.5);
    other.setDockScope(b);
    other.openPanel("trace", "bottom");
    // Opened there too, the conversation is as the first window left it, and changes from there.
    other.setDockScope(a);
    expect(other.dockTabs("right").map(other.tabKey)).toEqual(["workspace", "memory"]);
    other.openPanel("messaging", "right");
    other.setDockScope(b);

    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope(a);
    expect(reloaded.dockTabs("right").map(reloaded.tabKey)).toEqual([
      "workspace",
      "memory",
      "messaging",
    ]);
    expect(reloaded.bottomRatio()).toBe(0.5);
    reloaded.setDockScope(b);
    expect(reloaded.dockTabs("bottom").map(reloaded.tabKey)).toEqual(["trace"]);
  });

  it("keeps nothing of a deleted conversation, on screen as it was deleted or not", () => {
    const kept = `kept-${scopeSeq}`;
    const saved = () =>
      Object.keys(JSON.parse(localStorage.getItem("penguin.dock.layout")!).scopes);
    for (const id of [kept, `gone-off-${scopeSeq}`, `gone-on-${scopeSeq}`]) {
      dock.setDockScope(id, `scoped-chat:${id}`);
      dock.openPanel("memory", "right");
      dock.setDockScope(id);
      dock.openPanel("workspace", "right");
    }
    dock.forgetDockScope(`gone-off-${scopeSeq}`);
    dock.forgetDockScope(`gone-on-${scopeSeq}`);
    dock.setDockScope(kept); // the page moves on from the one that was on screen
    expect(saved().filter((key) => key.includes("gone-"))).toEqual([]);
    expect(saved()).toEqual(expect.arrayContaining([kept, `scoped-chat:${kept}`]));
  });

  it("keeps a well-formed stored tab id, a plugin's namespaced one too, and drops the rest", async () => {
    // A stored id nothing has registered (a plugin's panel not loaded yet) stays, to render a
    // placeholder; a key that is no id at all is dropped, never the whole dock.
    const tabs = ["schedules", "acme.kanban", "Bad Key!", "acme/"];
    localStorage.setItem(
      "penguin.dock.layout",
      JSON.stringify({ scopes: { s: { right: { tabs, active: "acme.kanban", open: true } } } }),
    );
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope("s");
    expect(reloaded.dockTabs("right").map(reloaded.tabKey)).toEqual(["schedules", "acme.kanban"]);
    expect(reloaded.dockActiveKey("right")).toBe("acme.kanban");
    expect(reloaded.isDockVisible("right")).toBe(true);
  });

  it("folds a stored tab per shell into the one terminal panel tab, keeping the shown shell", async () => {
    localStorage.setItem(
      "penguin.dock.layout",
      JSON.stringify({
        scopes: {
          "session-old": {
            right: {
              tabs: ["workspace", "terminal:t1", "terminal:t2"],
              active: "terminal:t2",
              open: true,
            },
            bottom: { tabs: ["terminal:t3", "memory"], active: "memory", open: true },
          },
          // A draft has no Session, so no terminal: its shell tabs simply go.
          "default_project:new": {
            bottom: { tabs: ["terminal:t9", "trace"], active: "terminal:t9", open: true },
          },
        },
      }),
    );
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope("session-old");
    expect(reloaded.dockTabs("right").map(reloaded.tabKey)).toEqual(["workspace", "terminal"]);
    expect(reloaded.dockActiveKey("right")).toBe("terminal");
    expect(reloaded.shownShell()).toBe("t2");
    // The right dock's copy wins, as with any panel stored in both.
    expect(reloaded.dockTabs("bottom").map(reloaded.tabKey)).toEqual(["memory"]);
    reloaded.setDockScope("default_project:new");
    expect(reloaded.dockTabs("bottom").map(reloaded.tabKey)).toEqual(["trace"]);
    expect(reloaded.dockActiveKey("bottom")).toBe("trace");
    expect(reloaded.shownShell()).toBeNull();
  });

  it("reads a stored built-in browser tab back", async () => {
    const scope = `scope-browser-${scopeSeq}`;
    dock.setDockScope(scope);
    dock.openPanel("builtin-browser", "bottom");
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope(scope);
    expect(reloaded.panelDock("builtin-browser")).toBe("bottom");
    expect(reloaded.dockActiveKey("bottom")).toBe("builtin-browser");
  });

  it("degrades a malformed stored entry to empty docks", async () => {
    localStorage.setItem(
      "penguin.dock.layout",
      '{"scopes": {"s": {"right": {"tabs": [42]}}}, "bottomRatio": "x"}',
    );
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope("s");
    expect(reloaded.dockTabs("right")).toHaveLength(0);
    expect(reloaded.isDockVisible("right")).toBe(false);
    expect(reloaded.bottomRatio()).toBeCloseTo(0.4);
  });
});

describe("instant changes (no animation)", () => {
  it("bumps instantVersion for scope switches and moves, not for toggles", () => {
    const before = dock.instantVersion();
    dock.openPanel("workspace", "right");
    dock.toggleDock("bottom");
    dock.removeTab("workspace");
    expect(dock.instantVersion()).toBe(before); // animated changes leave it alone
    dock.openPanel("workspace", "right");
    dock.moveTab("workspace", "bottom");
    expect(dock.instantVersion()).toBe(before + 1);
    dock.openPanel("memory", "bottom");
    dock.moveDock("bottom", "right");
    expect(dock.instantVersion()).toBe(before + 2);
    dock.setDockScope(`scope-instant-${scopeSeq}`);
    expect(dock.instantVersion()).toBe(before + 3);
  });
});

describe("view models", () => {
  it("renders one view per open dock", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("terminal", "bottom");
    const views = dock.dockViews();
    expect(views.map((v) => v.position)).toEqual(["right", "bottom"]);
    expect(views[0]?.merged).toBe(false);
    expect(views[0]?.activeKey).toBe("workspace");
    expect(views[1]?.activeKey).toBe("terminal");
  });

  it("a hidden dock keeps a view to stay mounted on, an empty one has nothing to keep", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    // Open: dockViews() owns it, so there is nothing to keep mounted separately.
    expect(dock.closedDockView("right")).toBeNull();
    dock.toggleDock("right");
    expect(dock.dockViews()).toEqual([]);
    expect(dock.closedDockView("right")).toEqual({
      position: "right",
      merged: false,
      tabs: dock.dockTabs("right"),
      activeKey: "memory",
    });
    // A hidden dock emptied of its tabs has no body left to keep.
    dock.closePanel("workspace");
    dock.closePanel("memory");
    expect(dock.closedDockView("right")).toBeNull();
  });
});

describe("fullscreen", () => {
  it("enters only on an open dock with tabs: closed, hidden or the picker is a no-op", () => {
    dock.setDockFullscreen("right"); // nothing open
    expect(dock.fullscreenDock()).toBeNull();
    dock.toggleDock("right"); // the picker: open, no tabs
    dock.setDockFullscreen("right");
    expect(dock.fullscreenDock()).toBeNull();
    dock.openPanel("workspace", "right");
    dock.toggleDock("right"); // hidden, its tab kept
    dock.setDockFullscreen("right");
    expect(dock.fullscreenDock()).toBeNull();

    dock.toggleDock("right");
    const before = dock.dockVersion();
    dock.setDockFullscreen("right");
    expect(dock.fullscreenDock()).toBe("right");
    expect(dock.dockVersion()).toBeGreaterThan(before); // subscribers re-render
    dock.setDockFullscreen(null);
    expect(dock.fullscreenDock()).toBeNull();
  });

  it("exits when its dock hides, and does not come back when the dock reopens", () => {
    dock.openPanel("workspace", "right");
    dock.setDockFullscreen("right");
    dock.toggleDock("right");
    expect(dock.fullscreenDock()).toBeNull();
    dock.toggleDock("right");
    expect(dock.fullscreenDock()).toBeNull();
  });

  it("outlives closing its tabs, the last one included, and exits when the dock hides", () => {
    dock.openPanel("workspace", "bottom");
    dock.openPanel("memory", "bottom");
    dock.setDockFullscreen("bottom");
    dock.closePanel("memory");
    expect(dock.fullscreenDock()).toBe("bottom");
    dock.closePanel("workspace");
    expect(dock.fullscreenDock()).toBe("bottom");
    dock.toggleDock("bottom");
    expect(dock.fullscreenDock()).toBeNull();
  });

  it("keeps covering while another tab of the same dock activates or opens there", () => {
    dock.openPanel("workspace", "right");
    dock.openPanel("memory", "right");
    dock.setDockFullscreen("right");
    dock.activateTab("workspace");
    dock.openPanel("trace"); // a new panel lands in the right dock by default
    expect(dock.fullscreenDock()).toBe("right");
  });

  it("keeps the bottom fullscreen when the uncovered right dock receives a panel", () => {
    dock.openPanel("memory", "right");
    dock.openPanel("workspace", "bottom");
    dock.setDockFullscreen("bottom");
    dock.toggleDock("right");
    dock.toggleDock("right");
    dock.activateTab("memory");
    dock.openPanel("trace", "right");
    expect(dock.fullscreenDock()).toBe("bottom");
  });

  it("reveals the bottom dock when it opens or receives focus under a fullscreen right dock", () => {
    dock.openPanel("workspace", "right");
    dock.setDockFullscreen("right");
    dock.toggleDock("bottom");
    expect(dock.fullscreenDock()).toBeNull();

    dock.openPanel("memory", "bottom");
    dock.setDockFullscreen("right");
    dock.activateTab("memory");
    expect(dock.fullscreenDock()).toBeNull();
  });

  it("restores each Session's fullscreen independently and remembers an explicit exit", () => {
    const a = `scope-fullscreen-a-${scopeSeq}`;
    const b = `scope-fullscreen-b-${scopeSeq}`;
    dock.setDockScope(b);
    dock.openPanel("workspace", "right");
    dock.setDockScope(a);
    dock.openPanel("workspace", "right");
    dock.setDockFullscreen("right");
    dock.setDockScope(b); // the same dock is open and touched last here too
    expect(dock.fullscreenDock()).toBeNull();
    dock.openPanel("memory", "bottom");
    dock.setDockFullscreen("bottom");
    dock.setDockScope(a);
    expect(dock.fullscreenDock()).toBe("right");
    dock.setDockFullscreen(null);
    dock.setDockScope(b);
    expect(dock.fullscreenDock()).toBe("bottom");
    dock.setDockScope(a);
    expect(dock.fullscreenDock()).toBeNull();
  });

  it("hands a draft's fullscreen to its new Session without clobbering an existing layout", () => {
    const draft = dock.currentDockScope();
    const born = `fullscreen-born-${scopeSeq}`;
    dock.openPanel("workspace", "right");
    dock.setDockFullscreen("right");
    dock.adoptDockScope(draft, born);
    expect(dock.fullscreenDock()).toBe("right");
    dock.setDockScope(draft);
    expect(dock.fullscreenDock()).toBeNull();

    dock.openPanel("memory", "bottom");
    dock.setDockFullscreen("bottom");
    dock.adoptDockScope(draft, born);
    expect(dock.fullscreenDock()).toBe("right");
  });

  it("reloads the dock's tabs and size without restoring fullscreen", async () => {
    const owner = dock.currentDockScope();
    dock.openPanel("workspace", "right");
    dock.setDockFullscreen("right");
    dock.openPanel("memory", "right"); // a persisted change made while it still covers
    expect(dock.fullscreenDock()).toBe("right");
    dock.setBottomRatio(0.6);
    vi.resetModules();
    const reloaded = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    reloaded.setDockScope(owner);
    expect(reloaded.dockTabs("right").map(reloaded.tabKey)).toEqual(["workspace", "memory"]);
    expect(reloaded.bottomRatio()).toBe(0.6);
    expect(reloaded.fullscreenDock()).toBeNull();
  });

  it("clears all Sessions on a breakpoint change and remembers fullscreen in the merged view", async () => {
    let change = (_event: { matches: boolean }) => {};
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: false,
        addEventListener: (_type: string, listener: typeof change) => {
          change = listener;
        },
      }),
      // The shortcuts store subscribes to cross-tab storage events as its module loads.
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.resetModules();
    const responsive = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    const a = `responsive-a-${scopeSeq}`;
    const b = `responsive-b-${scopeSeq}`;
    responsive.setDockScope(a);
    responsive.openPanel("workspace", "right");
    responsive.setDockFullscreen("right");
    responsive.setDockScope(b);
    responsive.openPanel("memory", "bottom");
    responsive.setDockFullscreen("bottom");

    const before = responsive.instantVersion();
    change({ matches: true });
    expect(responsive.instantVersion()).toBe(before + 1);
    expect(responsive.fullscreenDock()).toBeNull();
    responsive.setDockScope(a);
    expect(responsive.fullscreenDock()).toBeNull();
    responsive.setDockFullscreen("bottom");
    responsive.setDockScope(b);
    responsive.setDockScope(a);
    expect(responsive.fullscreenDock()).toBe("bottom");
    change({ matches: false });
    expect(responsive.fullscreenDock()).toBeNull();
  });
});

it("offers only explicit registered panel opens to the Session workbench adapter", () => {
  const take = vi.fn((id: string) => id === "workspace");
  dock.setSessionPanelOpener(take);
  try {
    dock.openPanel("workspace");
    expect(dock.panelDock("workspace")).toBeNull();
    dock.openNativePanel("workspace", "bottom");
    expect(dock.panelDock("workspace")).toBe("bottom");
    dock.openPanel("memory");
    dock.openPanel(":app:custom");
    dock.activateTab("memory");
    expect(take.mock.calls.map(([id]) => id)).toEqual(["workspace", "memory"]);
    expect(dock.isTabShown("memory")).toBe(true);
  } finally {
    dock.setSessionPanelOpener(null);
  }
});

it("an app page closed in its dock leaves the dock open, on its start page when it was the last", () => {
  dock.openPanel(":app:board");
  dock.openPanel(":app:notes");
  dock.setDockFullscreen("right");
  dock.closeDockPage(":app:notes");
  expect(dock.dockActiveKey("right")).toBe(":app:board");
  dock.closeDockPage(":app:board");
  expect(dock.dockViews()).toEqual([
    { position: "right", merged: false, tabs: [], activeKey: null },
  ]);
  expect(dock.fullscreenDock()).toBe("right");
});

it("removing app tabs restores the user's last active ordinary panel", () => {
  dock.openPanel("memory");
  dock.openPanel("agents");
  dock.activateTab("memory");
  dock.openPanel(":app:first");
  dock.openPanel(":app:second");
  dock.detachDockPage(":app:second");
  expect(dock.dockActiveKey("right")).toBe(":app:first");
  dock.clearDockPages();
  expect(dock.dockActiveKey("right")).toBe("memory");
});

it("separates same-ID machine workbench docks, also as saved", () => {
  const session = "session-shared-id";
  dock.setDockScope(session);
  dock.openPanel("agents");
  dock.setDockScope(session, "office-window");
  expect(dock.currentDockScope()).toBe(session);
  expect(dock.panelDock("agents")).toBeNull();
  dock.openPanel("memory");
  dock.openPanel(":app:office-files");
  dock.setDockScope(session, "studio-window");
  expect(dock.panelDock(":app:office-files")).toBeNull();
  expect(dock.panelDock("memory")).toBeNull();
  dock.openPanel(":app:studio-files");
  dock.setDockScope(session, "office-window");
  expect(dock.isTabShown(":app:office-files")).toBe(true);
  expect(dock.panelDock(":app:studio-files")).toBeNull();
  dock.setDockScope(session);
  expect(dock.isTabShown("agents")).toBe(true);
  const saved = JSON.parse(localStorage.getItem("penguin.dock.layout")!).scopes;
  expect(saved[session].right.tabs).toEqual(["agents"]);
  expect(saved["office-window"]).toMatchObject({ window: session, right: { tabs: ["memory"] } });
});

it.each([
  ["right", "detachDockPage"],
  ["bottom", "detachDockPage"],
  ["right", "closeDockPage"],
  ["bottom", "closeDockPage"],
] as const)(
  "temporarily presents a saved %s panel where it stands and restores its arrangement (%s)",
  (edge, leave) => {
    dock.openPanel("memory", edge);
    dock.toggleDock(edge);
    const scope = dock.currentDockScope()!;
    const saved = () => JSON.parse(localStorage.getItem("penguin.dock.layout")!).scopes[scope];
    const original = saved();
    const key = ":app:session-tool/memory";
    dock.openDockPage(key, "memory");
    expect(dock.dockViews().map(({ position, tabs }) => [position, tabs.map(dock.tabKey)])).toEqual(
      [[edge, [key]]],
    );
    expect(dock.borrowedDockPanel(key)).toBe("memory");
    expect(saved()).toEqual(original);
    dock[leave](key);
    expect(dock.dockViews()).toEqual([]);
    expect(dock.closedDockView(edge)?.tabs.map(dock.tabKey)).toEqual(["memory"]);
    expect(saved()).toEqual(original);
  },
);

it("reuses an attached Session tool when a panel request arrives before its foreground opener", () => {
  const key = ":app:session-tool/agents/restored";
  dock.openDockPage(key, "agents");
  expect(dock.borrowedDockPanel(key)).toBeUndefined();
  dock.openPanel("agents");
  dock.openNativePanel("agents", "right");
  expect(dock.dockViews()[0]?.tabs.map(dock.tabKey)).toEqual([key]);
  dock.detachDockPage(key);
  dock.openPanel("agents");
  expect(dock.dockViews()[0]?.tabs.map(dock.tabKey)).toEqual(["agents"]);
});

it("counts a Session tool standing in for a panel as that panel open, in its conversation, until it closes", () => {
  const owner = dock.currentDockScope();
  const key = ":app:session-tool/memory/standing-in";
  expect(dock.isPanelOpen("memory")).toBe(false);
  dock.openDockPage(key, "memory");
  expect(dock.panelDock("memory")).toBeNull();
  expect(dock.isPanelOpen("memory")).toBe(true);
  expect(dock.isPanelOpen("agents")).toBe(false);
  dock.setDockScope(`another-conversation-${scopeSeq}`);
  expect(dock.isPanelOpen("memory")).toBe(false);
  dock.setDockScope(owner);
  expect(dock.isPanelOpen("memory")).toBe(true);
  dock.detachDockPage(key);
  expect(dock.isPanelOpen("memory")).toBe(false);
  dock.openPanel("memory");
  expect(dock.isPanelOpen("memory")).toBe(true);
});

describe("the dock a page opens in", () => {
  const center = ":catalog";
  const board = ":app:board";
  const files = ":app:session-tool/workspace/placed";
  const shown = () =>
    dock.dockViews().map(({ position, activeKey }) => [position, activeKey] as const);
  /** The page pairs with the conversation on screen, as DockScope attaches it. */
  const ask = (key: string, place?: Parameters<typeof dock.revealDockPage>[1]) => {
    dock.revealDockPage(key, place);
    dock.attachDockPage(key, null, true);
  };

  it("is the right one while nothing says otherwise", () => {
    ask(center);
    expect(shown()).toEqual([["right", center]]);
  });

  it("is the one it was moved to, however it is shown again", () => {
    ask(center);
    dock.moveDock("right", "bottom");
    ask(center);
    expect(shown()).toEqual([["bottom", center]]);
    dock.showDockPage(center);
    expect(shown()).toEqual([["bottom", center]]);
    dock.attachDockPage(center, null, true); // its definition arrives
    expect(shown()).toEqual([["bottom", center]]);
  });

  it("is the one of the page it was asked from, until it has its own", () => {
    ask(center);
    dock.moveDock("right", "bottom");
    ask(board, { beside: center });
    expect(shown()).toEqual([["bottom", board]]);
    dock.moveTab(board, "right");
    ask(board, { beside: center });
    expect(shown()).toEqual([
      ["right", board],
      ["bottom", center],
    ]);
  });

  it("is the one that asked for it, and the one it leaves empty goes away", () => {
    ask(center);
    dock.moveDock("right", "bottom");
    ask(center, { to: "right" });
    expect(shown()).toEqual([["right", center]]);
    dock.showDockPage(center, "bottom");
    expect(shown()).toEqual([["bottom", center]]);
  });

  it("is the one of the panel a Session tool stands in for", () => {
    dock.openNativePanel("workspace", "bottom");
    dock.revealDockPage(files);
    dock.attachDockPage(files, "workspace", true);
    expect(shown()).toEqual([["bottom", files]]);
    dock.closeDockPage(files);
    expect(shown()).toEqual([["bottom", "workspace"]]);
  });

  it("tells the Session workbench adapter which dock asked", () => {
    const take = vi.fn(() => true);
    dock.setSessionPanelOpener(take);
    try {
      dock.openPanel("memory", "bottom");
      expect(take).toHaveBeenCalledWith("memory", "bottom");
    } finally {
      dock.setSessionPanelOpener(null);
    }
  });

  it("stays away with a page that only comes back, when the user had put it away", () => {
    ask(center);
    dock.moveDock("right", "bottom");
    dock.toggleDock("bottom");
    expect(dock.attachDockPage(center, null, false)).toBe(false);
    expect(shown()).toEqual([]);
    expect(dock.tabHome(center)).toBe("bottom");
    ask(center);
    expect(shown()).toEqual([["bottom", center]]);
  });
});

it("shows and puts away a panel by its toggle when a Session tool stands in for it", () => {
  const key = ":app:session-tool/workspace/toggled";
  expect(dock.isTabShown(key)).toBe(false);
  expect(dock.togglePanelShown("workspace")).toBe(false);
  dock.openDockPage(key, "workspace");
  dock.activateTab(key);
  expect(dock.isTabShown(key)).toBe(true);
  expect(dock.togglePanelShown("workspace")).toBe(true);
  expect(dock.isTabShown(key)).toBe(false);
  expect(dock.isPanelOpen("workspace")).toBe(true);
  // Pressed again, the same tab comes back; no second one is opened.
  expect(dock.togglePanelShown("workspace")).toBe(true);
  expect(dock.isTabShown(key)).toBe(true);
  expect(dock.dockViews()[0]?.tabs.map(dock.tabKey)).toEqual([key]);
});

describe("a dock the user put away", () => {
  const files = ":app:session-tool/workspace/put-away";

  /** The conversation's Files tool docked on the right, then the dock put away by its toggle. */
  function putAwayWithFiles(): string {
    const owner = dock.currentDockScope();
    dock.revealDockPage(files);
    dock.attachDockPage(files, null, true);
    expect(dock.isTabShown(files)).toBe(true);
    dock.toggleDock("right");
    return owner;
  }

  it("stays away when the conversation is switched away from and back to", () => {
    const owner = putAwayWithFiles();
    dock.setDockScope(`put-away-elsewhere-${scopeSeq}`);
    dock.setDockScope(owner);
    expect(dock.attachDockPage(files, null, false)).toBe(false); // the tool re-pairs, out of sight
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.dockActiveKey("right")).toBe(files);
  });

  it("stays away when the tool's definition arrives, and after the dock's × or Ctrl+` put it away", () => {
    putAwayWithFiles();
    dock.attachDockPage(files, "workspace", true);
    expect(dock.isDockVisible("right")).toBe(false);

    dock.toggleDock("right");
    dock.hideView(dock.dockViews()[0]!);
    dock.attachDockPage(files, null, false);
    expect(dock.isDockVisible("right")).toBe(false);

    dock.openPanel("terminal", "right");
    expect(dock.togglePanelShown("terminal")).toBe(true);
    dock.attachDockPage(files, null, false);
    expect(dock.isDockVisible("right")).toBe(false);
  });

  it("opens when the user asks for the tool or opens the dock, and a switch back then shows it", () => {
    const owner = putAwayWithFiles();
    dock.revealDockPage(files);
    dock.attachDockPage(files, null, false);
    expect(dock.isTabShown(files)).toBe(true);

    dock.toggleDock("right");
    dock.toggleDock("right");
    expect(dock.isTabShown(files)).toBe(true);
    dock.setDockScope(`put-away-reopened-${scopeSeq}`);
    dock.setDockScope(owner);
    dock.attachDockPage(files, null, false);
    expect(dock.isTabShown(files)).toBe(true);
  });

  it("stays away across a reload, holding the returning tool for the next open", async () => {
    const owner = putAwayWithFiles();
    vi.resetModules();
    dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    dock.setDockScope(owner);
    expect(dock.isDockVisible("right")).toBe(false);
    dock.attachDockPage(files, null, false); // the address still pairs the tool
    expect(dock.isDockVisible("right")).toBe(false);
    dock.toggleDock("right");
    expect(dock.isTabShown(files)).toBe(true);
  });

  it("is shared between a conversation and its machine-qualified window, whose tabs stay its own", () => {
    const owner = putAwayWithFiles();
    // A reload on the tool's address docks it beside a qualified page of the same Session.
    dock.setDockScope(owner, `scoped-chat:put-away-${scopeSeq}`);
    expect(dock.panelDock(files)).toBeNull();
    dock.attachDockPage(files, null, false);
    expect(dock.isDockVisible("right")).toBe(false);

    dock.toggleDock("right");
    dock.setDockScope(owner);
    dock.attachDockPage(files, null, false);
    expect(dock.isTabShown(files)).toBe(true);
    dock.toggleDock("right");
    dock.setDockScope(owner, `scoped-chat:put-away-${scopeSeq}`);
    expect(dock.isDockVisible("right")).toBe(false);
  });

  it("stays away when the tool leaves, where it would otherwise restore the dock it found open", () => {
    dock.openPanel("memory");
    putAwayWithFiles();
    dock.detachDockPage(files);
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.closedDockView("right")?.tabs.map(dock.tabKey)).toEqual(["memory"]);
  });
});

describe("a right dock with no room beside the sidebar", () => {
  const app = ":app:tasks";
  let room: boolean;
  let end: () => void;
  const stored = (scope: string) =>
    JSON.parse(localStorage.getItem("penguin.dock.layout")!).scopes[scope]?.right.open;
  /** Away from a conversation with its right dock open, and back to it. */
  const comeBack = (owner = `kept-back-${scopeSeq}`) => {
    dock.setDockScope(owner);
    dock.openPanel("memory", "right");
    dock.setDockScope(`kept-back-elsewhere-${scopeSeq}`);
    dock.setDockScope(owner);
    return owner;
  };
  beforeEach(() => {
    room = false;
    vi.stubGlobal("window", new EventTarget());
    end = dock.keepDockBack(() => ({ folds: !room && dock.isDockVisible("right"), fits: room }));
  });
  afterEach(() => end());

  it("comes whole until the person has gone somewhere", async () => {
    vi.resetModules();
    const fresh = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    const endFresh = fresh.keepDockBack(() => ({ folds: true, fits: false }));
    fresh.setDockScope("start");
    fresh.openPanel("memory", "right");
    fresh.setDockScope("other");
    fresh.setDockScope("start");
    expect(fresh.isDockVisible("right")).toBe(true);
    fresh.leaveStart();
    fresh.setDockScope("other");
    fresh.setDockScope("start");
    expect(fresh.isDockVisible("right")).toBe(false);
    endFresh();
  });

  it("is kept back, open in the record, until its toggle brings it", () => {
    dock.leaveStart();
    const owner = comeBack();
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.isDockKeptBack()).toBe(true);
    expect(dock.dockViews()).toEqual([]);
    expect(dock.closedDockView("right")?.activeKey).toBe("memory");
    expect(stored(owner)).toBe(true);

    dock.toggleDock("right");
    expect(dock.isDockVisible("right")).toBe(true);
    expect(dock.isDockKeptBack()).toBe(false);
    dock.toggleDock("right");
    expect(dock.isDockKeptBack()).toBe(false);
    expect(stored(owner)).toBe(false);
  });

  it("stays mounted with its start page while it is kept back, and not once it is closed", () => {
    dock.setDockScope(`kept-back-empty-${scopeSeq}`);
    dock.toggleDock("right");
    dock.giveSidebarRoom();
    expect(dock.isDockVisible("right")).toBe(false);
    expect(dock.closedDockView("right")).toMatchObject({ tabs: [], activeKey: null });

    dock.sidebarPutAway();
    expect(dock.isDockVisible("right")).toBe(true);
    dock.toggleDock("right");
    expect(dock.closedDockView("right")).toBeNull();
  });

  it("comes with a panel that is asked for, and when the window has room", () => {
    dock.leaveStart();
    const owner = comeBack();
    dock.openPanel("workspace");
    expect(dock.isTabShown("workspace")).toBe(true);

    comeBack(owner);
    window.dispatchEvent(new Event("resize"));
    expect(dock.isDockVisible("right")).toBe(false);
    room = true;
    window.dispatchEvent(new Event("resize"));
    expect(dock.isDockVisible("right")).toBe(true);
    comeBack(owner);
    expect(dock.isDockVisible("right")).toBe(true);
  });

  it("keeps back the app that comes with its conversation, and shows one that is asked for", () => {
    dock.leaveStart();
    dock.setDockScope(`kept-back-app-${scopeSeq}`);
    expect(dock.attachDockPage(app, null, false)).toBe(false);
    expect(dock.isDockKeptBack()).toBe(true);
    expect(dock.attachDockPage(app, null, true), "its definition arrives").toBe(false);

    dock.revealDockPage(app);
    expect(dock.attachDockPage(app, null, true)).toBe(true);
    expect(dock.isTabShown(app)).toBe(true);
  });

  it("stays away as the window gets too narrow for the sidebar, until its toggle there", () => {
    dock.leaveStart();
    end();
    // Neither: the sidebar is not beside the page any more.
    let folds = true;
    end = dock.keepDockBack(() => ({ folds, fits: false }));
    const owner = comeBack();
    folds = false;
    window.dispatchEvent(new Event("resize"));
    expect([dock.isDockKeptBack(), dock.mergedDockOpen()]).toEqual([true, false]);
    dock.toggleMergedView();
    expect([dock.isDockKeptBack(), dock.mergedDockOpen()]).toEqual([false, true]);
    expect(dock.isDockVisible("bottom"), "no second dock").toBe(false);
    expect(stored(owner)).toBe(true);
  });

  it("waits for the room of both as a window with one dock gets wide enough for two", async () => {
    let change = (_event: { matches: boolean }) => {};
    const query = {
      matches: true,
      addEventListener: (_type: string, listener: typeof change) => (change = listener),
    };
    vi.stubGlobal("window", Object.assign(new EventTarget(), { matchMedia: () => query }));
    vi.resetModules();
    const fresh = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    const { rightDockCrowdsChat } =
      await import("@prismshadow/penguin-library-session/web/dock/use-panel-width");
    // The least that both take beside the sidebar.
    const least = 480 + 320 + 6;
    let host = least - 1;
    const endFresh = fresh.keepDockBack(() => ({
      folds: rightDockCrowdsChat(host),
      fits: !rightDockCrowdsChat(host, true),
    }));
    fresh.setDockScope("wider");
    fresh.openPanel("memory", "right");
    expect(fresh.mergedDockOpen()).toBe(true);
    // A sidebar that is away already stays away; one that is there does not go.
    expect([rightDockCrowdsChat(host, true), rightDockCrowdsChat(host)]).toEqual([true, false]);

    change({ matches: false });
    const seen = () => [fresh.isDockKeptBack(), fresh.isDockVisible("right")];
    expect(seen()).toEqual([true, false]);
    host = least + 47;
    window.dispatchEvent(new Event("resize"));
    expect(seen(), "not so near the width it would go at").toEqual([true, false]);
    host = least + 48;
    window.dispatchEvent(new Event("resize"));
    expect(seen()).toEqual([false, true]);
    endFresh();
  });

  it("is kept back when the app opens it by itself, and a dock on screen stays there", () => {
    dock.setDockScope(`kept-back-offer-${scopeSeq}`);
    dock.offerPanel("agents");
    expect([dock.isDockKeptBack(), dock.isTabShown("agents")]).toEqual([true, false]);
    // Again, while it is kept back: at the next Task.
    dock.offerPanel("agents");
    expect(dock.isDockKeptBack()).toBe(true);

    dock.toggleDock("right");
    expect(dock.isTabShown("agents")).toBe(true);
    dock.offerPanel("memory");
    expect(dock.isTabShown("memory")).toBe(true);

    room = true;
    dock.setDockScope(`kept-back-offer-room-${scopeSeq}`);
    dock.offerPanel("agents");
    expect(dock.isTabShown("agents")).toBe(true);
  });

  it("keeps back an app that is opened by itself beside the conversation on screen", () => {
    dock.setDockScope(`kept-back-offer-app-${scopeSeq}`);
    // As the page workspace does: it is asked for now, and takes its place with the next address.
    dock.setSessionPanelOpener(() => {
      dock.revealDockPage(app);
      return true;
    });
    dock.offerPanel("agents");
    dock.setSessionPanelOpener(null);
    expect(dock.attachDockPage(app, "agents", true)).toBe(false);
    expect(dock.isDockKeptBack()).toBe(true);
  });

  it("goes for a sidebar opened by hand, with its tabs, and comes back as that one goes", () => {
    const owner = `sidebar-first-${scopeSeq}`;
    dock.setDockScope(owner);
    dock.openPanel("memory", "right");
    dock.openPanel("workspace", "right");
    dock.giveSidebarRoom();
    const seen = () => [dock.isDockVisible("right"), dock.isDockKeptBack(), stored(owner)];
    expect(seen()).toEqual([false, true, true]);
    dock.sidebarPutAway();
    expect(seen()).toEqual([true, false, true]);
    expect(dock.dockActiveKey("right")).toBe("workspace");

    // Its own press brings it too, and the sidebar going after that is nothing to it.
    dock.giveSidebarRoom();
    dock.toggleDock("right");
    expect(seen()).toEqual([true, false, true]);
    dock.toggleDock("right");
    dock.sidebarPutAway();
    expect(seen()).toEqual([false, false, false]);
  });

  it("comes as the sidebar goes by hand too when it was kept back on the way to its conversation", () => {
    const owner = `kept-for-sidebar-${scopeSeq}`;
    const room = { folds: true, fits: false };
    const end = dock.keepDockBack(() => room);
    try {
      dock.setDockScope(owner);
      dock.openPanel("memory", "right");
      dock.setDockScope(`${owner}-other`);
      dock.leaveStart();
      dock.setDockScope(owner);
      expect(dock.isDockKeptBack()).toBe(true);
      dock.sidebarPutAway();
      expect(dock.isDockVisible("right")).toBe(true);
    } finally {
      end();
    }
  });

  it("stays away for that sidebar over a reload, until the window has room or the sidebar is gone", async () => {
    const owner = `sidebar-first-reload-${scopeSeq}`;
    dock.setDockScope(owner);
    dock.openPanel("memory", "right");
    dock.revealDockPage(app);
    dock.attachDockPage(app, null, true);
    dock.giveSidebarRoom();
    /** A reload; `folds`: the sidebar is there, and the window has no room for both. */
    const reload = async (folds: boolean) => {
      vi.resetModules();
      const fresh = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
      fresh.setDockScope(owner);
      expect(fresh.isDockKeptBack(), "in the first frame").toBe(true);
      expect(fresh.attachDockPage(app, null, true), "an app that comes back in it").toBe(false);
      const endFresh = fresh.keepDockBack(() => ({ folds, fits: false }));
      endFresh();
      return fresh.isDockVisible("right");
    };
    expect(await reload(true)).toBe(false);
    expect(await reload(false)).toBe(true);
  });

  it("reads a sidebar held beside it by an earlier version as one opened by hand", async () => {
    const owner = `held-before-${scopeSeq}`;
    dock.setDockScope(owner);
    dock.openPanel("memory", "right");
    const layouts = JSON.parse(localStorage.getItem("penguin.dock.layout")!);
    layouts.scopes[owner].bothHeld = true;
    localStorage.setItem("penguin.dock.layout", JSON.stringify(layouts));
    vi.resetModules();
    const fresh = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
    fresh.setDockScope(owner);
    expect([fresh.isDockKeptBack(), fresh.dockActiveKey("right")]).toEqual([true, "memory"]);
    fresh.toggleDock("right");
    expect(fresh.isDockVisible("right")).toBe(true);
    const kept = JSON.parse(localStorage.getItem("penguin.dock.layout")!).scopes[owner];
    expect(kept).not.toHaveProperty("bothHeld");
    expect(kept).not.toHaveProperty("sidebarFirst");
  });

  it("goes with a draft to the conversation its first message makes, as it stands", () => {
    dock.leaveStart();
    const draft = comeBack(`project:new-${scopeSeq}`);
    dock.toggleDock("right");
    dock.adoptDockScope(draft, `kept-back-born-${scopeSeq}`);
    expect(dock.isDockVisible("right")).toBe(true);
  });
});
