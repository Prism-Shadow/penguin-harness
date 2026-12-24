/** @vitest-environment jsdom */
/**
 * The App Center from the keyboard, and what takes a change back (app-center-page.tsx,
 * card-focus.ts).
 *
 * Given the page with its recent row, its grid and a group,
 * When the person presses an arrow at the end of a section,
 * Then the focus goes on into the next one; and the down arrow in the search box goes to the cards.
 *
 * Given a focused app,
 * When the person presses Backspace or hides it from its menu,
 * Then the app is hidden, the card beside it has the focus, and a line offers to undo it, which
 *   puts the app back where it was, in its group too; a system app stays.
 *
 * Given a focused group,
 * When the person presses F2 or Delete,
 * Then it is renamed, or ungrouped with the focus on its first app; Undo groups them again.
 *
 * Given an app dropped beside another,
 * When the person takes the move back,
 * Then the order is the one before.
 *
 * Given two apps hidden in a row,
 * When the person undoes twice,
 * Then both are back, the last one first.
 *
 * Given a card that an Undo takes away while it has the focus,
 * Then the focus goes to what came back; and with no card left to go to, to the search box.
 *
 * Given an open menu,
 * Then every entry shows a key, but the submenu, and the key runs it.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { toast, Toaster } from "@prismshadow/penguin-kit";
import type { AppCenterLayout, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, agentServer, mountAgentApp, topDialog } from "./helpers/agent-app";
import {
  button,
  click,
  entryWords,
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
/** Each entry of the open menu with the key it shows and answers to. */
const keysShown = () =>
  Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].map((row) => [
      entryWords(row),
      row.dataset["hotkey"],
    ]),
  );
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

