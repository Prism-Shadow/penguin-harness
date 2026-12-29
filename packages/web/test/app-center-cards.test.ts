/** @vitest-environment jsdom */
/**
 * Dragging in the App Center (app-center-page.tsx, tile-drag.ts), as far as it holds without a
 * layout: nothing changes under the pointer but the mark and the room the others make, what is let go
 * of lands and is stored there, and an app let go of on its open folder stays in it.
 */
import { createElement as h } from "react";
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
