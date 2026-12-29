/** @vitest-environment jsdom */
/**
 * The App Center page (/apps): the Project's home screen of workbench shortcuts.
 *
 * - A tile is the app's icon and name only, with no hover hint repeating its title; its
 *   accessible name adds the Agent. The tiles keep the server's order until the viewer arranges
 *   them.
 * - Every icon is a tinted Lucide drawing on the kit's app tile: the Lucide id the manifest names,
 *   on its hue; the default drawing for the app's id when it names none, names an id Lucide lacks,
 *   or names an image (the earlier form), which no tile draws.
 * - A click opens the app windowed over the grid (`?app=`), whose close returns to the grid;
 *   "Open full screen" in the tile's menu opens the full page with the way back to the app's window.
 * - Back returns to the grid and the app keeps running: its frame stays mounted, out of sight and
 *   reach, and its tile says it is running; a click on that tile brings back the
 *   same frame rather than a new one. Close ends the app: its frame is gone and its tile plain,
 *   and opening it again starts a new frame. A folder holding a running app says how many run.
 * - Several apps run at once, and a running app outlives a visit to another page; switching
 *   Project ends the apps of the Project left.
 * - A surface outside the App Center lists the running apps, each saying whether its window is in
 *   front, and brings one back from another page: the same frame, and Back returns to that page.
 * - A building tile does not open, by click or by its menu, and turns live by itself when the
 *   server says the workbench loaded; the news that a load started turns a tile to building.
 * - A failed tile still opens, and its menu shows the recorded error, which offers its report and
 *   "Fix with AI": that asks first, then opens a chat holding the repair prompt. One whose earlier
 *   version goes on running says so.
 * - "View in agent settings" opens the Agent's settings on the Workbenches sub-page.
 * - Dragging a tile beside another reorders the grid, onto another makes a folder; the menu's
 *   forward and backward move one too. Each arrangement is stored as the viewer's layout, and a
 *   write the server refuses puts the grid back to what is stored.
 * - A folder is renamed and ungrouped from its menu; "Move to…" makes one from the keyboard; an
 *   app dragged out of the open folder onto the home grid leaves the folder. A folder keeps its
 *   one app, and goes once the last app leaves it.
 * - The header's New folder opens a dialog: the name starts as "New folder", selected, and
 *   Create waits for a checked app; the folder is made of the checked apps at the first one's
 *   place. "New folder…" in a tile's "Move to…" opens it with that app checked.
 * - Restoring the default order asks first, and only the confirmation clears the layout.
 * - The menus open on right-click, Shift+F10 and the ContextMenu key; Esc closes one and hands
 *   focus back to its tile. A right-click outside the App Center keeps the browser's own menu.
 * - With nothing shown, the page says what a workbench is and offers to have one built.
 */
