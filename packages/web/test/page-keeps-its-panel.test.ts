/** @vitest-environment jsdom */
/**
 * Which panel of a conversation a page opens in (lib/page-workspace.tsx, the dock store), with the
 * real page area, panels, App Center and app windows.
 *
 * Given App Center moved to the bottom panel,
 * When the reader clicks into it, chooses its tab or opens an app there,
 * Then it all stays in the bottom panel.
 *
 * Given one page in each panel, both are drawn, whichever was touched last, and one that closes
 * leaves the other as it was.
 *
 * Given one page in each panel, when the window loads again, then both are back where they stood,
 * and an app that is gone says so in its own panel.
 *
 * Given an app that fills the page, when it is closed, then it ends and does not start again.
 */
import { createElement as h, useSyncExternalStore, type ReactNode } from "react";
import { Route, Routes, type Location } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { DockPanel } from "@prismshadow/penguin-library-session/web/dock/dock-panel";
import { DockScope } from "@prismshadow/penguin-library-session/web/dock/dock-scope";
import { PageArea } from "@prismshadow/penguin-library-workspace/web/page-workspace";
import { getLatestPageWorkspace } from "../src/lib/page-workspace-context";
import { useRunningAppRecords } from "../src/lib/running-apps";
import { slotDomId } from "../src/lib/session-app-dock";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp, whereIs } from "./helpers/agent-app";
import { click, run, unmountAll, waitFor } from "./helpers/dom";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";
import { WorkspaceWindows } from "./helpers/workspace-windows";

const BOARD = `app:${AGENT_ID}/board`;
const NOTES = `app:${AGENT_ID}/notes`;
const CENTER = "catalog";

const workbench = (id: string, title: string) => ({
  id,
  name: id,
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  loadedAt: "2026-11-04T00:00:00Z",
  error: null,
  hints: [],
  tabs: [
    {
      id: `${id}.main`,
      key: "main",
      title,
      renderer: {
        iframe: {
          src: `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/workbenches/${id}/ui/main.html`,
        },
      },
    },
  ],
  appCenter: { show: true },
});

/** The conversation's panels, over the page area as the shell has it. */
function Panels() {
  useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
  return dock
    .dockViews()
    .map((view) => h(DockPanel, { key: view.position, view, animateEntrance: false }));
}
const renderRoute = (location: string | Location) =>
  h(
    Routes,
    { location },
    h(Route, { path: "/apps", element: h(AppCenterPage) }),
    h(Route, { path: "*", element: h("p") }),
  );

const RIGHT = { left: 700, top: 0, width: 300, height: 800 };
const BOTTOM = { left: 0, top: 500, width: 700, height: 300 };

/** The window, with the conversation on screen and what its panels kept. */
async function load(beside: ReactNode = null) {
  setActiveStrings(en);
  agentServer(undefined, {
    workbenches: [workbench("board", "Board"), workbench("notes", "Notes")] as never,
    admin: true,
  });
  return mountAgentApp(h("p"), {
    route: "/apps",
    at: "/chat/here",
    pages: SYSTEM_APP_PAGES,
    layers: [
      h(
        ThemeProvider,
        null,
        h(
          WorkspaceWindows,
          null,
          h(DockScope),
          beside,
          h(PageArea, { renderRoute, layers: h(Panels) }),
        ),
      ),
    ],
  });
}

/** The conversation, with App Center opened beside it as its "+" does. */
async function open() {
  const router = await load();
  await run(() => router.navigate("/apps?beside=here&fromCatalog=1"));
  await tile(BOARD);
  return router;
}