it("keeps the focus by the card hidden from its menu, the last one's before it", async () => {
  await open();
  await fromMenu(card("delta"), en.appCenter.menu.removeFromAppCenter);
  await waitFor(() => shown().length === 3);
  expect(focused()).toBe("gamma");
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

it("keeps the group when a card is moved before the server refuses the hiding", async () => {
  await open(GROUPED);
  await click(group());
  const slow = server.holdNext(null, /\/beta\/app-center$/);
  await pressOn(card("beta"), "Delete");
  await waitFor(() => !shown().includes("Work"));
  await fromMenu(card("delta"), en.appCenter.menu.moveForward);
  server.refuseNext(500, "internal", "disk full");
  slow.release();
  await waitFor(() => shown().includes("Work"));
  expect(server.appCenterLayout()).toEqual(GROUPED);
  // The move went with it, and so did its Undo, which would store the page without the group.
  await waitForMotion(() => !says(en.appCenter.done.moved("delta")));
});

it("keeps the group when the server refuses to hide either of its two apps", async () => {
  await open(GROUPED);
  await click(group());
  const slow = ["beta", "gamma"].map((id) =>
    server.holdNext(null, new RegExp(`/${id}/app-center$`)),
  );
  await pressOn(card("beta"), "Delete");
  await waitFor(() => !shown().includes("Work"));
  await pressOn(card("gamma"), "Delete");
  expect(shown()).toEqual(["alpha", "delta"]);
  for (const answer of slow) {
    server.refuseNext(500, "internal", "disk full");
    answer.release();
    await settle();
  }
  await waitFor(() => shown().includes("Work"));
  expect(shown()).toEqual(["alpha", "Work", "delta"]);
  expect(server.appCenterLayout()).toEqual(GROUPED);
});

it("keeps the group when the default order is restored before the server refuses the hiding", async () => {
  await open(GROUPED);
  await click(group());
  const slow = server.holdNext(null, /\/beta\/app-center$/);
  await pressOn(card("beta"), "Delete");
  await waitFor(() => !shown().includes("Work"));
  // The empty space of the grid has a menu of its own.
  await fromMenu(item("delta").closest("ul")!.parentElement!, en.appCenter.menu.restoreDefault);
  await click(button(en.appCenter.restoreConfirm));
  await settle();
  server.refuseNext(500, "internal", "disk full");
  slow.release();
  await waitFor(() => shown().includes("Work"));
  expect(server.appCenterLayout()).toEqual(GROUPED);
  // Its Undo went too: it would store the page without the group.
  await waitForMotion(() => !says(en.appCenter.done.restored));
});

it("keeps a refused hiding's group when a later hiding is undone", async () => {
  const [alpha, work, delta] = GROUPED.items;
  const both: AppCenterLayout = {
    v: 1,
    items: [
      alpha!,
      work!,
      delta!,
      { type: "folder", id: "f2", name: "Play", apps: [key("eps"), key("zeta")] },
    ],
  };
  await open(both, ["alpha", "beta", "gamma", "delta", "eps", "zeta"]);
  await click(group());
  const slow = server.holdNext(null, /\/beta\/app-center$/);
  await pressOn(card("beta"), "Delete");
  await waitFor(() => group() === null);
  await fromMenu(card("delta"), en.appCenter.menu.moveForward);
  await click(group("f2"));
  await pressOn(card("eps"), "Delete");
  server.refuseNext(500, "internal", "disk full");
  slow.release();
  await settle();
  await undo();
  await waitFor(() => group("f2") !== null);
  expect(server.appCenterLayout()).toEqual(both);
});

it("keeps a move made after a hiding was undone, when that hiding is refused in the end", async () => {
  await open(GROUPED);
  await click(group());
  const slow = server.holdNext(null, /\/beta\/app-center$/);
  await pressOn(card("beta"), "Delete");
  await undo();
  await fromMenu(card("delta"), en.appCenter.menu.moveForward);
  server.refuseNext(500, "internal", "disk full");
  slow.release();
  await settle();
  expect(shown()).toEqual(["alpha", "delta", "Work"]);
  expect(says(en.appCenter.done.moved("delta"))).toBe(true);
  const [alpha, work, delta] = GROUPED.items;
  expect(server.appCenterLayout()?.items.slice(0, 3)).toEqual([alpha, delta, work]);
});

it("brings back two apps hidden in a row, the last one first", async () => {
  await open();
  await pressOn(card("beta"), "Delete");
  await pressOn(card("gamma"), "Delete");
  expect(shown()).toEqual(["alpha", "delta"]);
  await undo();
  await waitFor(() => shown().length === 3);
  expect(shown()).toEqual(["alpha", "gamma", "delta"]);
  await undo();
  await waitFor(() => shown().length === 4);
  expect(shown()).toEqual(["alpha", "beta", "gamma", "delta"]);
  expect(focused()).toBe("delta");
});

it("goes to the search box when the only match is hidden", async () => {
  await open();
  const box = document.querySelector<HTMLInputElement>(
    `[aria-label="${en.appCenter.searchLabel}"]`,
  )!;
  await type(box, "beta");
  const match = () =>
    document.querySelector<HTMLElement>(`[data-search-results] [data-app-copy="${key("beta")}"]`);
  await waitFor(() => match() !== null);
  await pressOn(match()!.querySelector("button")!, "Delete");
  await waitFor(() => match() === null);
  expect(document.activeElement).toBe(box);
});

it("has sent an Undo whole before the server answers the hiding", async () => {
  await open(GROUPED);
  const writes = () => server.requests().filter(({ method }) => method !== "GET").length;
  const slow = server.holdNext(null, /\/beta\/app-center$/);
  const before = writes();
  await click(group());
  await pressOn(card("beta"), "Delete");
  await undo();
  // The group let go and taken back, and the app shown again.
  expect(writes() - before).toBe(3);
  expect(server.appCenterLayout()).toEqual(GROUPED);
  slow.release();
  await settle();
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

it("goes back to the group when an app taken out of it returns", async () => {
  await open(GROUPED);
  await click(group());
  await fromMenu(card("beta"), en.appCenter.menu.removeFromFolder);
  await waitFor(() => shown().includes("beta"));
  act(() => card("beta").focus());
  await undo();
  await waitFor(() => !shown().includes("beta"));
  expect(["beta", "f1"]).toContain(focused());
});

it("goes to the group's first app when it is ungrouped from its menu", async () => {
  await open(GROUPED);
  await fromMenu(group(), en.appCenter.menu.dissolve);
  expect(shown()).toEqual(["alpha", "beta", "gamma", "delta"]);
  expect(focused()).toBe("beta");
});

it("types the new name into the dialog that the group's menu opened, not into the page", async () => {
  await open(GROUPED);
  // jsdom moves nothing: here the menu fades out, and the dialog is there before it has.
  let faded = () => {};
  const fade = { finished: new Promise<void>((resolve) => (faded = resolve)) };
  Element.prototype.getAnimations = function () {
    return this.matches('[role="menu"][data-closed]') ? [fade as unknown as Animation] : [];
  };
  onTestFinished(() => void Reflect.deleteProperty(Element.prototype, "getAnimations"));
  await openMenu(group());
  await press("r");
  const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  await waitForMotion(() => document.activeElement === field());
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  faded();
  await waitForMotion(() => document.querySelector('[role="menu"]') === null);
  await settle();
  expect(document.activeElement).toBe(field());

  await type(field(), "Desk");
  await click(button(en.common.save));
  expect(server.appCenterLayout()?.items[1]).toMatchObject({ name: "Desk" });
});

it("asks for the focused group's new name on F2", async () => {
  await open(GROUPED);
  await pressOn(group(), "F2");
  expect(topDialog().textContent).toContain(en.appCenter.renameTitle);
  // The dialog gives its field the focus a frame after it opens.
  await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
  // The old name is chosen, so typing replaces it.
  const field = document.activeElement as HTMLInputElement;
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Work", 0, 4]);
});

it("shows a key at every entry of an app's, a group's and the page's menu, and answers to it", async () => {
  await open(GROUPED);
  const { menu } = en.appCenter;
  await openMenu(card("delta"));
  expect(keysShown()).toEqual({
    [menu.open]: "o",
    [menu.openFullScreen]: "f",
    [menu.viewInSettings]: "s",
    [menu.moveTo]: undefined,
    [menu.moveForward]: "k",
    [menu.moveBackward]: "j",
    [menu.removeFromAppCenter]: "backspace",
  });
  expect(document.querySelector('[role="menuitem"]:not([aria-haspopup]) svg')).toBeNull();
  await press("k");
  await waitForMotion(() => document.querySelector('[role="menu"]') === null);
  expect(shown()).toEqual(["alpha", "delta", "Work"]);

  // One that can't be used now says why in the key's place.
  await openMenu(card("alpha"));
  expect(keysShown()).toMatchObject({ [`${menu.moveForward}${menu.isFirst}`]: undefined });
  await press("Escape");
  await waitForMotion(() => document.querySelector('[role="menu"]') === null);

  await openMenu(group());
  expect(keysShown()).toEqual({
    [menu.open]: "o",
    [menu.rename]: "r",
    [menu.moveForward]: "k",
    [menu.moveBackward]: "j",
    [menu.dissolve]: "backspace",
  });
  await press("r");
  await settle();
  expect(topDialog().textContent).toContain(en.appCenter.renameTitle);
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
  const box = document.querySelector<HTMLElement>(`[aria-label="${en.appCenter.searchLabel}"]`)!;
  await pressOn(box, "ArrowDown");
  expect(focused()).toBe("recent gamma");
  await press("ArrowRight");
  const first = document.querySelector(`ul[aria-label="${en.appCenter.title}"] > li > button`);
  expect(document.activeElement).toBe(first);
});
