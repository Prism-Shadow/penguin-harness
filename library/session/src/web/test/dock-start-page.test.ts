// @vitest-environment jsdom
/**
 * The dock's start page (features/dock/dock-panel.tsx over the dock store): what an open dock
 * shows once its last tab is gone.
 *
 * - Given a dock showing one tab, when its × closes that tab, then the dock stays open on its
 *   start page, the start page's tiles are the "+" menu's choices in the menu's order, and the
 *   focus the × had lands on the first tile; the dock's own × then puts the dock away.
 * - Given a dock showing one tab while the person types elsewhere, when that tab is closed by
 *   something other than its ×, then the start page appears and the focus stays where it was.
 * - Given a Session tool among the choices (the terminal), when the start page shows, then its
 *   card wears the tool's full-colour icon by its kind, as the App Center draws it, and so do its
 *   "+" row and its tab; a choice with no drawing of ours wears one glyph, white on one tile, in
 *   all three.
 * - Given a dock at full screen, the keyboard does not go to what it covers; back in its place, it
 *   does again.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, useSyncExternalStore } from "react";
import { SquareIcon, SquareTerminalIcon } from "lucide-react";
import { click, mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";

let dock: typeof import("@prismshadow/penguin-library-session/web/dock/dock-state");
let DockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/dock-panel").DockPanel;
let registerDockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/panel-registry").registerDockPanel;

/** A media query that never matches (jsdom has no `matchMedia`): a wide window, a mouse. */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

beforeAll(async () => {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
  ({ DockPanel } = await import("@prismshadow/penguin-library-session/web/dock/dock-panel"));
  ({ registerDockPanel } =
    await import("@prismshadow/penguin-library-session/web/dock/panel-registry"));
});

const unregister: (() => void)[] = [];
let scope = 0;
beforeEach(() => {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  for (const [id, order] of [
    ["test-notes", 1],
    ["test-board", 2],
    ["test-log", 3],
  ] as const)
    unregister.push(
      registerDockPanel({
        id,
        label: () => `Panel ${id}`,
        icon: SquareIcon,
        order,
        Body: () => h("p", null, id),
      }),
    );
  scope += 1;
  dock.setDockScope(`start-page-${scope}`);
});

afterEach(async () => {
  await unmountAll();
  for (const done of unregister.splice(0)) done();
});

/** The right dock as the chat page renders it: whatever the store shows, nothing when closed. */
function RightDock() {
  useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
  const view = dock.dockViews().find((candidate) => candidate.position === "right");
  return view ? h(DockPanel, { view, animateEntrance: false }) : null;
}

const rightDockOpen = () =>
  document.querySelector('[data-testid="dock"][data-position="right"][data-open="true"]') !== null;
const tileKeys = () =>
  [...document.querySelectorAll<HTMLElement>("[data-launch-key]")].map(
    (tile) => tile.dataset["launchKey"],
  );

it("closing the last tab leaves the dock open on its start page, which the dock's × puts away", async () => {
  dock.openPanel("test-board", "right");
  await mount(h(RightDock));
  expect(rightDockOpen()).toBe(true);

  await click(document.querySelector('[data-slot="dock-tab-close"]')!);
  await waitFor(() => document.querySelector('[data-testid="dock-picker"]') !== null);
  expect(rightDockOpen()).toBe(true);
  expect(document.activeElement).toBe(document.querySelector("[data-launch-key]"));

  await click(document.querySelector('[data-testid="dock-add"]')!);
  const menu = [...document.querySelectorAll<HTMLElement>('[data-testid^="dock-add-"]')].map(
    (row) => row.dataset["testid"]!.slice("dock-add-".length),
  );
  expect(menu).toEqual(["test-notes", "test-board", "test-log"]);
  expect(tileKeys()).toEqual(menu);

  await run(() => dock.toggleDock("right"));
  expect(rightDockOpen()).toBe(false);
  expect(dock.isDockVisible("right")).toBe(false);
});

it('a tool wears one icon on its card, its "+" row and its tab: its drawing, else its glyph on a tile', async () => {
  unregister.push(
    registerDockPanel({
      id: "terminal",
      label: () => "Terminal",
      icon: SquareTerminalIcon,
      order: 0,
      Body: () => h("p", null, "terminal"),
    }),
  );
  dock.openPanel("test-notes", "right");
  await mount(h(RightDock));
  await click(document.querySelector('[data-slot="dock-tab-close"]')!);
  await waitFor(() => document.querySelector('[data-testid="dock-picker"]') !== null);

  const picker = document.querySelector('[data-testid="dock-picker"]')!;
  const icon = (key: string) => picker.querySelector(`[data-launch-key="${key}"] .pk-app-icon`)!;
  expect(tileKeys()).toContain("terminal");
  expect(icon("terminal").querySelector("img")!.getAttribute("src")).toMatch(/\/terminal\.svg/);
  expect(icon("terminal").querySelector("svg")).toBeNull();
  const cards = Object.fromEntries(tileKeys().map((key) => [key!, icon(key!)]));
  await click(document.querySelector('[data-testid="dock-add"]')!);
  const rowIcon = (key: string) =>
    document.querySelector<HTMLElement>(`[data-testid="dock-add-${key}"] .pk-app-icon`)!;
  expect(rowIcon("terminal").querySelector("img")!.getAttribute("src")).toMatch(/\/terminal\.svg/);
  const same = (small: HTMLElement, key: string) => {
    expect(small.style.background).toBe((cards[key] as HTMLElement).style.background);
    expect(small.querySelector("svg")?.innerHTML).toBe(cards[key]!.querySelector("svg")?.innerHTML);
  };
  for (const key of ["test-notes", "test-board", "test-log"]) same(rowIcon(key), key);

  // The tabs of the two: the same drawing, the same glyph on the same tile.
  await run(() => {
    dock.openPanel("terminal", "right");
    dock.openPanel("test-log", "right");
  });
  const tabIcon = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((tab) => tab.textContent?.includes(label))!
      .querySelector<HTMLElement>(".pk-app-icon")!;
  await waitFor(() => document.querySelectorAll('[role="tab"]').length === 2);
  expect(tabIcon("Terminal").querySelector("img")!.getAttribute("src")).toMatch(/\/terminal\.svg/);
  same(tabIcon("test-log"), "test-log");
});

it("a tab closed from elsewhere leaves the focus where the person was typing", async () => {
  dock.openPanel("test-log", "right");
  const composer = document.createElement("textarea");
  document.body.appendChild(composer);
  await mount(h(RightDock));
  composer.focus();

  await run(() => dock.removeTab("test-log"));
  await waitFor(() => document.querySelector('[data-testid="dock-picker"]') !== null);
  expect(rightDockOpen()).toBe(true);
  expect(document.activeElement).toBe(composer);
});

it("a dock at full screen keeps the keyboard out of what it covers", async () => {
  dock.openPanel("test-notes", "right");
  await mount(h("div", { "data-dock-row": "" }, h("main", null, h("button")), h(RightDock)));
  const covered = document.querySelector<HTMLElement>("main")!;
  const press = () => click(document.querySelector('[data-testid="dock-fullscreen"]')!);
  await press();
  await waitFor(() => covered.inert);
  const row = document.querySelector("[data-dock-row]")!;
  expect([...row.children].filter((one) => (one as HTMLElement).inert)).toEqual([covered]);
  await press();
  await waitFor(() => !covered.inert);
});
