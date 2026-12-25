/** @vitest-environment jsdom */
/**
 * The real window host and Apps group share one page workspace.
 *
 * No hover hint repeats a title already on screen: an app's row, its App Center tile and the App
 * Center's own nav row show none, while the row's close button and the group's icon-only
 * controls keep the hint that names them.
 *
 * Sound, among the rest: an app whose page reports sound (lib/frame-audio.ts) wears a speaker on
 * its row, and a click mutes it — the page is told, the account keeps it, and a muted app shows
 * the crossed speaker while silent until it is unmuted. A reload reads the mute back and tells
 * the page at once; a report from anything but the app's own frame, or from another origin,
 * shows nothing.
 */
import { createElement as h, useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { UiPrefs, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import * as api from "../src/api/endpoints";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { WorkspaceWindows, pageAction } from "./helpers/workspace-windows";
import { detachDockPage, isTabShown } from "@prismshadow/penguin-library-session/web";
import { useAppDockDrop } from "@prismshadow/penguin-library-workspace/web/page-workspace/app-dock-drop";
import { pageDropArea } from "../src/lib/page-drop";
import { usePageWorkspace } from "../src/lib/page-workspace-context";
import { dockPageKey, sessionAppPair } from "../src/lib/session-app-dock";
import { useRestoreApp } from "../src/lib/running-apps";
import { shortcutOfWorkbench } from "../src/lib/workbench-shortcut";
import { locatedAppKey } from "../src/lib/app-center-path";
import { publishPageAgent } from "../src/lib/page-agent";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { WORKBENCH_UPDATED_EVENT } from "../src/lib/workbench-tabs";
import { AUDIO_MUTE_MESSAGE, AUDIO_REPORT_MESSAGE } from "../src/lib/frame-audio";
import { UNSAVED_MESSAGE } from "../src/lib/frame-unsaved";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { useProject } from "../src/state/project";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";
import { ThemeProvider } from "../src/state/theme";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { sidebarDeps } from "../src/web-app/sidebar/deps";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import {
  AGENT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  whereIs,
} from "./helpers/agent-app";
import {
  button,
  click,
  entryWords,
  menuItem,
  mount,
  pressEscape,
  run,
  unmountAll,
  waitForMotion,
} from "./helpers/dom";
import { carry, letGo, take } from "./helpers/drag";
import { hint } from "./helpers/kit-dom";

const page = (id: string, key: string, title: string) => ({
  id: `${id}.${key}`,
  key,
  title,
  renderer: {
    iframe: {
      src: `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/workbenches/${id}/ui/${key}.html`,
    },
  },
});

const workbench = (id: string, over: Partial<WorkbenchInfo> = {}): WorkbenchInfo => ({
  id,
  name: id,
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  loadedAt: "2026-11-04T00:00:00Z",
  error: null,
  hints: [],
  tabs: [page(id, "main", id[0]!.toUpperCase() + id.slice(1))],
  appCenter: { show: true },
  ...over,
});

const key = (id: string, agentId = AGENT_ID) => `${agentId}/${id}`;

/** Open a fixture workbench through the same action used by Agent settings. */
function Launchers({ items }: { items: WorkbenchInfo[] }) {
  const restore = useRestoreApp();
  return items.flatMap((item) =>
    [null, "m1"].map((machine) => {
      const id = locatedAppKey(AGENT_ID, item.id, machine);
      return h(
        "button",
        {
          key: id,
          onClick: () =>
            restore(
              id,
              shortcutOfWorkbench(
                PROJECT_ID,
                { agentId: AGENT_ID, agentName: "Helper" },
                item,
                machine,
              ),
            ),
        },
        "Launch " + id,
      );
    }),
  );
}
const launch = (id: string) => click(button("Launch " + id));

/** Makes another Agent the current one, as the new-chat picker does. */
function SwitchAgent() {
  const { setCurrentAgentId } = useProject();
  return h("button", { type: "button", onClick: () => setCurrentAgentId("second") }, "Switch");
}

/** A conversation of `agentId` on `machineId`: the chat page says which Agent for the list. */
function Conversation({ agentId, machineId }: { agentId: string; machineId: string | null }) {
  const projectId = useProject().currentProject?.projectId ?? null;
  useEffect(
    () => (projectId === null ? undefined : publishPageAgent({ projectId, agentId, machineId })),
    [projectId, agentId, machineId],
  );
  return h("p", null, `Conversation of ${agentId}`);
}
const HERE = "/chat/here";

/** The page area's drop target, reduced to the drop it performs. */
function DropTarget() {
  const workspace = usePageWorkspace()!;
  const preview = useAppDockDrop();
  const pair = sessionAppPair(workspace.layout);
  return h(
    "button",
    {
      type: "button",
      onClick: () => pair && workspace.dockRunningApp(pair.session, pair.app),
    },
    "Drop on its conversation",
    preview,
  );
}

/** The real column with nothing but its fixed nav block, beside the Apps list. */
const Column = sidebarDeps.provide(
  {
    sections: [],
    modes: [],
    badges: [],
    useModes: () => [],
    useNotes: () => new Map(),
    drafts: {} as never,
  },
  Sidebar,
);
/** The nav rows that are the current page, by their names. */
const litNav = () =>
  [...document.querySelectorAll('aside[aria-label="Nav"] nav [aria-current="page"]')].map((el) =>
    el.textContent?.trim(),
  );

async function open(
  workbenches: WorkbenchInfo[],
  options: {
    second?: WorkbenchInfo[];
    at?: string;
    admin?: boolean;
    nav?: boolean;
    folded?: boolean;
    prefs?: UiPrefs;
  } = {},
) {
  setActiveStrings(en);
  const server = agentServer(undefined, {
    workbenches,
    ...(options.prefs !== undefined && { prefs: options.prefs }),
    admin: options.admin ?? true,
    moreAgents: [{ agentId: "second", name: "Second" }],
    otherWorkbenches: { second: options.second ?? [] },
    machines: [{ machineId: "m1", alias: "box", agents: [AGENT_ID] }],
  });
  const router = await mountAgentApp(h(ThemeProvider, null, h(AppCenterPage)), {
    route: "/apps",
    at: options.at ?? HERE,
    pages: SYSTEM_APP_PAGES,
    extra: [
      ...SYSTEM_APP_PAGES.filter((p) => p.app).map((p) => ({
        path: p.path,
        element: h("p", null, p.key),
      })),
      { path: HERE, element: h(Conversation, { agentId: AGENT_ID, machineId: null }) },
      { path: "/chat/second", element: h(Conversation, { agentId: "second", machineId: null }) },
      {
        path: "/chat/on-machine",
        element: h(Conversation, { agentId: AGENT_ID, machineId: "m1" }),
      },
    ],
    // Beside every page, as the shell mounts them: the windows' layer and the sidebar.
    layers: [
      h(
        ThemeProvider,
        null,
        h(
          WorkspaceWindows,
          null,
          h(DropTarget),
          options.nav
            ? h(
                CompanyProvider,
                null,
                h(
                  SidebarProvider,
                  { defaultOpen: options.folded !== true },
                  h("aside", { "aria-label": "Nav" }, h(Column)),
                ),
              )
            : null,
        ),
      ),
      h(SwitchAgent),
      h(Launchers, { items: workbenches }),
    ],
  });
  current = router;
  return { server, router };
}

/** Settles, letting real time pass too (a list gathers workbench news for a moment). */
let current: { state: { location: { pathname: string; search: string } } } | null = null;
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (ready()) return;
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error(
    `the page never reached the awaited state: ${current === null ? "" : whereIs(current)} ${JSON.stringify(rows())} ${document.body.textContent?.slice(0, 300)}`,
  );
}

/** What a reader reads of an element: its text outside `aria-hidden` subtrees (a letter tile). */
function spoken(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return "";
  return [...node.childNodes].map(spoken).join(" ").replace(/\s+/g, " ").trim();
}

const group = () => document.querySelector<HTMLElement>(`ul[aria-label="${en.sidebarApps.title}"]`);
const row = (appKey: string) =>
  group()?.querySelector<HTMLButtonElement>(`[data-app-row="${appKey}"]`) ?? null;
/** The rows in order, each as its name, with "(lit)" on the one whose window is in front. */
const rows = () =>
  [...(group()?.querySelectorAll<HTMLButtonElement>("[data-app-row]") ?? [])].map(
    (b) =>
      `${b.getAttribute("aria-label") ?? spoken(b)}${b.getAttribute("aria-current") === "page" ? " (lit)" : ""}`,
  );
/** Opens a row's menu from its "more" button. */
const openMenu = (appKey: string) =>
  click(row(appKey)!.closest("li")!.querySelector(`button[aria-label="${en.chat.moreActions}"]`)!);
/** A row's close button, always shown at its end. */
const closeOf = (appKey: string) =>
  row(appKey)!
    .closest("li")!
    .querySelector<HTMLButtonElement>(`button[aria-label="${en.common.close}"]`)!;
const menuLabels = () =>
  [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map(entryWords);
/** Everything a running app's menu holds. */
const APP_MENU = [
  en.pageWorkspace.separateTab,
  en.sidebarApps.fullScreen,
  en.sidebarApps.reload,
  en.common.close,
];
const windowOf = (title: string) =>
  document.querySelector<HTMLElement>(`section[aria-label="${title}"]`);
const frameOf = (title: string) => windowOf(title)?.querySelector("iframe") ?? null;
/** Whether the element is on screen and reachable: no window around it is hidden. */
const reachable = (el: Element) => el.closest("[data-window]")?.hasAttribute("inert") === false;
const news = (agentId = AGENT_ID) =>
  run(() =>
    window.dispatchEvent(
      new CustomEvent(WORKBENCH_UPDATED_EVENT, { detail: { projectId: PROJECT_ID, agentId } }),
    ),
  );
/** Leaves the window in front the way a user does now: Back, to the view it was opened over. */
const back = (router: { navigate(to: number): unknown }) => run(() => router.navigate(-1));
const running = (title: string, agent: string | null = null) =>
  en.sidebarApps.rowName(title, agent, en.appCenter.running);

/** A row's speaker: shown while its app sounds or is muted. */
const speakerOf = (appKey: string) =>
  row(appKey)?.closest("li")?.querySelector<HTMLButtonElement>("button[data-audio]") ?? null;
/** The page in `title`'s window says whether it sounds, as the page's audio script does. */
const sounds = (
  title: string,
  audible: boolean,
  from: { source?: Window | null; origin?: string } = {},
) =>
  run(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: AUDIO_REPORT_MESSAGE, audible },
        origin: from.origin ?? window.location.origin,
        source: from.source === undefined ? frameOf(title)!.contentWindow : from.source,
      }),
    ),
  );
