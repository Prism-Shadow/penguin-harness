/** @vitest-environment jsdom */
/**
 * The App Center shows this server's apps; other machines' apps wait in the "Remote machine apps"
 * folder, which asks the machines only once it is opened. Over the grid, a search box filters the
 * apps by name and a "Recently used" row holds the apps opened last.
 *
 * Given a Project with a machine "Office" (an administrator's view):
 * - the grid is this server's apps, then the folder; nothing is asked of the machine;
 * - opening the folder asks it once, and its apps show under its alias; closing and reopening
 *   the folder asks nothing more in the visit;
 * - a machine out of reach shows one quiet line in its section;
 * - without machines, there is no folder;
 * - its panel goes as the page is left and the address stays as it is: it is open again on the
 *   return while the address names the folder, with the focus on the card it was on, and a press on
 *   the folder takes it out of there.
 * Searching filters across folders, never asks a machine, and Enter opens the first match; the
 * page opens with the box unfocused, and a key typed on the grid starts the search. The
 * recent row lists the apps opened, newest first, each once, follows on the return to the page
 * rather than under the app that opens, and is absent while nothing was
 * opened or a search is under way.
 */
import { createElement as h, useState } from "react";
import { afterEach, expect, it } from "vitest";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { PageOverlays, PageOverlaysProvider } from "@prismshadow/penguin-kit";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { goAhead } from "../src/lib/page-asked";
import { PageArrival } from "../src/lib/page-focus";
import { WorkspaceWindows } from "./helpers/workspace-windows";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import {
  AGENT_ID,
  agentServer,
  mountAgentApp,
  whereIs,
  type FakeMachine,
} from "./helpers/agent-app";
import { click, run, type, unmountAll } from "./helpers/dom";

const workbench = (id: string, title: string): WorkbenchInfo => ({
  id,
  name: id,
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  loadedAt: "2026-11-04T00:00:00Z",
  error: null,
  hints: [],
  tabs: [{ id: `${id}.main`, key: "main", title, renderer: { iframe: { src: `/ui/${id}` } } }],
  appCenter: { show: true },
});

const APPS = [workbench("board", "Board"), workbench("notes", "Notes"), workbench("todo", "Todo")];
const key = (id: string) => `${AGENT_ID}/${id}`;
const OFFICE = "office";

async function open(
  options: { machines?: FakeMachine[]; layout?: AppCenterLayout; at?: string } = {},
) {
  setActiveStrings(en);
  const server = agentServer(undefined, {
    workbenches: APPS,
    ...(options.machines ? { machines: options.machines } : {}),
    ...(options.layout ? { appCenterLayout: options.layout } : {}),
  });
  const router = await mountAgentApp(h(ThemeProvider, null, h(AppCenterPage)), {
    route: "/apps",
    at: options.at ?? "/apps",
    layers: [h(ThemeProvider, null, h(WorkspaceWindows))],
  });
  await until(() => grid() !== null);
  return { server, router };
}

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (ready()) return;
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error("the page never reached the awaited state");
}

const grid = () =>
  document.querySelector<HTMLUListElement>(`ul[aria-label="${en.appCenter.title}"]`);
/** Out of sight, of reach and of a screen reader: what steps aside for the search's matches. */
const aside = (el: Element | null) => el === null || el.closest("[inert]") !== null;
/** The grid's own app tiles, by key (system apps left out). */
const gridApps = () =>
  [...(grid()?.querySelectorAll<HTMLElement>(":scope > li[data-app]") ?? [])]
    .map((li) => li.dataset["app"]!)
    .filter((id) => !id.startsWith("system_agent/"));
const remoteFolder = () =>
  document.querySelector<HTMLButtonElement>('li[data-folder="~remote"] > button');
const section = (label: string) =>
  document.querySelector<HTMLElement>(`section[data-machine][aria-label="${label}"]`);
const appCenterReads = (server: ReturnType<typeof agentServer>) =>
  server
    .requests()
    .filter((r) => r.machine === OFFICE && r.path.endsWith("/app-center") && r.method === "GET");
const searchBox = () =>
  document.querySelector<HTMLInputElement>(`input[aria-label="${en.appCenter.searchLabel}"]`)!;
const results = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `ul[aria-label="${en.appCenter.searchResults}"] > li[data-app-copy]`,
    ),
  ]
    .map((li) => li.dataset["appCopy"]!)
    .filter((id) => !id.startsWith("system_agent/"));