const slot = (id: string) => document.getElementById(slotDomId(id));
/** The panel a page is drawn over, null while it is not on screen. */
const drawnIn = (id: string) => {
  const el = slot(id);
  if (!el || el.hasAttribute("inert")) return null;
  return el.style.left === `${BOTTOM.left}px` && el.style.top === `${BOTTOM.top}px`
    ? "bottom"
    : el.style.left === `${RIGHT.left}px`
      ? "right"
      : "full";
};
const tab = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="dock-tab"][data-tab-id=":${id}"]`)!;
const find = async <T extends Element>(selector: string) => {
  await waitFor(() => document.querySelector(selector) !== null);
  return document.querySelector<T>(selector)!;
};
const tile = (app: string) => find<HTMLButtonElement>(`li[data-app="${app.slice(4)}"] > button`);
/** A press, as the browser sends it: the page is touched before its button is clicked. */
const press = async (target: Element) => {
  await run(() => target.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await click(target);
};
const panelOf = (position: string) =>
  document.querySelector(`[data-testid="dock"][data-position="${position}"]`)!;
const move = async (position: string) => {
  await click(panelOf(position).querySelector('[data-testid="dock-add"]')!);
  await click(await find('[data-testid="dock-move"]'));
};

beforeEach(() => {
  // jsdom runs no animation: whatever leaves or grows is there at once.
  HTMLElement.prototype.getAnimations = () => [];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const position = this.closest<HTMLElement>("[data-position]")?.dataset["position"];
    const box = position === "bottom" ? BOTTOM : position === "right" ? RIGHT : null;
    return (box ?? { left: 0, top: 0, width: 1000, height: 800 }) as DOMRect;
  });
});
afterEach(async () => {
  await unmountAll();
  dock.clearDockPages();
  dock.setDockScope(null);
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  setActiveStrings(zh);
  localStorage.clear();
});

it("opens App Center on the right while nobody has placed it", async () => {
  await open();
  expect(drawnIn(CENTER)).toBe("right");
});

it("keeps App Center in the bottom panel when it is clicked, by its tab and in itself", async () => {
  await open();
  await move("right");
  expect(drawnIn(CENTER)).toBe("bottom");
  await press(tab(CENTER));
  expect(drawnIn(CENTER)).toBe("bottom");
  await run(() => slot("chat:here")!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await run(() => slot(CENTER)!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  expect(drawnIn(CENTER)).toBe("bottom");
  expect(panelOf("right")).toBeNull();
});

it("opens an app in the panel App Center stands in", async () => {
  const router = await open();
  await move("right");
  await press(await tile(BOARD));
  expect(drawnIn(BOARD)).toBe("bottom");
  expect(drawnIn(CENTER)).toBeNull();
  expect(whereIs(router)).toContain("beside=here");
  expect(panelOf("right")).toBeNull();
});

it("draws the page of each panel, whichever was touched last", async () => {
  const router = await open();
  await press(await tile(BOARD));
  await press(tab(CENTER));
  await run(() => dock.moveTab(`:${CENTER}`, "bottom"));
  expect([drawnIn(BOARD), drawnIn(CENTER)]).toEqual(["right", "bottom"]);
  expect(slot(BOARD)!.querySelector("[data-window]")!.hasAttribute("inert")).toBe(false);

  await run(() => slot(BOARD)!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  expect([drawnIn(BOARD), drawnIn(CENTER)]).toEqual(["right", "bottom"]);
  expect(whereIs(router)).toContain("board");
  expect(router.state.historyAction).toBe("REPLACE");
  await press(await tile(NOTES));
  expect([drawnIn(BOARD), drawnIn(NOTES)]).toEqual(["right", "bottom"]);
});

it("leaves the focus where the reader puts it in the panel beside an app", async () => {
  await open();
  await press(await tile(BOARD));
  await press(tab(CENTER));
  await run(() => dock.moveTab(`:${CENTER}`, "bottom"));
  await run(() => slot(BOARD)!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  const search = slot(CENTER)!.querySelector("input")!;
  await run(() => {
    search.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    search.focus();
  });
  await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(document.activeElement).toBe(search);
});

it("leaves the other panel's page as it was when one closes", async () => {
  await open();
  await press(await tile(BOARD));
  await run(() => dock.moveTab(`:${BOARD}`, "bottom"));
  await press(tab(CENTER));
  await press(tab(BOARD));
  await click(panelOf("bottom").querySelector('[data-slot="dock-tab-close"]')!);
  expect(drawnIn(BOARD)).toBeNull();
  expect(drawnIn(CENTER)).toBe("right");
});

it("ends an app that fills the page when it is closed, and does not start it again", async () => {
  const seen: string[] = [];
  const Running = () => {
    seen.push(
      useRunningAppRecords()
        .map((app) => app.key)
        .join(),
    );
    return null;
  };
  const router = await load(h(Running));
  await run(() => router.navigate(`/apps?app=${BOARD.slice(4)}`));
  await waitFor(() => slot(BOARD)?.querySelector("[data-window]") != null);
  seen.length = 0;
  await run(() => getLatestPageWorkspace()!.close(BOARD));
  await waitFor(() => whereIs(router) === "/chat/here");
  await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect([...new Set(seen)]).toEqual([""]);
});

it.each([
  // The right panel at full screen lies over the bottom one, so a page drawn there would lie over it.
  { full: "right", center: null },
  // The bottom one covers the conversation alone: the right panel keeps its place and its page.
  { full: "bottom", center: "bottom" },
] as const)("with the $full panel at full screen", async ({ full, center }) => {
  await open();
  await press(await tile(BOARD));
  await press(tab(CENTER));
  await run(() => dock.moveTab(`:${CENTER}`, "bottom"));
  await run(() => dock.setDockFullscreen(full));
  expect(dock.fullscreenDock()).toBe(full);
  expect([drawnIn(BOARD), drawnIn(CENTER)]).toEqual(["right", center]);
});

describe("when the window loads again", () => {
  const kept = (id: string, title: string) =>
    dock.keepDockPage(
      {
        id,
        kind: id === CENTER ? "catalog" : "window",
        title,
        path: id === CENTER ? "/apps" : `/apps?app=${id.slice(4)}`,
        catalogDock: true,
      },
      PROJECT_ID,
    );
  /** The panels as they were left; the one named last was touched last. */
  const leftWith = (...pages: [id: string, position: "right" | "bottom"][]) => {
    dock.setDockScope("here");
    for (const [id, position] of pages) {
      dock.openDockPage(`:${id}`, null, position);
      kept(id, id === GONE ? "Gone" : "Kept");
    }
  };
  const GONE = `app:${AGENT_ID}/gone`;

  it.each([
    { right: BOARD, bottom: CENTER },
    { right: CENTER, bottom: BOARD },
    { right: BOARD, bottom: NOTES },
  ])("brings back the page of each panel: $right and $bottom", async ({ right, bottom }) => {
    leftWith([right, "right"], [bottom, "bottom"]);
    const router = await load();
    await waitFor(() => drawnIn(right) === "right" && drawnIn(bottom) === "bottom");
    for (const app of [right, bottom].filter((id) => id !== CENTER))
      await waitFor(() => slot(app)!.querySelector("[data-window]") !== null);
    expect([drawnIn(right), drawnIn(bottom)]).toEqual(["right", "bottom"]);
    expect(router.state.historyAction).not.toBe("PUSH");
  });

  it("says in its own panel that an app is gone", async () => {
    leftWith([GONE, "right"], [BOARD, "bottom"]);
    await load();
    await waitFor(() => slot(GONE)?.textContent?.includes(en.appCenter.appGone) === true);
    expect([drawnIn(GONE), drawnIn(BOARD)]).toEqual(["right", "bottom"]);
  });
});