const muteMessage = (muted: boolean) =>
  [{ type: AUDIO_MUTE_MESSAGE, muted }, window.location.origin] as const;

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  setActiveStrings(zh);
  // The current Agent is remembered per browser: a switch in one scenario must not open the next.
  localStorage.clear();
});

it("leaves installed workbenches out of Apps until this window opens them", async () => {
  const { server, router } = await open(
    [
      workbench("board"),
      workbench("quiet", { showInSidebar: false }),
      workbench("headless", { tabs: [] }),
    ],
    { second: [workbench("notes")] },
  );
  expect(group()).toBeNull();
  server.putWorkbench(workbench("newly-installed"));
  await news();
  await run(() => router.navigate("/chat/second"));
  expect(group()).toBeNull();
  expect(server.writes().filter((request) => request.path.endsWith("/sidebar"))).toEqual([]);
});

it("marks an app's row with its App Center tile and drawing: the default app icon for an app with none", async () => {
  await open([workbench("board")], { at: "/apps" });
  const tileIcon = () =>
    document.querySelector<HTMLElement>(`li[data-app="${key("board")}"] .pk-app-icon`);
  await until(() => tileIcon() !== null);
  const tile = tileIcon()!;
  await launch(key("board"));
  await until(() => row(key("board")) !== null);
  const mark = row(key("board"))!.querySelector<HTMLElement>(".pk-app-icon")!;
  const art = (el: Element) => el.querySelector("img")?.getAttribute("src") ?? "";

  // A third party's app with no icon of its own wears the default app icon, never a letter: the
  // card and the row draw the same drawing.
  expect(art(tile)).toMatch(/default\.svg/);
  expect(art(mark)).toMatch(/default\.svg/);
  expect(mark.textContent).toBe("");
  // Its icon takes the same slot as the rows of the lists below (ICON_BOX), so their words line up.
  expect(mark.parentElement!.parentElement!.style.width).toBe("1rem");
});

