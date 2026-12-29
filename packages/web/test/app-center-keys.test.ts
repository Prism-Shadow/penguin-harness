/** @vitest-environment jsdom */
/**
 * The App Center from the keyboard, and what takes a change back (app-center-page.tsx,
 * card-focus.ts): hiding, ungrouping and moving each offer an Undo that puts the page back as it was
 * stored, a refused hiding does the same, and a system app can't be hidden.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast, Toaster } from "@prismshadow/penguin-kit";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import {
  button,
  click,
  menuItem,
  settle,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "./helpers/dom";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";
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
const own = (id: string | undefined) => id?.replace(`${AGENT_ID}/`, "");
/** The page of alpha, a group of beta and gamma, and delta. */
const GROUPED: AppCenterLayout = {
  v: 1,
  items: [
    { type: "app", app: key("alpha") },
    { type: "folder", id: "f1", name: "Work", apps: [key("beta"), key("gamma")] },
    { type: "app", app: key("delta") },
  ],
};

let server: ReturnType<typeof agentServer>;
async function open(
  layout: AppCenterLayout | null = null,
  apps = ["alpha", "beta", "gamma", "delta"],
) {
  setActiveStrings(en);
  server = agentServer(undefined, {
    workbenches: apps.map(workbench),
    unavailable: { agents: [], apps: [] },
    ...(layout !== null ? { appCenterLayout: layout } : {}),
  });
  await mountAgentApp(h(ThemeProvider, null, h(AppCenterPage)), {
    route: "/apps",
    at: "/apps",
    pages: SYSTEM_APP_PAGES,
    layers: [h(ThemeProvider, null, h(WorkspaceWindows)), h(Toaster)],
  });
  await waitFor(() => shown().length >= 3);
}

const item = (id: string) => document.querySelector<HTMLLIElement>(`li[data-app="${key(id)}"]`)!;
const card = (id: string) => item(id).querySelector<HTMLElement>("button")!;
const group = (id = "f1") =>
  document.querySelector<HTMLElement>(`li[data-folder="${id}"] > button`)!;
/** The grid's own items, in order: a group as its name. */
const shown = () =>
  [
    ...document.querySelectorAll<HTMLElement>(`ul[aria-label="${en.appCenter.title}"] > li`),
  ].flatMap(({ dataset }) =>
    dataset["folder"] !== undefined
      ? ["Work"]
      : dataset["app"]!.startsWith(AGENT_ID)
        ? [own(dataset["app"])!]
        : [],
  );
/** The card that has the focus: its app, or its group's id. */
const focused = () => {
  const { app, appCopy, folder } = document.activeElement?.closest("li")?.dataset ?? {};
  return own(app) ?? (appCopy && `recent ${own(appCopy)}`) ?? folder ?? null;
};

