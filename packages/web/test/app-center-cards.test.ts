/** @vitest-environment jsdom */
/**
 * What the App Center's cards cost and when they show (app-center-page.tsx, tile-drag.ts,
 * use-arriving.ts): the part that holds without a layout.
 *
 * Given more apps than fit the window,
 * When the page opens,
 * Then the first cards are there at once and the rest join below them, in order, a few a frame.
 *
 * Given a search with more matches than that,
 * When its first letters are typed,
 * Then the first matches are there at once and the rest a few a frame.
 *
 * Given a page opened before,
 * When the viewer comes back to it,
 * Then its cards are there at once, before the server has answered again.
 *
 * Given a card being dragged,
 * When the pointer crosses the others and lets go,
 * Then nothing changes in the grid but the mark on the card it would land by, the gap beside that
 *   card is still that landing, and empty space marks the end after the last card;
 * and the card let go of is held at rest until the pointer moves.
 *
 * Given a folder open over the grid,
 * When an app of it is let go of on the panel's own title,
 * Then it stays in the folder.
 *
 * Given a page with a folder that is closed,
 * When it opens,
 * Then nothing is measured for the folder's panel until the folder is opened.
 *
 * Given an app that left the list while it was dragged out of its folder, so its drag's end was
 *   never told,
 * When a file is dropped somewhere else on the page,
 * Then the file reaches that place.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { click, run, settle, type, unmountAll } from "./helpers/dom";
import { WorkspaceWindows } from "./helpers/workspace-windows";

const workbench = (id: string): WorkbenchInfo => ({
  id,
  name: id,
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  loadedAt: "2026-11-04T00:00:00Z",
  error: null,
  hints: [],
  tabs: [{ id: `${id}.main`, key: "main", title: id, renderer: { iframe: { src: `/ui/${id}` } } }],
  appCenter: { show: true },
});
const key = (id: string) => `${AGENT_ID}/${id}`;
const LAYOUT_PATH = `/api/projects/${PROJECT_ID}/app-center/layout`;

const grid = () =>
  document.querySelector<HTMLUListElement>(`ul[aria-label="${en.appCenter.title}"]`);
const item = (id: string) => document.querySelector<HTMLLIElement>(`li[data-app="${key(id)}"]`)!;
/** The workbenches of the grid, in order. */
const shown = () =>
  [...(grid()?.querySelectorAll<HTMLElement>(":scope > li") ?? [])]
    .map((li) => li.dataset["app"] ?? `folder:${li.dataset["folder"]}`)
    .filter((id) => !id.startsWith("system_agent/"))
    .map((id) => id.replace(`${AGENT_ID}/`, ""));

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (ready()) return;
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error("the page never reached the awaited state");
}

async function open(ids: string[], layout?: AppCenterLayout) {
  setActiveStrings(en);
  const server = agentServer(undefined, {
    workbenches: ids.map(workbench),
    ...(layout !== undefined ? { appCenterLayout: layout } : {}),
  });
  const router = await mountAgentApp(h(ThemeProvider, null, h(AppCenterPage)), {
    route: "/apps",
    at: "/apps",
    extra: [{ path: "/elsewhere", element: h("p", null, "Elsewhere") }],
    layers: [h(ThemeProvider, null, h(WorkspaceWindows))],
  });
  await until(() => shown().length > 0);
  return { server, router };
}