const recentRow = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `ul[aria-label="${en.appCenter.recent}"] li[data-app-copy]`,
    ),
  ].map((li) => li.dataset["appCopy"]);
const tile = (id: string) =>
  document.querySelector<HTMLButtonElement>(
    `ul[aria-label="${en.appCenter.title}"] li[data-app="${id}"] > button`,
  )!;

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
  setActiveStrings(zh);
});

const office: FakeMachine = { machineId: OFFICE, alias: "Office", agents: [AGENT_ID] };

it("shows this server's apps and asks no machine until the remote folder opens, then asks once", async () => {
  const { server } = await open({ machines: [office] });
  expect(gridApps()).toEqual([key("board"), key("notes"), key("todo")]);
  expect(remoteFolder()).not.toBeNull();
  expect(grid()!.lastElementChild?.getAttribute("data-folder")).toBe("~remote");
  expect(appCenterReads(server)).toHaveLength(0);

  await click(remoteFolder()!);
  await until(() => section("Office")?.dataset["state"] === "ready");
  expect(appCenterReads(server)).toHaveLength(1);
  // The machine's apps sit under its alias, keyed with the machine; the grid gains none.
  const listed = [...section("Office")!.querySelectorAll<HTMLElement>("li[data-app]")].map(
    (li) => li.dataset["app"],
  );
  expect(listed).toEqual([
    `${OFFICE}:${key("board")}`,
    `${OFFICE}:${key("notes")}`,
    `${OFFICE}:${key("todo")}`,
  ]);
  expect(gridApps()).toEqual([key("board"), key("notes"), key("todo")]);

  // Closed and opened again in the same visit: nothing more is asked.
  await click(remoteFolder()!);
  await until(() => section("Office") === null);
  await click(remoteFolder()!);
  await until(() => section("Office")?.dataset["state"] === "ready");
  expect(appCenterReads(server)).toHaveLength(1);
});

it("has no remote folder without other machines", async () => {
  await open();
  expect(gridApps()).toEqual([key("board"), key("notes"), key("todo")]);
  expect(remoteFolder()).toBeNull();
});

it("says in one line that a machine out of reach is not connected", async () => {
  const { server } = await open({ machines: [{ ...office, reconnecting: true }] });
  await click(remoteFolder()!);
  await until(() => section("Office") !== null);
  expect(section("Office")!.dataset["state"]).toBe("offline");
  expect(section("Office")!.textContent).toContain(en.appCenter.remoteOffline);
  expect(appCenterReads(server)).toHaveLength(0);
});

it("keeps a machine's app the arrangement placed on the grid in storage, and shows it only in the folder", async () => {
  const placed = `${OFFICE}:${key("notes")}`;
  const { server } = await open({
    machines: [office],
    layout: {
      v: 1,
      items: [
        { type: "app", app: placed },
        { type: "app", app: key("todo") },
      ],
    },
  });
  expect(gridApps()).toEqual([key("todo"), key("board"), key("notes")]);
  expect(appCenterReads(server)).toHaveLength(0);
  expect(server.writes("/api/projects/default_project/app-center/layout")).toHaveLength(0);
});

it("closes the folder's panel as its page is left, and leaves the address alone", async () => {
  setActiveStrings(en);
  agentServer(undefined, { workbenches: APPS, machines: [office] });
  const overlays = new PageOverlays();
  let arrive = () => {};
  const Slot = () => {
    const [arrival, setArrival] = useState(0);
    arrive = () => setArrival((n) => n + 1);
    return h(
      PageArrival.Provider,
      { value: arrival },
      h(PageOverlaysProvider, { value: overlays }, h(AppCenterPage)),
    );
  };
  const router = await mountAgentApp(h(ThemeProvider, null, h(Slot)), {
    route: "/apps",
    at: "/apps",
    layers: [h(ThemeProvider, null, h(WorkspaceWindows))],
  });
  await until(() => remoteFolder() !== null);
  await click(remoteFolder()!);
  await until(() => section("Office") !== null);
  const open = whereIs(router);
  expect(open).toBe("/apps?folder=%7Eremote");
  const cards = () => [...section("Office")!.querySelectorAll<HTMLElement>("li > button")];
  expect(cards().length).toBeGreaterThan(1);
  await run(() => cards()[1]!.focus());

  await run(() => overlays.move("away"));
  await until(() => remoteFolder()!.getAttribute("aria-expanded") === "false");
  expect(whereIs(router)).toBe(open);

  await run(() => {
    overlays.move("here");
    arrive();
  });
  await until(() => remoteFolder()!.getAttribute("aria-expanded") === "true");
  expect(section("Office")).not.toBeNull();
  // On the card that was used, which an app of its own page was opened with, not on the first.
  await until(() => document.activeElement === cards()[1]);
  await click(remoteFolder()!);
  expect(whereIs(router)).toBe("/apps");
  // Opened anew it has forgotten that card.
  await until(() => section("Office") === null);
  await click(remoteFolder()!);
  await until(() => section("Office") !== null);
  await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(document.activeElement).not.toBe(cards()[1]);
});