/** Presses `name` on what has the focus. */
const press = (name: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
const pressOn = async (element: HTMLElement, name: string) => {
  act(() => element.focus());
  await press(name);
  await settle();
};
const openMenu = async (element: HTMLElement) => {
  act(() => element.focus());
  await act(async () => {
    const press = { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 60 };
    element.dispatchEvent(new MouseEvent("contextmenu", press));
  });
  await settle();
};
const fromMenu = async (element: HTMLElement, row: string) => {
  await openMenu(element);
  await click(menuItem(row));
  await waitForMotion(() => document.querySelector('[role="menu"]') === null);
  await settle();
};
/** The Undo of the line; its keys are drawn beside the word. */
const undo = async () => {
  const buttons = [...document.querySelectorAll("button")];
  await click(buttons.find((found) => found.textContent?.startsWith(en.common.undo))!);
  await settle();
};
const says = (line: string) => document.body.textContent?.includes(line) === true;

beforeEach(() => {
  // jsdom loads no picture: here the browser has them all.
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  // What can be undone outlives the page.
  await act(async () => toast.dismiss());
  await unmountAll();
  localStorage.clear();
  setActiveStrings(zh);
});

it("hides the focused app with Backspace, goes on to the next card, and Undo brings it back", async () => {
  await open();
  await pressOn(card("beta"), "Backspace");
  await waitFor(() => shown().length === 3);
  expect(shown()).toEqual(["alpha", "gamma", "delta"]);
  expect(focused()).toBe("gamma");
  expect(says(en.appCenter.done.hidden("beta"))).toBe(true);

  await undo();
  await waitFor(() => shown().length === 4);
  expect(shown()).toEqual(["alpha", "beta", "gamma", "delta"]);
});

it("puts an app hidden out of a group of two back into it", async () => {
  await open(GROUPED);
  await click(group());
  await pressOn(card("beta"), "Delete");
  await waitFor(() => !shown().includes("Work"));
  expect(shown()).toEqual(["alpha", "gamma", "delta"]);
  expect(focused()).toBe("gamma");

  await undo();
  await waitFor(() => shown().includes("Work"));
  expect(shown()).toEqual(["alpha", "Work", "delta"]);
  expect(server.appCenterLayout()).toEqual(GROUPED);
  // The card that had the focus is in the group again.
  expect(focused()).toBe("f1");
});

it("puts an app back into its group of two when the server refuses to hide it", async () => {
  await open(GROUPED);
  await click(group());
  server.refuseNext(500, "internal", "disk full");
  await pressOn(card("beta"), "Delete");
  await waitFor(() => shown().includes("Work"));
  expect(shown()).toEqual(["alpha", "Work", "delta"]);
  expect(says(en.appCenter.done.hidden("beta"))).toBe(false);
  expect(focused()).toBe("f1");

  // What is moved next is stored with the group.
  await fromMenu(card("delta"), en.appCenter.menu.moveForward);
  expect(shown()).toEqual(["alpha", "delta", "Work"]);
  const [alpha, work, delta] = GROUPED.items;
  expect(server.appCenterLayout()?.items.slice(0, 3)).toEqual([alpha, delta, work]);
});

it("leaves a system app where it is", async () => {
  await open();
  const system = document.querySelector<HTMLElement>('li[data-app^="system_agent/"]')!;
  await pressOn(system.querySelector("button")!, "Backspace");
  expect(system.isConnected).toBe(true);
  expect(document.activeElement).toBe(system.querySelector("button"));
});

it("ungroups the focused group with Delete, goes to its first app, and Undo groups them again", async () => {
  await open(GROUPED);
  await pressOn(group(), "Delete");
  expect(shown()).toEqual(["alpha", "beta", "gamma", "delta"]);
  expect(focused()).toBe("beta");
  expect(says(en.appCenter.done.ungrouped("Work"))).toBe(true);

  await undo();
  expect(shown()).toEqual(["alpha", "Work", "delta"]);
  expect(server.appCenterLayout()).toEqual(GROUPED);
  expect(focused()).toBe("f1");
});

it("takes a move back", async () => {
  await open();
  await fromMenu(card("alpha"), en.appCenter.menu.moveBackward);
  expect(shown()).toEqual(["beta", "alpha", "gamma", "delta"]);
  expect(focused()).toBe("alpha");
  expect(says(en.appCenter.done.moved("alpha"))).toBe(true);
  await undo();
  expect(shown()).toEqual(["alpha", "beta", "gamma", "delta"]);
  expect(server.appCenterLayout()).toBeNull();
});

it("walks from the search box to the cards, and on from one section into the next", async () => {
  localStorage.clear();
  await open();
  await click(card("gamma"));
  await click(button(en.appCenter.windowClose));
  await waitFor(() => document.querySelector("li[data-app-copy]") !== null);
  // The card gets the focus back a frame after its window has closed.
  await act(async () => new Promise<void>((frame) => requestAnimationFrame(() => frame())));
  const box = document.querySelector<HTMLElement>(`[aria-label="${en.appCenter.searchLabel}"]`)!;
  await pressOn(box, "ArrowDown");
  expect(focused()).toBe("recent gamma");
  await press("ArrowRight");
  const first = document.querySelector(`ul[aria-label="${en.appCenter.title}"] > li > button`);
  expect(document.activeElement).toBe(first);
});