const TILE = "application/x-penguin-app-center-tile";
/** A drag event at `x`, `y` of a tile, or of what `type` says: jsdom has no DragEvent. */
async function drag(target: Element, kind: string, x = 0, y = 50, type = TILE): Promise<Event> {
  const event = new MouseEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, "dataTransfer", {
    value: { setData() {}, types: [type], effectAllowed: "", dropEffect: "" },
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event;
}
/** Lays the cards named out in one row, 100 px wide each with 12 px between them. */
function layOut(ids: string[]): void {
  document.elementFromPoint = (x, y) =>
    y < 0 || y > 100 || x < 0 || x % 112 > 100 ? grid() : item(ids[Math.floor(x / 112)]!);
  ids.forEach((id, i) => {
    const left = i * 112;
    item(id).getBoundingClientRect = () =>
      ({ left, right: left + 100, width: 100, top: 0, bottom: 100, height: 100 }) as DOMRect;
  });
}
const marks = () =>
  [...document.querySelectorAll<HTMLElement>("li[data-drop]")].map(
    (li) => `${li.dataset["drop"]} ${li.dataset["app"]?.replace(`${AGENT_ID}/`, "")}`,
  );

/** The most cards that came in one frame after the first ones. */
const largestStep = (counts: number[]) =>
  Math.max(...counts.slice(1).map((n, i) => n - counts[i]!));

beforeEach(() => {
  // jsdom loads no picture: here the browser has them all.
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await unmountAll();
  setActiveStrings(zh);
});

it("shows the first cards at once, and the rest join below them in order", async () => {
  const ids = Array.from({ length: 40 }, (_, i) => `app-${String(i).padStart(2, "0")}`);
  const seen: string[][] = [];
  const watch = new MutationObserver(() => seen.push(shown()));
  watch.observe(document.body, { childList: true, subtree: true });
  await open(ids);
  await until(() => shown().length === ids.length);
  watch.disconnect();
  const counts = seen.map((list) => list.length).filter((n) => n > 0);
  expect(counts[0]).toBeGreaterThanOrEqual(8);
  expect(counts[0]).toBeLessThan(ids.length);
  // Only ever added to, and never out of order.
  for (const list of seen) expect(list).toEqual(ids.slice(0, list.length));
  expect(largestStep(counts)).toBeLessThanOrEqual(4);
});

it("shows a search's first matches at once, and the rest a few at a time", async () => {
  const ids = Array.from({ length: 40 }, (_, i) => `app-${String(i).padStart(2, "0")}`);
  await open(ids);
  await until(() => shown().length === ids.length);
  const matches = () =>
    document.querySelectorAll(`ul[aria-label="${en.appCenter.searchResults}"] > li`).length;
  const counts: number[] = [];
  const watch = new MutationObserver(() => counts.push(matches()));
  watch.observe(document.body, { childList: true, subtree: true });
  await type(document.querySelector(`input[aria-label="${en.appCenter.searchLabel}"]`)!, "app-");
  await until(() => matches() === ids.length);
  watch.disconnect();
  const grown = counts.filter((n) => n > 0);
  expect(grown[0]).toBeGreaterThanOrEqual(5);
  expect(grown[0]).toBeLessThanOrEqual(8);
  expect(largestStep(grown)).toBeLessThanOrEqual(4);
});

it("is there at once on the way back, before the server answers", async () => {
  const { router } = await open(["alpha", "beta"]);
  await run(() => router.navigate("/elsewhere"));
  expect(grid()).toBeNull();
  // Nothing but the page change itself: no answer has had time to arrive.
  await act(async () => {
    await router.navigate("/apps");
  });
  expect(shown()).toEqual(["alpha", "beta"]);
  expect(document.querySelector("ul[aria-busy]")).toBeNull();
});

it("changes only the marks on the cards concerned while one is dragged over the others", async () => {
  await open(["alpha", "beta", "gamma"]);
  layOut(["alpha", "beta", "gamma"]);
  const changed = new Set<string>();
  const watch = new MutationObserver((records) => {
    for (const { type, attributeName, target } of records)
      changed.add(
        `${type} ${attributeName} ${(target as HTMLElement).dataset["app"]?.replace(`${AGENT_ID}/`, "")}`,
      );
  });
  // From before the drag: the card's own mark comes with the next frame, whenever that is.
  watch.observe(document.body, { attributes: true, childList: true, subtree: true });
  await drag(item("alpha"), "dragstart");
  await drag(item("beta"), "dragover", 112 + 50);
  expect(marks()).toEqual(["into beta"]);
  await drag(item("beta"), "dragover", 112 + 95);
  expect(marks()).toEqual(["after beta"]);
  await until(() => item("alpha").dataset["lifted"] === "");
  await run(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  watch.disconnect();
  expect([...changed].sort()).toEqual([
    "attributes data-drop beta",
    "attributes data-lifted alpha",
  ]);
  await drag(item("alpha"), "dragend");
  expect(marks()).toEqual([]);
});

it("lands beside the card whose line the pointer is on, and at the end over empty space", async () => {
  const { server } = await open(["alpha", "beta", "gamma"]);
  layOut(["alpha", "beta", "gamma"]);
  const stored = () =>
    (
      server.writes(LAYOUT_PATH).at(-1)?.body as { layout: AppCenterLayout } | undefined
    )?.layout.items
      .flatMap((i) => (i.type === "app" ? [i.app] : []))
      .filter((id) => !id.startsWith("system_agent/"))
      .map((id) => id.replace(`${AGENT_ID}/`, ""));

  // The line between beta and gamma is drawn in the gap: letting go on it is that landing.
  await drag(item("alpha"), "dragstart");
  await drag(item("beta"), "dragover", 112 + 50);
  await drag(grid()!, "dragover", 112 + 106);
  expect(marks()).toEqual(["after beta"]);
  await drag(grid()!, "drop", 112 + 106);
  await settle();
  expect(stored()).toEqual(["beta", "alpha", "gamma"]);

  // Far from any card, the item goes last, and the last card says so.
  await drag(item("beta"), "dragstart");
  await drag(grid()!, "dragover", 900, 400);
  expect(marks()).toEqual(["after gamma"]);
  await drag(grid()!, "drop", 900, 400);
  await settle();
  expect(stored()).toEqual(["alpha", "gamma", "beta"]);
});

it("holds the cards at rest after a drag until the pointer moves", async () => {
  await open(["alpha", "beta"]);
  await drag(item("alpha"), "dragstart");
  await until(() => item("alpha").dataset["lifted"] === "");
  await drag(item("alpha"), "dragend");
  expect(item("alpha").dataset["lifted"]).toBeUndefined();
  expect(grid()!.dataset["lifted"]).toBe("off");
  await run(() => window.dispatchEvent(new Event("pointermove")));
  expect(grid()!.dataset["lifted"]).toBeUndefined();
});

it("leaves an app in its folder when it is let go of on the folder's own panel", async () => {
  const { server } = await open(["alpha", "beta", "gamma"], {
    v: 1,
    items: [
      { type: "folder", id: "f1", name: "Work", apps: [key("alpha"), key("beta")] },
      { type: "app", app: key("gamma") },
    ],
  });
  await click(document.querySelector<HTMLElement>('li[data-folder="f1"] > button')!);
  const title = document.querySelector('#app-center-folder-f1 [data-slot="popover-title"]')!;
  await drag(item("alpha"), "dragstart");
  await drag(title, "dragover");
  await drag(title, "drop");
  await drag(item("alpha"), "dragend");
  await settle();
  expect(server.writes(LAYOUT_PATH)).toHaveLength(0);
});

it("measures the page for a folder's panel only once the folder is opened", async () => {
  const measured = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
  const page = () => document.querySelector("[data-app-center-scroll]");
  await open(["alpha", "beta"], {
    v: 1,
    items: [{ type: "folder", id: "f1", name: "Work", apps: [key("alpha"), key("beta")] }],
  });
  expect(measured.mock.contexts).not.toContain(page());
  await click(document.querySelector<HTMLElement>('li[data-folder="f1"] > button')!);
  expect(measured.mock.contexts).toContain(page());
});

it("leaves a file's drop alone when a drag out of a folder never told its end", async () => {
  const { server } = await open(["alpha", "beta", "gamma"], {
    v: 1,
    items: [
      { type: "folder", id: "f1", name: "Work", apps: [key("alpha"), key("beta")] },
      { type: "app", app: key("gamma") },
    ],
  });
  await click(document.querySelector<HTMLElement>('li[data-folder="f1"] > button')!);
  await drag(item("alpha"), "dragstart");
  const reached: string[] = [];
  const hear = (event: Event) => reached.push(event.type);
  document.body.addEventListener("dragover", hear);
  document.body.addEventListener("drop", hear);
  const over = await drag(document.body, "dragover", 0, 0, "Files");
  await drag(document.body, "drop", 0, 0, "Files");
  document.body.removeEventListener("dragover", hear);
  document.body.removeEventListener("drop", hear);
  expect(reached).toEqual(["dragover", "drop"]);
  expect(over.defaultPrevented).toBe(false);
  await settle();
  expect(server.writes(LAYOUT_PATH)).toHaveLength(0);
});