import { act, createElement as h, useLayoutEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { afterEach, expect, it } from "vitest";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { PageOverlays, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import { closeReport, reportStore } from "@prismshadow/penguin-ui";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { draftKey, loadDraft } from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { ADMIN_ME } from "./helpers/admin-settings";
import { WorkspaceWindows, pageAction } from "./helpers/workspace-windows";
import { PageArrival } from "../src/lib/page-focus";
import { useRestoreApp, useRunningApps } from "../src/lib/running-apps";
import { useProject } from "../src/state/project";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { WORKBENCH_BUILDING_EVENT, WORKBENCH_UPDATED_EVENT } from "../src/lib/workbench-tabs";
import { ThemeProvider } from "../src/state/theme";
import {
  AGENT_ID,
  OTHER_PROJECT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "./helpers/agent-app";
import { button, click, menuItem, run, settle, type, unmountAll } from "./helpers/dom";
import { carry, layRow, letGo, take } from "./helpers/drag";
import { hint } from "./helpers/kit-dom";

const workbench = (id: string, over: Partial<WorkbenchInfo> = {}): WorkbenchInfo => ({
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
      title: id[0]!.toUpperCase() + id.slice(1),
      renderer: { iframe: { src: `/ui/${id}` } },
    },
  ],
  appCenter: { show: true },
  ...over,
});

const key = (id: string) => `${AGENT_ID}/${id}`;

/** Switches to the other Project, as the sidebar's Project switcher does. */
function SwitchProject() {
  const { setCurrentProjectId } = useProject();
  return h("button", { onClick: () => setCurrentProjectId(OTHER_PROJECT_ID) }, "Switch Project");
}

/** A surface outside the App Center that lists the running apps, as the sidebar's list does. */
function RunningList() {
  const running = useRunningApps();
  const restore = useRestoreApp();
  return h(
    "ul",
    { "aria-label": "Running apps" },
    running.map((app) =>
      h(
        "li",
        { key: app.key },
        h("button", { "aria-pressed": app.shown, onClick: () => restore(app.key) }, app.title),
      ),
    ),
  );
}

/**
 * App Center's page as the workspace keeps it: away while an app is in front of it, and arriving
 * again when that one closes.
 */
function AppCenterSlot(): ReactNode {
  const { pathname, search } = useLocation();
  const isHere = pathname === "/apps" && !new URLSearchParams(search).has("app");
  const [overlays] = useState(() => new PageOverlays());
  const [arrival, setArrival] = useState(0);
  useLayoutEffect(() => {
    overlays.move(isHere ? "here" : "away");
    if (isHere) setArrival((n) => n + 1);
  }, [overlays, isHere]);
  return h(
    PageArrival.Provider,
    { value: arrival },
    h(PageOverlaysProvider, { value: overlays }, h(AppCenterPage)),
  );
}

async function open(
  workbenches: WorkbenchInfo[],
  options: {
    layout?: AppCenterLayout;
    building?: string[];
    otherProject?: boolean;
    receipts?: Array<{ name: string; plugin: string; version: string }>;
  } = {},
) {
  setActiveStrings(en);
  const server = agentServer(undefined, {
    workbenches,
    ...(options.receipts !== undefined ? { parts: { receipts: options.receipts } } : {}),
    ...(options.layout !== undefined ? { appCenterLayout: options.layout } : {}),
    ...(options.otherProject === true ? { otherProject: true } : {}),
  });
  for (const id of options.building ?? []) server.setBuilding(id, true);
  const router = await mountAgentApp(h(ThemeProvider, null, h(AppCenterSlot)), {
    route: "/apps",
    at: "/apps",
    extra: [
      { path: "/app/:projectId/:agentId/:workbenchId", element: h("p", null, "Workbench page") },
      {
        path: "/app/:projectId/:agentId/:workbenchId/:tabKey",
        element: h("p", null, "Workbench page"),
      },
    ],
    // The App Center's windows live in the shell's layer over the page area, beside every page.
    layers: [
      h(ThemeProvider, null, h(WorkspaceWindows)),
      h(RunningList),
      ...(options.otherProject === true ? [h(SwitchProject)] : []),
    ],
  });
  await until(
    () => grid() !== null || document.body.textContent?.includes(en.appCenter.emptyTitle) === true,
  );
  return { server, router };
}

/** Leaves the window in front the way a user does: Back, to the view it was opened over. */
const back = (router: { navigate(to: number): unknown }) => run(() => router.navigate(-1));

/** Settles, letting real time pass too (the page gathers workbench news for a moment). */
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (ready()) return;
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error("the page never reached the awaited state");
}

/** What a reader reads of an element: its text outside `aria-hidden` subtrees (a letter tile). */
function spoken(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(spoken).join(" ").replace(/\s+/g, " ").trim();
}

const grid = () =>
  document.querySelector<HTMLUListElement>(`ul[aria-label="${en.appCenter.title}"]`);
/** The grid's items in order: an app by its key, a folder as `folder:<name>`. */
const order = () =>
  [...(grid()?.children ?? [])].map((li) => {
    const el = li as HTMLElement;
    return el.dataset["app"] ?? `folder:${spoken(el.querySelector("button")!)}`;
  });
const item = (id: string) => document.querySelector<HTMLLIElement>(`li[data-app="${id}"]`)!;
const tileButton = (id: string) => item(id).querySelector("button")!;
const folderButton = (name: string) =>
  [...document.querySelectorAll<HTMLLIElement>("li[data-folder] > button")].find(
    (b) => spoken(b) === name,
  )!;

/** An app's window by its title, shown or minimized, and the frame inside it. */
const windowOf = (title: string) =>
  document.querySelector<HTMLElement>(`section[aria-label="${title}"]`);
