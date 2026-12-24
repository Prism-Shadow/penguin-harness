/** @vitest-environment jsdom */
/**
 * What the App Center's cards cost and when they show (app-center-page.tsx, tile-drag.ts,
 * use-arriving.ts): the part that holds without a layout.
 *
 * Given more apps than fit the window,
 * When the page opens,
 * Then the first cards are there at once and the rest join below them, in order.
 *
 * Given a page opened before,
 * When the viewer comes back to it,
 * Then its cards are there at once, before the server has answered again.
 *
 * Given a card being dragged,
 * When the pointer crosses the others and lets go,
 * Then nothing changes in the grid but the mark on the card it would go into and the others making
 *   room; letting go in the room is that landing, and empty space is the end, after the last card.
 *
 * Given a folder open over the grid,
 * When an app of it is let go of on the panel's own title,
 * Then it stays in the folder.
 *
 * Given a page with a folder that is closed,
 * When it opens,
 * Then nothing is measured for the folder's panel until the folder is opened.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { click, run, unmountAll } from "./helpers/dom";
import { carry, layRow, letGo, take } from "./helpers/drag";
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

const marks = () =>
  [...document.querySelectorAll<HTMLElement>("li[data-drop]")].map(
    (li) => `${li.dataset["drop"]} ${li.dataset["app"]?.replace(`${AGENT_ID}/`, "")}`,
  );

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

it("changes only the mark and the places of the cards while one is dragged over the others", async () => {
  await open(["alpha", "beta", "gamma"]);
  layRow(["alpha", "beta", "gamma"].map(item));
  const changed = new Set<string>();
  const watch = new MutationObserver((records) => {
    for (const { type, attributeName, target } of records)
      changed.add(
        `${type} ${attributeName} ${(target as HTMLElement).dataset["app"]?.replace(`${AGENT_ID}/`, "")}`,
      );
  });
  watch.observe(grid()!, { attributes: true, childList: true, subtree: true });
  await take(item("alpha"));
  await carry(item("beta"), 112 + 50);
  expect(item("alpha").dataset["lifted"]).toBe("");
  expect(marks()).toEqual(["into beta"]);
  await carry(item("beta"), 112 + 95);
  expect(marks()).toEqual([]);
  await until(() => item("beta").style.translate !== "");
  watch.disconnect();
  expect(item("beta").style.translate).toBe("-112px 0px");
  expect(item("alpha").style.translate).toBe("112px 0px");
  const others = [...changed].filter((what) => !what.startsWith("attributes style "));
  expect(others.sort()).toEqual(["attributes data-drop beta", "attributes data-lifted alpha"]);
  await run(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })),
  );
  expect(item("alpha").dataset["lifted"]).toBeUndefined();
  expect(shown()).toEqual(["alpha", "beta", "gamma"]);
});

it("lands in the room the others made, and at the end over empty space", async () => {
  const { server } = await open(["alpha", "beta", "gamma"]);
  layRow(["alpha", "beta", "gamma"].map(item));
  const stored = () =>
    (
      server.writes(LAYOUT_PATH).at(-1)?.body as { layout: AppCenterLayout } | undefined
    )?.layout.items
      .flatMap((i) => (i.type === "app" ? [i.app] : []))
      .filter((id) => !id.startsWith("system_agent/"))
      .map((id) => id.replace(`${AGENT_ID}/`, ""));

  // Beta gives way, and the pointer is over the room it made.
  await take(item("alpha"));
  await carry(item("beta"), 112 + 95);
  await until(() => item("beta").style.translate !== "");
  await carry(item("alpha"), 112 + 50);
  await letGo();
  expect(stored()).toEqual(["beta", "alpha", "gamma"]);
  expect(item("beta").style.translate).toBe("");

  // Far from any card, the item goes last.
  layRow(["beta", "alpha", "gamma"].map(item));
  await take(item("beta"));
  await carry(grid()!, 900, 400);
  await letGo();
  expect(stored()).toEqual(["alpha", "gamma", "beta"]);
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
  await take(item("alpha"));
  await carry(title, 60);
  await letGo();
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