it("closes no folder, and changes no address, while another page is on its way", async () => {
  const { router } = await open({ machines: [office], at: "/apps?folder=~remote" });
  await until(() => section("Office")?.querySelector("li > button") != null);
  const card = section("Office")!.querySelector<HTMLElement>("li > button")!;
  const at = whereIs(router);
  const escape = () =>
    run(() => {
      card.focus();
      card.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  await run(() => goAhead({ session: null }));
  await escape();
  expect(whereIs(router)).toBe(at);
  await run(() => goAhead(null));
  await escape();
  expect(whereIs(router)).toBe("/apps");
});

it("filters by name across folders, never asks a machine, and opens the first match on Enter", async () => {
  const { server, router } = await open({
    machines: [office],
    layout: {
      v: 1,
      items: [{ type: "folder", id: "f1", name: "Work", apps: [key("notes"), key("todo")] }],
    },
  });
  await type(searchBox(), "o");
  // "Board", "Notes" and "Todo" all hold an "o"; the folder's apps match in place.
  expect(results()).toEqual([key("notes"), key("todo"), key("board")]);
  await type(searchBox(), "not");
  expect(results()).toEqual([key("notes")]);
  expect(appCenterReads(server)).toHaveLength(0);
  // While searching the grid and the recent row step aside.
  expect(aside(grid())).toBe(true);

  await run(() =>
    searchBox().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  expect(whereIs(router)).toBe(`/apps?app=${encodeURIComponent(key("notes"))}`);
});

it("matches a machine's apps once the remote folder has read them", async () => {
  await open({ machines: [office] });
  await type(searchBox(), "board");
  expect(results()).toEqual([key("board")]);
  await type(searchBox(), "");
  await click(remoteFolder()!);
  await until(() => section("Office")?.dataset["state"] === "ready");
  await click(remoteFolder()!);
  await type(searchBox(), "board");
  expect(results()).toEqual([key("board"), `${OFFICE}:${key("board")}`]);
});

it("lists the apps opened last in the recent row, newest first and each once, and hides it while empty", async () => {
  const { router } = await open();
  expect(document.querySelector(`ul[aria-label="${en.appCenter.recent}"]`)).toBeNull();
  const openAndBack = async (id: string) => {
    const before = recentRow();
    await click(tile(key(id)));
    // Nothing moves on the page under the app that opens: the row follows on the return.
    expect(recentRow()).toEqual(before);
    await run(() => router.navigate("/apps"));
    await until(() => grid() !== null);
  };
  await openAndBack("board");
  await openAndBack("notes");
  await openAndBack("board");
  expect(recentRow()).toEqual([key("board"), key("notes")]);

  // A search hides the row.
  await type(searchBox(), "todo");
  expect(aside(document.querySelector(`ul[aria-label="${en.appCenter.recent}"]`))).toBe(true);
});

it("opens with the search box unfocused and starts a search when a key is typed on the grid", async () => {
  await open();
  expect(document.activeElement).not.toBe(searchBox());
  const press = (target: EventTarget, init: KeyboardEventInit) =>
    run(() => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

  // A shortcut and Space stay where they are.
  await press(document.body, { key: "k", ctrlKey: true });
  await press(document.body, { key: " " });
  expect(searchBox().value).toBe("");

  // Typed on the page, the character starts the search and the caret moves into the box.
  await press(document.body, { key: "n" });
  expect(searchBox().value).toBe("n");
  expect(document.activeElement).toBe(searchBox());
  expect(results()).toEqual([key("notes")]);

  // Esc clears it; the grid is back.
  await press(searchBox(), { key: "Escape" });
  expect(searchBox().value).toBe("");
  expect(aside(grid())).toBe(false);

  // With a tile focused, typing searches too.
  tile(key("board"))!.focus();
  await press(document.activeElement!, { key: "b" });
  expect(searchBox().value).toBe("b");
  expect(results()).toEqual([key("board")]);
});
