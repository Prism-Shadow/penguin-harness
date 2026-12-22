// @vitest-environment jsdom
/**
 * The search palette's panel (components/palette/palette-dialog.tsx), driven by the keys:
 *
 * - it opens on the tab `openPalette` names, the field a combobox over a listbox, with the
 *   highlighted row named by `aria-activedescendant`;
 * - Tab and Shift+Tab walk the filter tabs (the field keeps focus), ← → do in an empty field,
 *   and Backspace in an empty field goes back to All;
 * - `>`, `@` and `#` typed first narrow to Commands, Agents and Conversations;
 * - Enter runs the highlighted row and closes the panel; ⌘Enter runs its second action;
 * - a query nothing matches shows the empty state, and Escape closes the panel;
 * - the panel draws once per keystroke: each source runs once for it;
 * - only a screenful of rows is drawn, and more as the highlight nears the last one drawn,
 *   while the count says how many there are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { mount, pressEscape, settle, type, unmountAll } from "./helpers/dom";
import { PaletteDialog } from "../src/components/palette/palette-dialog";
import {
  closePalette,
  openPalette,
  paletteState,
  togglePalette,
} from "../src/lib/palette/palette-store";
import { onCommand } from "../src/lib/shortcuts/dispatcher";
import { matchItems } from "../src/lib/palette/palette-match";
import type { PaletteItem, PaletteSource } from "../src/lib/palette/palette-types";
import { setPlatformForTests } from "../src/lib/shortcuts/platform";
import { S, setActiveStrings, zh } from "../src/lib/strings";

const ran: string[] = [];
const items = (tab: string, titles: string[], secondary = false): PaletteItem[] =>
  titles.map((title) => ({
    id: `${tab}:${title}`,
    title,
    run: () => void ran.push(`${tab}:${title}`),
    ...(secondary
      ? { secondary: { label: "page", run: () => void ran.push(`page:${title}`) } }
      : {}),
  }));

const runs = new Map<string, number>();
function source(id: PaletteSource["tab"], order: number, list: PaletteItem[]): PaletteSource {
  return {
    id,
    tab: id,
    order,
    heading: () => id,
    use: (q) => {
      runs.set(id, (runs.get(id) ?? 0) + 1);
      return { items: matchItems(list, q.text) };
    },
  };
}

const CONVERSATIONS = items("conversations", ["Redesign the palette", "Fix the dock"]);
const AGENTS = items("agents", ["Code Reviewer", "Researcher"], true);
const COMMANDS = items("commands", [
  "Toggle sidebar",
  "Open settings",
  ...Array.from({ length: 38 }, (_, i) => `Zeta command ${i + 1}`),
]);
const SOURCES = [
  source("conversations", 10, CONVERSATIONS),
  source("agents", 20, AGENTS),
  source("commands", 60, COMMANDS),
];

const field = () => document.querySelector<HTMLInputElement>("[cmdk-input]")!;
const pressedTab = () =>
  [...document.querySelectorAll("[data-palette-tab][aria-pressed=true]")].map((b) => b.textContent);
const highlighted = () =>
  document.querySelector("[cmdk-item][data-selected=true]")?.getAttribute("data-value");

async function key(k: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
  await settle();
}

beforeEach(async () => {
  setActiveStrings(zh);
  setPlatformForTests("mac");
  ran.length = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  await mount(
    createElement(PaletteDialog, {
      sources: SOURCES,
      place: { projectId: null, machine: "all" },
      userId: "u",
    }),
  );
});

afterEach(async () => {
  await act(async () => closePalette());
  await unmountAll();
  setPlatformForTests(null);
  vi.unstubAllGlobals();
});

async function open(options: Parameters<typeof openPalette>[0] = {}) {
  await act(async () => openPalette(options));
  await settle();
}

describe("the palette panel", () => {
  it("is a combobox over a listbox, the highlight named on the field", async () => {
    await open();
    expect(field().getAttribute("role")).toBe("combobox");
    expect(document.querySelector("[cmdk-list]")?.getAttribute("role")).toBe("listbox");
    expect(highlighted()).toBe("conversations:Redesign the palette");
    const row = document.querySelector("[cmdk-item][data-selected=true]")!;
    expect(field().getAttribute("aria-activedescendant")).toBe(row.id);
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
  });

  it("walks the filter tabs with Tab, Shift+Tab and the arrows, and Backspace returns to All", async () => {
    await open();
    await key("Tab");
    expect(pressedTab()).toEqual([S.commandPalette.tabs.conversations]);
    expect(document.activeElement).toBe(field());
    await key("ArrowRight");
    expect(pressedTab()).toEqual([S.commandPalette.tabs.agents]);
    expect(highlighted()).toBe("agents:Code Reviewer");
    await key("Tab", { shiftKey: true });
    expect(pressedTab()).toEqual([S.commandPalette.tabs.conversations]);
    await key("ArrowLeft");
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
    await key("Tab", { shiftKey: true });
    expect(pressedTab()).toEqual([S.commandPalette.tabs.commands]);
    await key("Backspace");
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
  });

  it("narrows with a typed prefix", async () => {
    for (const [prefix, tab, first] of [
      [">", "commands", "commands:Open settings"],
      ["@", "agents", "agents:Researcher"],
      ["#", "conversations", "conversations:Fix the dock"],
    ] as const) {
      await act(async () => closePalette());
      await open();
      await type(field(), prefix);
      expect(pressedTab()).toEqual([S.commandPalette.tabs[tab]]);
      expect(field().value).toBe("");
      await type(field(), first.split(":")[1]!.slice(0, 4));
      await settle();
      expect(highlighted()).toBe(first);
    }
  });

  it("runs the highlighted row on Enter and its second action on ⌘Enter, closing the panel", async () => {
    await open({ scope: "agents" });
    await key("Enter");
    expect(ran).toEqual(["agents:Code Reviewer"]);
    expect(paletteState().open).toBe(false);
    await open({ scope: "agents", query: "resea" });
    await key("Enter", { metaKey: true });
    expect(ran).toEqual(["agents:Code Reviewer", "page:Researcher"]);
    expect(paletteState().open).toBe(false);
  });

  it("shows the empty state for a query nothing matches, and closes on Escape", async () => {
    await open();
    await type(field(), "zzqxv");
    await settle();
    expect(document.body.textContent).toContain(S.commandPalette.noResults);
    expect(document.querySelector("[cmdk-item]")).toBeNull();
    await pressEscape();
    expect(paletteState().open).toBe(false);
  });

  it("draws a screenful of rows, and more as the highlight nears the end", async () => {
    await open({ scope: "commands" });
    const drawn = () => document.querySelectorAll("[cmdk-item]").length;
    const first = drawn();
    expect(first).toBeLessThan(COMMANDS.length);
    expect(document.body.textContent).toContain(S.commandPalette.count(COMMANDS.length));
    for (let i = 0; i < first; i++) await key("ArrowDown");
    expect(drawn()).toBeGreaterThan(first);
  });

  it("runs each source once per keystroke, so a keystroke draws the panel once", async () => {
    await open();
    runs.clear();
    await type(field(), "r");
    expect(Object.fromEntries(runs)).toEqual({ conversations: 1, agents: 1, commands: 1 });
  });

  it("commits the results once per keystroke: the sources answer inside the one render", async () => {
    await unmountAll();
    let commits = 0;
    await mount(
      createElement(PaletteDialog, {
        sources: SOURCES,
        place: { projectId: null, machine: "all" },
        userId: "u",
        onResultsCommit: () => void commits++,
      }),
    );
    await open({ scope: "commands" });
    commits = 0;
    await type(field(), "o");
    await settle();
    expect(commits).toBe(1);
  });

  it("names the tab and its count in one live region that outlives a tab switch", async () => {
    await open();
    const region = document.querySelector("[role=dialog] [role=status][aria-live=polite]")!;
    expect(region.textContent).toBe(
      // All shows a few of each source while the field is empty: 2 + 2 + 3.
      `${S.commandPalette.tabs.all}, ${S.commandPalette.count(7)}`,
    );
    await key("Tab");
    expect(document.querySelector("[role=dialog] [role=status][aria-live=polite]")).toBe(region);
    expect(region.textContent).toBe(
      `${S.commandPalette.tabs.conversations}, ${S.commandPalette.count(CONVERSATIONS.length)}`,
    );
    await type(field(), "dock");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(region.textContent).toBe(S.commandPalette.count(1));
  });

  it("remembers a search a row was opened from, offers it again, and forgets it on Clear", async () => {
    await open();
    await type(field(), "dock");
    await settle();
    await key("Enter");
    expect(ran).toEqual(["conversations:Fix the dock"]);
    await open();
    const recentRow = () => document.querySelector('[cmdk-item][data-value="recent-query:dock"]');
    expect(recentRow()).not.toBeNull();
    await act(async () => (recentRow() as HTMLElement).click());
    await settle();
    expect(field().value).toBe("dock");
    await act(async () => closePalette());
    await open();
    await act(async () =>
      (
        document.querySelector('[cmdk-item][data-value="recent-query:clear"]') as HTMLElement
      ).click(),
    );
    await settle();
    expect(recentRow()).toBeNull();
  });

  it("asked to open while open, keeps its tab and text and takes the caret back", async () => {
    await open({ scope: "agents" });
    await type(field(), "co");
    field().blur();
    await act(async () => openPalette());
    await settle();
    expect(paletteState().open).toBe(true);
    expect(pressedTab()).toEqual([S.commandPalette.tabs.agents]);
    expect(field().value).toBe("co");
    expect(document.activeElement).toBe(field());
  });

  it("keeps the caret in the field wherever the panel is pressed", async () => {
    await open();
    /** What a browser does with a press nothing refused: the focus leaves the field. */
    const press = (el: Element) => {
      const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const dialog = document.querySelector("[role=dialog]")!;
    const parts = [
      ...document.querySelectorAll("[data-palette-tab]"),
      dialog.querySelector("[data-palette-meta]")!,
      dialog.querySelector("[role=listbox]")!,
      dialog.querySelector("[role=option]")!,
      dialog.querySelector("[data-palette-foot]")!,
    ];
    for (const part of parts) expect(press(part), part.outerHTML.slice(0, 80)).toBe(true);
    // The field itself keeps its own press: that is how the caret moves inside it.
    expect(press(field())).toBe(false);
  });

  it("closes on Ctrl+K off macOS: cmdk's Ctrl+K/J/N/P keys are off", async () => {
    setPlatformForTests("windows");
    const off = onCommand("search.open", () => togglePalette());
    try {
      await open();
      await key("k", { code: "KeyK", ctrlKey: true });
      expect(paletteState().open).toBe(false);
    } finally {
      off();
    }
  });
});