it("opens an app's window over the conversation, lit while in front, and Close returns there", async () => {
  const { router } = await open([workbench("board")]);
  await launch(key("board"));
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("board"))}`);
  await until(() => frameOf("Board") !== null);
  expect(reachable(frameOf("Board")!)).toBe(true);
  expect(rows()).toEqual([`${running("Board")} (lit)`]);

  await pageAction("Board", en.appCenter.windowClose);
  expect(whereIs(router)).toBe(HERE);
  expect(windowOf("Board")).toBeNull();
  expect(group()).toBeNull();
});

it("lights the App Center only while its grid shows, never beside the open app's own row", async () => {
  const { router } = await open([workbench("board")], { nav: true, at: "/apps" });
  await until(() => litNav().length > 0);
  expect(litNav()).toEqual([en.appCenter.title]);

  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  expect(rows()).toEqual([`${running("Board")} (lit)`]);
  expect(litNav()).toEqual([]);
  expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

  await back(router);
  await run(() => router.navigate("/apps"));
  expect(litNav()).toEqual([en.appCenter.title]);
  expect(rows()).toEqual([running("Board")]);
});

for (const folded of [false, true])
  it(`lights no page's row while the page is in a conversation's panel, ${folded ? "folded" : "open"}`, async () => {
    const { router } = await open([workbench("board")], { nav: true, at: "/apps", folded });
    const appCenterRow = () =>
      document.querySelector<HTMLElement>('aside[aria-label="Nav"] a[href="/apps"]');
    await until(() => appCenterRow() !== null);
    const isLit = () => appCenterRow()!.dataset["active"] !== undefined;
    expect(isLit()).toBe(true);
    await launch(key("board"));
    await until(() => row(key("board")) !== null);

    const beside = `beside=${HERE.replace("/chat/", "")}&fromCatalog=1`;
    for (const [path, app] of [
      [`/apps?${beside}`, null],
      [`/apps?app=${encodeURIComponent(key("board"))}&${beside}`, key("board")],
      [`/models?${beside}`, "system_agent/models"],
    ] as const) {
      await run(() => router.navigate(path));
      expect(isLit(), path).toBe(false);
      expect(litNav(), path).toEqual([]);
      if (app !== null) expect(row(app)?.getAttribute("aria-current"), path).toBeNull();
    }

    await run(() => router.navigate(`/apps?${beside}`));
    await click(appCenterRow()!);
    expect(whereIs(router)).toBe("/apps");
    expect(isLit()).toBe(true);
  });

it("shows no hover hint over a title already on screen: an app's row, its tile, the App Center's row; icon-only controls keep theirs", async () => {
  const { router } = await open([workbench("board")], { nav: true, at: "/apps" });
  const tile = () => document.querySelector<HTMLElement>(`li[data-app="${key("board")}"] > button`);
  const appCenterRow = () =>
    document.querySelector<HTMLElement>('aside[aria-label="Nav"] a[href="/apps"]');
  await until(() => tile() !== null && appCenterRow() !== null);
  expect(await hint(tile()!)).toBeNull();
  expect(await hint(appCenterRow()!)).toBeNull();

  await launch(key("board"));
  await until(() => row(key("board")) !== null);
  expect(await hint(row(key("board"))!)).toBeNull();
  // The accessible name still says what the title leaves out.
  expect(row(key("board"))!.getAttribute("aria-label")).toBe(running("Board"));
  expect(await hint(closeOf(key("board")))).toBe(en.common.close);
  expect(await hint(document.querySelector(`button[aria-label="${en.sidebarApps.sort}"]`)!)).toBe(
    en.sidebarApps.sort,
  );

  // Back on the grid, the running app's tile has no hint either.
  await back(router);
  await run(() => router.navigate("/apps"));
  await until(() => tile() !== null);
  expect(await hint(tile()!)).toBeNull();
});

it("leaving the window for the conversation keeps the app running, and its row brings back the same frame", async () => {
  const { router } = await open([workbench("board")]);
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;

  await back(router);
  expect(whereIs(router)).toBe(HERE);
  expect(frame.isConnected).toBe(true);
  expect(reachable(frame)).toBe(false);
  expect(rows()).toEqual([running("Board")]);

  await click(row(key("board"))!);
  expect(frameOf("Board")).toBe(frame);
  expect(reachable(frame)).toBe(true);
});

it("leaves a restored workspace window back to its remaining conversation", async () => {
  const { router } = await open([workbench("board")]);
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board");
  await back(router);
  await click(row(key("board"))!);
  await back(router);
  expect(whereIs(router)).toBe(HERE);
  expect(frame?.isConnected).toBe(true);
  await click(row(key("board"))!);
  await pageAction("Board", en.common.close);
  expect(whereIs(router)).toBe(HERE);
  expect(frame?.isConnected).toBe(false);
});

it("sorts the same open tabs by page order, name, and the most recent selection", async () => {
  await open([workbench("notes"), workbench("board")]);
  await launch(key("notes"));
  await until(() => row(key("notes")) !== null);
  await launch(key("board"));
  await until(() => row(key("board")) !== null);
  const order = () =>
    [...group()!.querySelectorAll("[data-app-row]")].map((el) => el.getAttribute("data-app-row"));
  const sort = async (label: string) => {
    await click(button(en.sidebarApps.sort));
    await click(menuItem(label));
  };
  expect(order()).toEqual([key("notes"), key("board")]);
  await sort(en.sidebarApps.order.name);
  expect(order()).toEqual([key("board"), key("notes")]);
  await sort(en.sidebarApps.order.recent);
  expect(order()).toEqual([key("board"), key("notes")]);
  await click(row(key("notes"))!);
  expect(order()).toEqual([key("notes"), key("board")]);
  await click(row(key("board"))!);
  expect(order()).toEqual([key("board"), key("notes")]);
  await sort(en.sidebarApps.order.default);
  expect(order()).toEqual([key("notes"), key("board")]);
});

it("keeps the open app when changing Agents and leaves the next Agent's unopened apps out", async () => {
  const { router } = await open([workbench("board")], { second: [workbench("notes")] });
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  await back(router);

  await run(() => router.navigate("/chat/second"));
  await until(() => rows().includes(running("Board", "Helper")));
  expect(rows()).toEqual([running("Board", "Helper")]);
  await openMenu(key("board"));
  // Out of sight, the row's menu still holds all of it; the row brings the app back.
  expect(menuLabels()).toEqual(APP_MENU);
});

it("offers the same entries in the row's menu and on a right-click, and closes from its ×", async () => {
  const { router } = await open([workbench("board")]);
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const item = row(key("board"))!.closest("li")!;
  const controls = [...item.querySelectorAll("button")].slice(1);
  // The close button is the row's last control, after the "more" button the hover reveals.
  expect(controls.map((b) => b.getAttribute("aria-label"))).toEqual([
    en.chat.moreActions,
    en.common.close,
  ]);
  // A tab has nothing to minimize: leaving its window for another page keeps the app running.
  await openMenu(key("board"));
  expect(menuLabels()).toEqual(APP_MENU);
  await pressEscape();
  await run(() =>
    row(key("board"))!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    ),
  );
  expect(menuLabels()).toEqual(APP_MENU);
  await pressEscape();

  await click(controls[1]!);
  expect(whereIs(router)).toBe(HERE);
  expect(windowOf("Board")).toBeNull();
  expect(group()).toBeNull();
});

it("reloads the app from its row's menu: the same window loads its page afresh", async () => {
  await open([workbench("board")]);
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;
  const src = frame.getAttribute("src");

  await pageAction("Board", en.sidebarApps.reload);
  await until(() => frameOf("Board") !== null && frameOf("Board") !== frame);
  expect(frame.isConnected).toBe(false);
  expect(frameOf("Board")!.getAttribute("src")).toBe(src);
  expect(reachable(frameOf("Board")!)).toBe(true);
  expect(rows()).toEqual([`${running("Board")} (lit)`]);
});

it("keeps remote and local pages with the same Agent and workbench ID distinct", async () => {
  const { router, server } = await open([workbench("board", { showInSidebar: false })], {
    at: "/chat/on-machine",
    second: [workbench("notes")],
  });
  const remote = "m1:" + key("board");
  expect(group()).toBeNull();
  await launch(remote);
  await until(() => row(remote) !== null && frameOf("Board") !== null);
  expect(whereIs(router)).toBe("/apps?app=" + encodeURIComponent(remote));
  expect(frameOf("Board")!.getAttribute("src")).toContain("/server/m1/");
  expect(row(remote)?.textContent).toContain("Board on box");
  expect(row(remote)?.getAttribute("aria-label")).toContain("Board on box");
  await back(router);
  await launch(key("board"));
  await until(() => row(key("board")) !== null);
  await click(button("Switch"));
  expect(rows()).toHaveLength(2);
  await click(closeOf(remote));
  // A closed row fades out (the Apps group's presence) before it leaves.
  await waitForMotion(() => row(remote) === null);
  expect(row(remote)).toBeNull();
  expect(row(key("board"))).not.toBeNull();
  expect(server.writes().filter((request) => request.path.endsWith("/sidebar"))).toEqual([]);
});

it("keeps an app hidden from the App Center running through a visit there, and ends one whose workbench is removed", async () => {
  const { server, router } = await open([
    workbench("desk", { appCenter: { show: false } }),
    workbench("board"),
  ]);
  expect(group()).toBeNull();
  for (const [id, title] of [
    ["desk", "Desk"],
    ["board", "Board"],
  ] as const) {
    await launch(key(id));
    await until(() => frameOf(title) !== null);
    await back(router);
  }
  const desk = frameOf("Desk")!;

  await run(() => router.navigate("/apps"));
  await until(() => document.querySelector(`li[data-app="${key("board")}"]`) !== null);
  expect(document.querySelector(`li[data-app="${key("desk")}"]`)).toBeNull();
  expect(desk.isConnected).toBe(true);

  await run(() => router.navigate(HERE));
  await run(() => api.removeWorkbench(PROJECT_ID, AGENT_ID, "board", null));
  await news();
  await until(() => frameOf("Board") === null);
  expect(desk.isConnected).toBe(true);
  // The ended app's row fades out (the Apps group's presence) before it leaves.
  await waitForMotion(() => rows().length === 1);
  expect(rows()).toEqual([running("Desk")]);
});

it("switches subpages in a multi-page workbench", async () => {
  await open([
    workbench("board", {
      tabs: [page("board", "clear", "Clear"), page("board", "solid", "Solid")],
    }),
  ]);
  await launch(key("board"));
  await until(() => frameOf("Clear") !== null);
  const bar = windowOf("Clear")!;
  // The pages are the window's tabs.
  const tab = (name: string) =>
    [...bar.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === name)!;
  expect(tab("Clear").getAttribute("aria-selected")).toBe("true");

  await click(tab("Solid"));
  expect(windowOf("Clear")!.querySelector("iframe")!.getAttribute("title")).toBe("Solid");
  expect(tab("Solid").getAttribute("aria-selected")).toBe("true");
});

it("asks before another page of an app ends the one with unsaved edits", async () => {
  await open([
    workbench("board", {
      tabs: [page("board", "clear", "Clear"), page("board", "solid", "Solid")],
    }),
  ]);
  await mount(h(UnsavedPrompt));
  await launch(key("board"));
  await until(() => frameOf("Clear") !== null);
  const bar = windowOf("Clear")!;
  const shown = () => bar.querySelector("iframe")!;
  const toSolid = () =>
    click(
      [...bar.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (t) => t.textContent === "Solid",
      )!,
    );
  await run(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: UNSAVED_MESSAGE, unsaved: true },
        source: shown().contentWindow,
        origin: window.location.origin,
      }),
    ),
  );
  await toSolid();
  await click(button("Keep editing"));
  expect(shown().title).toBe("Clear");
  await toSolid();
  await click(button("Discard changes"));
  await until(() => shown().title === "Solid");
  // The new page holds nothing: the way back asks nothing.
  await click(bar.querySelector<HTMLElement>('[role="tab"]')!);
  await until(() => shown().title === "Clear");
});

it("lists each opened native app once in Apps and restores its last address", async () => {
  const { router } = await open([], { at: "/apps" });
  expect(group()).toBeNull();
  for (const name of ["models", "plugins", "machines", "usage"]) {
    await run(() => router.navigate("/" + name));
    expect(
      group()?.querySelector(`[data-app-row="system_agent/${name}"]`)?.getAttribute("aria-current"),
    ).toBe("page");
  }
  await run(() => router.navigate("/plugins?tab=installed"));
  const app = "system_agent/plugins";
  expect(group()?.querySelectorAll(`[data-app-row="${app}"]`)).toHaveLength(1);
  // Leaving its page for the App Center keeps the app in Apps, no longer the current one.
  await run(() => router.navigate("/apps"));
  expect(whereIs(router)).not.toContain("/plugins");
  expect(row(app)?.getAttribute("aria-current")).toBeNull();
  await click(row(app)!);
  expect(whereIs(router)).toBe("/plugins?tab=installed");
  await click(closeOf(app));
  // A closed row fades out (the Apps group's presence) before it leaves.
  await waitForMotion(() => row(app) === null);
  expect(row(app)).toBeNull();
  await run(() => router.navigate("/apps"));
  expect(document.querySelector(`li[data-app="${app}"]`)).not.toBeNull();
});

it("draws each row's icon as the App Center does: a declared Lucide icon, a native app's drawing", async () => {
  const { router } = await open([
    workbench("board", { lucide: { name: "square-kanban", hue: "amber" } }),
  ]);
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const glyph = (appKey: string) => row(appKey)?.querySelector(".pk-app-icon svg") ?? null;
  await until(() => glyph(key("board")) !== null);
  expect(glyph(key("board"))!.classList.contains("lucide-square-kanban")).toBe(true);
  await run(() => router.navigate("/usage"));
  expect(row("system_agent/usage")!.querySelector(".pk-app-icon img")!.getAttribute("src")).toMatch(
    /\/usage\.svg/,
  );
});

it("limits native Apps rows to the viewer's released pages even on direct navigation", async () => {
  const { router } = await open([], { at: "/machines", admin: false });
  expect(group()).toBeNull();
  await run(() => router.navigate("/models"));
  expect(row("system_agent/models")).not.toBeNull();
  expect(row("system_agent/machines")).toBeNull();
});

it("jumps to the hosting conversation's docked view when clicking a sidebar tab opened beside a session", async () => {
  const { router } = await open([workbench("board"), workbench("notes")]);
  await run(() => router.navigate("/apps?beside=here&fromCatalog=1"));
  await until(() => document.querySelector(`li[data-app="${key("board")}"] > button`) !== null);
  await click(
    document.querySelector<HTMLButtonElement>(`li[data-app="${key("board")}"] > button`)!,
  );
  const dockedBoard = `/apps?app=${encodeURIComponent(key("board"))}&beside=here&fromCatalog=1`;
  await until(() => frameOf("Board") !== null);
  const frame = frameOf("Board")!;

  // Clicking the active sidebar tab while already in the session keeps the docked view.
  await click(row(key("board"))!);
  expect(whereIs(router)).toBe(dockedBoard);
  expect(frameOf("Board")).toBe(frame);

  // Switching to another conversation and clicking the sidebar tab jumps back to the docked session view.
  await run(() => router.navigate("/chat/second"));
  expect(whereIs(router)).toBe("/chat/second");
  await click(row(key("board"))!);
  expect(whereIs(router)).toBe(dockedBoard);
  expect(frameOf("Board")).toBe(frame);
  expect(reachable(frame)).toBe(true);

  // Opening a second app in the same session dock allows switching between both docked apps via sidebar tabs.
  await run(() => router.navigate("/apps?beside=here&fromCatalog=1"));
  await until(() => document.querySelector(`li[data-app="${key("notes")}"] > button`) !== null);
  await click(
    document.querySelector<HTMLButtonElement>(`li[data-app="${key("notes")}"] > button`)!,
  );
  const dockedNotes = `/apps?app=${encodeURIComponent(key("notes"))}&beside=here&fromCatalog=1`;
  await until(() => frameOf("Notes") !== null);
  await run(() => router.navigate("/chat/second"));
  await click(row(key("board"))!);
  expect(whereIs(router)).toBe(dockedBoard);
  await click(row(key("notes"))!);
  expect(whereIs(router)).toBe(dockedNotes);
});

it("puts an app's row in another place by hand, and tells the page area of it on the way", async () => {
  await open([workbench("board"), workbench("notes")]);
  await launch(key("board"));
  await launch(key("notes"));
  await until(() => row(key("notes")) !== null);
  const keys = () =>
    [...group()!.querySelectorAll<HTMLElement>("[data-app-row]")].map((b) => b.dataset.appRow);
  expect(keys()).toEqual([key("board"), key("notes")]);
  const item = (id: string) => row(key(id))!.closest("li")!;
  item("board").getBoundingClientRect = () => new DOMRect(0, 0, 200, 30);
  item("notes").getBoundingClientRect = () => new DOMRect(0, 30, 200, 30);
  item("board").parentElement!.getBoundingClientRect = () => new DOMRect(0, 0, 200, 60);
  const over = vi.spyOn(pageDropArea()!, "over");

  await take(row(key("board"))!, 20, 15);
  await carry(row(key("notes"))!, 20, 50);
  expect(over).toHaveBeenLastCalledWith("app:" + key("board"), 20, 50, row(key("notes")));
  await letGo();
  expect(keys()).toEqual([key("notes"), key("board")]);

  // Let go over a page that is no conversation, it stays where it is.
  await take(row(key("board"))!, 20, 50);
  await carry(document.body, 600, 15);
  await letGo();
  expect(keys()).toEqual([key("notes"), key("board")]);
});

it("ends the drag of a row whose app ends while it is in the hand", async () => {
  await open([workbench("board"), workbench("notes")]);
  await launch(key("board"));
  await launch(key("notes"));
  await until(() => row(key("notes")) !== null);
  const source = row(key("board"))!;
  const [drop, end] = [vi.spyOn(pageDropArea()!, "drop"), vi.spyOn(pageDropArea()!, "end")];
  await take(source, 20, 15);
  await carry(document.body, 600, 15);
  expect(document.querySelector(".pk-drag-picture")).not.toBeNull();

  await pageAction("Board", en.common.close);
  await waitForMotion(() => !source.isConnected);
  await letGo();
  expect(drop).not.toHaveBeenCalled();
  expect(end).toHaveBeenCalledOnce();
  expect(document.querySelector(".pk-drag-picture")).toBeNull();
  expect(row(key("notes"))).not.toBeNull();
});

it("brings the tab forward when an app is dropped on the conversation it is already beside", async () => {
  const { router } = await open([workbench("board")]);
  await run(() => router.navigate("/apps?beside=here&fromCatalog=1"));
  await until(() => document.querySelector(`li[data-app="${key("board")}"] > button`) !== null);
  await click(
    document.querySelector<HTMLButtonElement>(`li[data-app="${key("board")}"] > button`)!,
  );
  await until(() => frameOf("Board") !== null);
  const tab = dockPageKey("app:" + key("board"));
  // Nothing in this harness opens the tab, as when its dock was hidden after the app docked.
  expect(isTabShown(tab)).toBe(false);
  await click(button("Drop on its conversation"));
  expect(isTabShown(tab)).toBe(true);
  detachDockPage(tab);
});

it("wears a speaker on an app's row while its page sounds; a click mutes it, tells the page and keeps it for the account", async () => {
  const { server } = await open([workbench("board")], { prefs: {} });
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  const told = vi.spyOn(frameOf("Board")!.contentWindow!, "postMessage");
  await sounds("Board", false);
  expect(speakerOf(key("board"))).toBeNull();
  expect(told).toHaveBeenLastCalledWith(...muteMessage(false));

  await sounds("Board", true);
  expect(speakerOf(key("board"))!.dataset.audio).toBe("playing");
  expect(speakerOf(key("board"))!.getAttribute("aria-label")).toBe(en.appAudio.mute);
  await click(speakerOf(key("board"))!);
  expect(speakerOf(key("board"))!.dataset.audio).toBe("muted");
  expect(speakerOf(key("board"))!.getAttribute("aria-label")).toBe(en.appAudio.unmute);
  expect(told).toHaveBeenLastCalledWith(...muteMessage(true));
  await until(() => server.writes("/api/me/prefs").length === 1);
  expect(server.writes("/api/me/prefs")[0]!.body).toEqual({
    mutedApps: { [PROJECT_ID]: [key("board")] },
  });

  // Silent, it stays muted, and says so.
  await sounds("Board", false);
  expect(speakerOf(key("board"))!.dataset.audio).toBe("muted");
  await click(speakerOf(key("board"))!);
  expect(speakerOf(key("board"))).toBeNull();
  expect(told).toHaveBeenLastCalledWith(...muteMessage(false));
  await until(() => server.writes("/api/me/prefs").length === 2);
  expect(server.writes("/api/me/prefs")[1]!.body).toEqual({ mutedApps: {} });
});

it("reads a muted app back after a reload: its row shows the crossed speaker and its page is told at once", async () => {
  await open([workbench("board")], {
    prefs: { mutedApps: { [PROJECT_ID]: [key("board")], other: ["helper/notes"] } },
  });
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  await until(() => speakerOf(key("board"))?.dataset.audio === "muted");
  const told = vi.spyOn(frameOf("Board")!.contentWindow!, "postMessage");
  await sounds("Board", false);
  expect(told).toHaveBeenLastCalledWith(...muteMessage(true));
});

it("shows no speaker for a report from anything but the app's own frame, or from another origin", async () => {
  await open([workbench("board")], { prefs: {} });
  await launch(key("board"));
  await until(() => frameOf("Board") !== null);
  await sounds("Board", true, { source: window });
  await sounds("Board", true, { origin: "http://elsewhere.invalid" });
  expect(speakerOf(key("board"))).toBeNull();
  await sounds("Board", true);
  expect(speakerOf(key("board"))!.dataset.audio).toBe("playing");
});