const frameOf = (title: string) => windowOf(title)?.querySelector("iframe") ?? null;
/** Whether the element is on screen and reachable: no window around it is hidden. */
const reachable = (el: Element) => el.closest("[data-window]")?.hasAttribute("inert") === false;
/** The tile's accessible name with the state it carries. */
const tileNamed = (id: string) => tileButton(key(id)).getAttribute("aria-label");
/** The running apps the outside list shows, each with whether its window is in front. */
const listed = () =>
  [...document.querySelectorAll('ul[aria-label="Running apps"] button')].map(
    (b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? " (in front)" : ""}`,
  );

const menu = () => document.querySelector<HTMLElement>('[role="menu"]');

/** A right-click, which focuses the button it lands on first, as a browser's press does. */
async function rightClick(target: Element, x = 40, y = 60): Promise<boolean> {
  (target.closest("button") as HTMLElement | null)?.focus();
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: x,
    clientY: y,
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  await settle();
  return event.defaultPrevented;
}

async function press(target: HTMLElement, init: KeyboardEventInit): Promise<void> {
  target.focus();
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
  await settle();
}

/** A press: focus on the button, then its click, as a browser's pointer gives them. */
async function pressOn(target: HTMLElement): Promise<void> {
  target.focus();
  await click(target);
}

/** Esc where focus is, as a reader presses it: the kit's layers hear it on the document. */
async function pressEscape(): Promise<void> {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await settle();
}

/** Drags `from` over `to` and drops it at `x` of it, on tiles 100 px wide in one row. */
async function drag(from: Element, to: HTMLElement, x: number): Promise<void> {
  const tiles = [...from.parentElement!.children];
  layRow(tiles);
  await take(from);
  await carry(to, tiles.indexOf(to) * 112 + x);
  await letGo();
}

/** The new-folder dialog's checkbox for the app titled `title`. */
const appBox = (title: string) =>
  [...topDialog().querySelectorAll<HTMLElement>('[role="checkbox"]')].find((box) =>
    spoken(box.closest('[data-slot="field"]')!).startsWith(title),
  )!;
/** The titles of the apps checked in the new-folder dialog, in its order. */
const checkedApps = () =>
  [...topDialog().querySelectorAll<HTMLElement>('[role="checkbox"]')]
    .filter((box) => box.getAttribute("aria-checked") === "true")
    .map((box) => spoken(box.closest('[data-slot="field"]')!.querySelector("label .break-words")!));

/** Drags an app of the open folder out onto the home grid. */
async function dragOut(id: string): Promise<void> {
  await take(item(id));
  await carry(grid()!, 60);
  await letGo();
}

const news = (event: string) =>
  run(() =>
    window.dispatchEvent(
      new CustomEvent(event, {
        detail: { projectId: PROJECT_ID, agentId: AGENT_ID, workbenchId: "board" },
      }),
    ),
  );

afterEach(async () => {
  await unmountAll();
  setActiveStrings(zh);
});

it("shows each tile as its icon and name, in the server's order, with the Agent in its accessible name", async () => {
  await open([
    workbench("board"),
    workbench("notes"),
    workbench("hidden", { appCenter: { show: false } }),
  ]);
  expect(order()).toEqual([key("board"), key("notes")]);
  // The ids are the address, never the text; the Agent is not written on the tile.
  expect(spoken(tileButton(key("board")))).toBe("Board");
  expect(tileNamed("board")).toBe(en.appCenter.tileName("Board", "Helper", null));
  expect(await hint(tileButton(key("board")))).toBeNull();
});

it("draws a declared Lucide icon white on its hue's tile, and the default app icon for an image or none", async () => {
  await open([
    workbench("board", { lucide: { name: "square-kanban", hue: "amber" } }),
    workbench("ghost", { lucide: { name: "no-such-lucide-icon" } }),
    workbench("photo", { icon: { url: "/api/icon.png?rev=1", tint: false } }),
    workbench("mono", { icon: { url: "/api/icon.svg?rev=1", tint: true } }),
    workbench("plain"),
  ]);
  const tile = (id: string) => item(key(id)).querySelector<HTMLElement>(".pk-app-icon")!;
  const art = (id: string) => tile(id).querySelector("img")?.getAttribute("src") ?? "";
  await until(() => tile("board").querySelector("svg") !== null);
  expect(tile("board").querySelector("svg")!.classList.contains("lucide-square-kanban")).toBe(true);
  // amber has no white-carrying tile of its own: it lands on orange.
  expect(tile("board").style.background).toBe("var(--app-tile-orange)");
  // An id Lucide does not have is no icon: the default app icon, on no tile.
  await until(() => art("ghost") !== "");
  expect(art("ghost")).toMatch(/default\.svg/);
  expect(tile("ghost").style.background).toBe("");
  // A monochrome SVG is its mark, white on a tile, once the hidden <img> that asks for it has it; a
  // raster icon and none wear the default app icon.
  await run(async () => {
    tile("mono").querySelector("img[hidden]")!.dispatchEvent(new Event("load"));
  });
  expect(tile("mono").querySelector<HTMLElement>(":scope > span")!.style.mask).toContain(
    "/api/icon.svg",
  );
  for (const id of ["photo", "plain"]) expect(art(id)).toMatch(/default\.svg/);
  // One that does not load gives way to the default app icon, not to an empty tile.
  await run(async () => {
    tile("mono").querySelector("img")!.dispatchEvent(new Event("error"));
  });
  expect(art("mono")).toMatch(/default\.svg/);
  // Never the app's own raster, never a letter.
  expect(document.querySelector('img[src*="icon.png"]')).toBeNull();
  expect(tile("plain").textContent).toBe("");
});

it("opens an app windowed over the grid, and its close returns to the grid", async () => {
  const { router } = await open([workbench("board")]);
  await click(tileButton(key("board")));
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
  await until(() => document.querySelector('section[aria-label="Board"]') !== null);
  // The grid stays mounted underneath, out of reach.
  expect(grid()?.closest("[data-window]")?.hasAttribute("inert")).toBe(true);

  await pageAction("Board", en.appCenter.windowClose);
  expect(whereIs(router)).toBe("/apps");
  expect(grid()?.closest("[data-window]")?.hasAttribute("inert")).toBe(false);
  expect(document.activeElement).toBe(tileButton(key("board")));
});

it("leaves an app for its tile with Back, still running, and its tile brings back the same window", async () => {
  const { router } = await open([workbench("board"), workbench("notes")]);
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;

  await back(router);
  expect(whereIs(router)).toBe("/apps");
  expect(reachable(grid()!)).toBe(true);
  // The app keeps running: its frame is the same element, mounted but out of sight and reach.
  expect(frame.isConnected).toBe(true);
  expect(reachable(frame)).toBe(false);
  expect(tileNamed("board")).toBe(en.appCenter.tileName("Board", "Helper", en.appCenter.running));
  expect(await hint(tileButton(key("board")))).toBeNull();
  expect(tileNamed("notes")).toBe(en.appCenter.tileName("Notes", "Helper", null));

  await click(tileButton(key("board")));
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
  expect(frameOf("Board")).toBe(frame);
  expect(reachable(frame)).toBe(true);
  expect(reachable(grid()!)).toBe(false);
  expect(document.querySelectorAll("iframe")).toHaveLength(1);

  // Back leaves the window again, the app still running.
  await back(router);
  expect(whereIs(router)).toBe("/apps");
  expect(frame.isConnected).toBe(true);
  expect(tileNamed("board")).toBe(en.appCenter.tileName("Board", "Helper", en.appCenter.running));
});

it("closing an app ends it: the frame goes, the tile is plain, and opening it starts anew", async () => {
  await open([workbench("board")]);
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;

  await pageAction("Board", en.appCenter.windowClose);
  expect(frame.isConnected).toBe(false);
  expect(windowOf("Board")).toBeNull();
  expect(tileNamed("board")).toBe(en.appCenter.tileName("Board", "Helper", null));
  expect(reachable(grid()!)).toBe(true);

  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  expect(frameOf("Board")).not.toBe(frame);
});

it("keeps several apps running at once, and through a visit to another page", async () => {
  const { router } = await open([workbench("board"), workbench("notes")]);
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  const board = frameOf("Board")!;
  await back(router);
  await click(tileButton(key("notes")));
  await until(() => frameOf("Notes") !== null);
  const notes = frameOf("Notes")!;
  await back(router);
  expect(tileNamed("board")).toBe(en.appCenter.tileName("Board", "Helper", en.appCenter.running));
  expect(tileNamed("notes")).toBe(en.appCenter.tileName("Notes", "Helper", en.appCenter.running));

  // Away from the App Center its page is gone, the apps are not, and none is on screen.
  await click([...document.querySelectorAll("a")].find((a) => a.textContent === "Sidebar chat")!);
  expect(whereIs(router)).toBe("/chat");
  expect(grid()).toBeNull();
  expect([board.isConnected, notes.isConnected]).toEqual([true, true]);
  expect([reachable(board), reachable(notes)]).toEqual([false, false]);

  await run(() => router.navigate("/apps"));
  await until(() => grid() !== null);
  await click(tileButton(key("notes")));
  expect(frameOf("Notes")).toBe(notes);
  expect([reachable(board), reachable(notes)]).toEqual([false, true]);
});

it("lists the running apps outside the App Center and brings one back over the page it was on", async () => {
  const { router } = await open([workbench("board"), workbench("notes")]);
  expect(listed()).toEqual([]);
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;
  expect(listed()).toEqual(["Board (in front)"]);
  await back(router);
  await click([...document.querySelectorAll("a")].find((a) => a.textContent === "Sidebar chat")!);
  expect(listed()).toEqual(["Board"]);

  // The running-apps list's own row: the sidebar's app row carries the same name.
  await click(
    [...document.querySelectorAll<HTMLButtonElement>('ul[aria-label="Running apps"] button')].find(
      (b) => b.textContent === "Board",
    )!,
  );
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
  expect(frameOf("Board")).toBe(frame);
  expect(reachable(frame)).toBe(true);
  expect(listed()).toEqual(["Board (in front)"]);

  await back(router);
  expect(whereIs(router)).toBe("/chat");
  expect(frame.isConnected).toBe(true);
  expect(listed()).toEqual(["Board"]);
});

it("says how many apps of a folder are running, on the folder's tile", async () => {
  const layout: AppCenterLayout = {
    v: 1,
    items: [{ type: "folder", id: "fwork", name: "Work", apps: [key("board"), key("notes")] }],
  };
  const { router } = await open([workbench("board"), workbench("notes")], { layout });
  expect(folderButton("Work").getAttribute("aria-label")).toBe(
    en.appCenter.folderName("Work", 2, 0),
  );
  await click(folderButton("Work"));
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  await back(router);
  expect(folderButton("Work").getAttribute("aria-label")).toBe(
    en.appCenter.folderName("Work", 2, 1),
  );
});

it("ends the apps of a Project when the viewer switches to another", async () => {
  const { router } = await open([workbench("board")], { otherProject: true });
  await click(tileButton(key("board")));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;
  await back(router);
  expect(frame.isConnected).toBe(true);

  await click(button("Switch Project"));
  expect(frame.isConnected).toBe(false);
});

it("opens an app full screen from its menu, carrying the way back to its window", async () => {
  const { router } = await open([workbench("board", { appCenter: { show: true, tab: "main" } })]);
  await rightClick(tileButton(key("board")));
  await click(menuItem(en.appCenter.menu.openFullScreen));
  expect(whereIs(router)).toBe(`/app/${PROJECT_ID}/${AGENT_ID}/board/main`);
  expect(router.state.location.state).toEqual({
    returnTo: `/apps?app=${encodeURIComponent(key("board"))}`,
  });
});

it("opens the Agent's Workbenches sub-page from a tile's View in agent settings", async () => {
  const { router } = await open([workbench("board")]);
  await rightClick(tileButton(key("board")));
  await click(menuItem(en.appCenter.menu.viewInSettings));
  expect(whereIs(router)).toBe(`/agents/${AGENT_ID}?tab=workbenches`);
});

it("keeps the App Center visibility action without a pin-to-sidebar setting", async () => {
  const { server } = await open([workbench("board", { showInSidebar: true })]);
  await rightClick(tileButton(key("board")));
  expect(menuItem(en.appCenter.menu.removeFromAppCenter)).toBeTruthy();
  expect(() => menuItem("Show in the sidebar")).toThrow();
  expect(server.writes().filter((write) => write.path.endsWith("/sidebar"))).toEqual([]);
});

it("does not open a building app, and turns it live when the server says it loaded", async () => {
  const { server, router } = await open([workbench("board")], { building: ["board"] });
  expect(item(key("board")).dataset["build"]).toBe("building");
  expect(tileButton(key("board")).getAttribute("aria-disabled")).toBe("true");
  await click(tileButton(key("board")));
  expect(whereIs(router)).toBe("/apps");
  await rightClick(tileButton(key("board")));
  expect(menuItem(en.appCenter.menu.open).getAttribute("aria-disabled")).toBe("true");
  expect(menuItem(en.appCenter.menu.openFullScreen).getAttribute("aria-disabled")).toBe("true");
  await pressEscape();

  server.setBuilding("board", false);
  await news(WORKBENCH_UPDATED_EVENT);
  await until(() => item(key("board")).dataset["build"] === "ready");
  await click(tileButton(key("board")));
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
});

it("turns a tile to building when the server starts loading its workbench", async () => {
  const { server } = await open([workbench("board")]);
  expect(item(key("board")).dataset["build"]).toBe("ready");
  server.setBuilding("board", true);
  await news(WORKBENCH_BUILDING_EVENT);
  await until(() => item(key("board")).dataset["build"] === "building");
});

it("still opens a failed app, and its menu shows the recorded error", async () => {
  const { router } = await open([
    workbench("board", { error: "index.ts:1:1 TS1005 ';' expected" }),
  ]);
  expect(tileButton(key("board")).getAttribute("aria-label")).toBe(
    en.appCenter.tileName("Board", "Helper", en.appCenter.broken),
  );
  await rightClick(tileButton(key("board")));
  await click(menuItem(en.appCenter.menu.showError));
  expect(topDialog().textContent).toContain("index.ts:1:1 TS1005 ';' expected");
  await click(button(en.common.close));
  await click(tileButton(key("board")));
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
});

it("notes when a failed reload still has its previous live Page serving", async () => {
  const { router } = await open([
    workbench("board", {
      pageId: "page-2026-12-26-11111111111111",
      error: "reload boom",
    }),
  ]);
  const trigger = tileButton(key("board"));
  expect(trigger.getAttribute("aria-label")).toBe(
    en.appCenter.tileName("Board", "Helper", en.appCenter.brokenServing),
  );
  expect(trigger.dataset["hint"]).toBe(en.appCenter.failedServingTip("Board", "Helper"));
  await rightClick(trigger);
  await click(menuItem(en.appCenter.menu.showError));
  expect(topDialog().textContent).toContain("reload boom");
  await click(button(en.common.close));
  await click(trigger);
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
});

it("offers the recorded error's report, and Fix with AI, which asks before it opens a chat", async () => {
  const error = "index.ts:1:1 TS1005 ';' expected";
  localStorage.clear();
  const { router } = await open([workbench("board", { error })]);
  await rightClick(tileButton(key("board")));
  await click(menuItem(en.appCenter.menu.showError));
  await click(topDialog().querySelector("[data-report-issue]")!);
  expect(reportStore.getState().open?.output?.text).toBe(error);
  expect(reportStore.getState().open?.facts).toContainEqual(["Workbench", "board"]);
  closeReport();

  await click(buttonIn(topDialog(), en.plugins.repair));
  // The error's dialog gives way to the question, and nothing has moved yet.
  expect(topDialog().getAttribute("aria-label")).toBe(en.plugins.repairTitle("Board"));
  expect(whereIs(router)).toBe("/apps");
  await click(buttonIn(topDialog(), en.plugins.repairOpen));
  await until(() => whereIs(router) === "/chat/new");
  const draft = loadDraft(draftKey(ADMIN_ME.user.userId, PROJECT_ID));
  expect(draft).toMatchObject({ agentId: AGENT_ID, workspace: "", aiPrefill: true });
  expect(draft.text).toContain(error);
});

it("reorders by dragging a tile beside another, and stores the order as the viewer's", async () => {
  const { server } = await open([workbench("board"), workbench("notes"), workbench("todo")]);
  // The trailing quarter of the last tile: after it.
  await drag(item(key("board")), item(key("todo")), 90);
  expect(order()).toEqual([key("notes"), key("todo"), key("board")]);
  expect(server.appCenterLayout()).toEqual({
    v: 1,
    items: [
      { type: "app", app: key("notes") },
      { type: "app", app: key("todo") },
      { type: "app", app: key("board") },
    ],
  });
});

it("reorders from the menu, and a refused write puts the grid back to what is stored", async () => {
  const { server } = await open([workbench("board"), workbench("notes")]);
  await rightClick(tileButton(key("notes")));
  // The first tile cannot go further forward.
  await click(menuItem(en.appCenter.menu.moveForward));
  expect(order()).toEqual([key("notes"), key("board")]);

  server.refuseNext(500, "internal", "disk full");
  await rightClick(tileButton(key("notes")));
  await click(menuItem(en.appCenter.menu.moveBackward));
  await until(() => order()[0] === key("notes"));
  expect(server.appCenterLayout()?.items[0]).toEqual({ type: "app", app: key("notes") });
});

it("makes a folder by dropping a tile onto another, then renames and ungroups it", async () => {
  const { server } = await open([workbench("board"), workbench("notes"), workbench("todo")]);
  // The middle of a tile: into it.
  await drag(item(key("todo")), item(key("board")), 50);
  expect(order()).toEqual([`folder:${en.appCenter.newFolder}`, key("notes")]);

  await rightClick(folderButton(en.appCenter.newFolder));
  await click(menuItem(en.appCenter.menu.rename));
  await type(topDialog().querySelector("input")!, "  Daily  ");
  await click(button(en.common.save));
  expect(order()).toEqual(["folder:Daily", key("notes")]);
  expect(server.appCenterLayout()?.items[0]).toMatchObject({
    type: "folder",
    name: "Daily",
    apps: [key("board"), key("todo")],
  });

  await rightClick(folderButton("Daily"));
  await click(menuItem(en.appCenter.menu.dissolve));
  expect(order()).toEqual([key("board"), key("todo"), key("notes")]);
});

it("makes a folder from the keyboard with Move to…, and opens it in a popover by its tile", async () => {
  await open([workbench("board"), workbench("notes")]);
  await press(tileButton(key("notes")), { key: "F10", shiftKey: true });
  await click(menuItem(en.appCenter.menu.moveTo));
  // Move to is a submenu of folder actions, entered at its first row. The full app picker lives
  // in the creation dialog. The menu gives it the focus a moment after it is there.
  await until(() => spoken(document.activeElement!) === en.appCenter.menu.newFolder);
  expect(spoken(document.activeElement!)).toBe(en.appCenter.menu.newFolder);
  expect(document.activeElement?.closest('[role="menu"]')?.textContent).not.toContain("Board");
  await click(menuItem(en.appCenter.menu.newFolder));
  await click(appBox("Board"));
  await click(buttonIn(topDialog(), en.appCenter.newFolderCreate));
  expect(order()).toEqual([`folder:${en.appCenter.newFolder}`]);

  await click(folderButton(en.appCenter.newFolder));
  const trigger = folderButton(en.appCenter.newFolder);
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  // Not a modal: the grid beside it stays reachable.
  expect(panel.getAttribute("aria-modal")).not.toBe("true");
  expect(reachable(grid()!)).toBe(true);
  expect(document.getElementById(panel.getAttribute("aria-labelledby")!)?.textContent).toBe(
    en.appCenter.newFolder,
  );
  expect(
    [...panel.querySelectorAll("li[data-app]")].map((li) => (li as HTMLElement).dataset["app"]),
  ).toEqual([key("board"), key("notes")]);

  await dragOut(key("notes"));
  expect(order()).toEqual([key("board"), key("notes")]);
  expect(document.querySelector(".ui-scrim")).toBeNull();
});

it("returns a windowed app to its folder and closes the folder back to its trigger", async () => {
  const { router } = await open([workbench("notes"), workbench("board")], {
    layout: {
      v: 1,
      items: [{ type: "folder", id: "study", name: "Study", apps: [key("notes"), key("board")] }],
    },
  });
  const trigger = folderButton("Study");
  await pressOn(trigger);
  await click(tileButton(key("notes")));
  // The panel goes with its page, and the address still names the folder under the app.
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(whereIs(router)).toBe("/apps?folder=study&app=helper%2Fnotes");
  await pageAction("Notes", en.appCenter.windowClose);
  expect(whereIs(router)).toBe("/apps?folder=study");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");

  await rightClick(tileButton(key("notes")));
  // Escape closes the menu from inside it, and it takes the focus a frame after it opens.
  await until(() => menu()?.contains(document.activeElement) === true);
  await pressEscape();
  expect(menu()).toBeNull();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  // Focus is back on the tile, which shows no hint repeating its name (#2172): the next Esc
  // closes the folder.
  expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  await pressEscape();
  expect(whereIs(router)).toBe("/apps");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
});

it("opens a second folder directly and leaves focus in the newly opened group", async () => {
  await open([workbench("board"), workbench("notes"), workbench("tasks"), workbench("todo")], {
    layout: {
      v: 1,
      items: [
        { type: "folder", id: "first", name: "Work", apps: [key("board"), key("tasks")] },
        { type: "folder", id: "second", name: "Study", apps: [key("notes"), key("todo")] },
      ],
    },
  });
  await pressOn(folderButton("Work"));
  await pressOn(folderButton("Study"));
  expect(folderButton("Work").getAttribute("aria-expanded")).toBe("false");
  const second = folderButton("Study");
  expect(second.getAttribute("aria-expanded")).toBe("true");
  expect(
    document
      .getElementById(second.getAttribute("aria-controls")!)
      ?.contains(document.activeElement),
  ).toBe(true);
  // The focused tile's hint closes first, then the folder, handing focus to its tile.
  await pressEscape();
  await pressEscape();
  expect(second.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(second);
});

it("makes a folder of the apps checked in the header's New folder, at the first one's place", async () => {
  const { server } = await open([workbench("board"), workbench("notes"), workbench("todo")]);
  await click(button(en.appCenter.newFolderAction));
  const dialog = topDialog();
  const name = dialog.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!;
  // The starting name is selected, so typing replaces it.
  expect(name.value).toBe(en.appCenter.newFolder);
  expect([name.selectionStart, name.selectionEnd]).toEqual([0, name.value.length]);
  expect(checkedApps()).toEqual([]);
  // Create is pressable with nothing picked: it says two apps are needed and makes nothing.
  const before = order();
  await click(buttonIn(dialog, en.appCenter.newFolderCreate));
  expect(dialog.textContent).toContain(en.appCenter.newFolderAppsRequired);
  expect(order()).toEqual(before);
  expect(topDialog()).toBe(dialog);

  await click(appBox("Todo"));
  await click(appBox("Notes"));
  await type(name, "Daily");
  await click(buttonIn(dialog, en.appCenter.newFolderCreate));
  expect(order()).toEqual([key("board"), "folder:Daily"]);
  expect(server.appCenterLayout()?.items).toEqual([
    { type: "app", app: key("board") },
    { type: "folder", id: expect.any(String), name: "Daily", apps: [key("notes"), key("todo")] },
  ]);
});

it("opens New folder… from a tile's Move to… with one app checked and asks for a second member on Create", async () => {
  const layout: AppCenterLayout = {
    v: 1,
    items: [{ type: "folder", id: "fwork", name: "Work", apps: [key("todo"), key("board")] }],
  };
  const { server } = await open([workbench("board"), workbench("notes"), workbench("todo")], {
    layout,
  });
  await rightClick(tileButton(key("notes")));
  await click(menuItem(en.appCenter.menu.moveTo));
  await click(menuItem(en.appCenter.menu.newFolder));
  expect(checkedApps()).toEqual(["Notes"]);
  // An app in a folder says which; picking it takes it out of there.
  expect(appBox("Todo").closest('[data-slot="field"]')?.textContent).toContain(
    en.appCenter.newFolderInFolder("Work"),
  );
  await click(buttonIn(topDialog(), en.appCenter.newFolderCreate));
  expect(topDialog().textContent).toContain(en.appCenter.newFolderAppsRequired);
  await click(appBox("Todo"));
  expect(topDialog().textContent).not.toContain(en.appCenter.newFolderAppsRequired);
  await click(buttonIn(topDialog(), en.appCenter.newFolderCreate));
  expect(order()).toEqual([key("board"), `folder:${en.appCenter.newFolder}`]);
  expect(server.appCenterLayout()?.items[1]).toMatchObject({
    type: "folder",
    name: en.appCenter.newFolder,
    apps: [key("todo"), key("notes")],
  });
});

it("asks before restoring the default order, and only the confirmation clears the layout", async () => {
  const layout: AppCenterLayout = {
    v: 1,
    items: [
      { type: "app", app: key("notes") },
      { type: "app", app: key("board") },
    ],
  };
  const { server } = await open([workbench("board"), workbench("notes")], { layout });
  expect(order()).toEqual([key("notes"), key("board")]);
  // The grid's empty space has a menu of its own.
  await rightClick(grid()!.parentElement!);
  await click(menuItem(en.appCenter.menu.restoreDefault));
  expect(topDialog().textContent).toContain(en.appCenter.restoreBody);
  await click(button(en.common.cancel));
  expect(server.appCenterLayout()).toEqual(layout);

  await rightClick(grid()!.parentElement!);
  await click(menuItem(en.appCenter.menu.restoreDefault));
  await click(button(en.appCenter.restoreConfirm));
  expect(server.appCenterLayout()).toBeNull();
  expect(order()).toEqual([key("board"), key("notes")]);
});

it("opens a tile's menu on right-click, Shift+F10 and the ContextMenu key; Esc closes it and hands focus back", async () => {
  await open([workbench("board")]);
  const tile = tileButton(key("board"));
  expect(await rightClick(tile, 120, 80)).toBe(true);
  expect(menu()?.getAttribute("aria-label")).toBe("Board");
  await pressEscape();
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(tile);

  await press(tile, { key: "F10", shiftKey: true });
  expect(menu()).not.toBeNull();
  await pressEscape();
  await press(tile, { key: "ContextMenu" });
  expect(menu()).not.toBeNull();
  await pressEscape();
  expect(menu()).toBeNull();

  // Outside the App Center the browser's own menu stays.
  expect(await rightClick(document.body)).toBe(false);
});

it("with nothing shown, explains workbenches and offers to have one built for the App Center", async () => {
  await open([workbench("hidden", { appCenter: { show: false } })]);
  expect(document.body.textContent).toContain(en.appCenter.empty);
  await click(button(en.aiCreate.withAi));
  // The full prompt the dialog previews ends in the fixed request for an App Center workbench.
  expect(topDialog().textContent).toContain(en.appCenter.aiCreateTail);
});
