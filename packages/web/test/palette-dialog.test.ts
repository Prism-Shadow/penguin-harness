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
 * - only the rows on screen are drawn, whatever the count, and End goes to the last of them all;
 * - a tab switch and a keystroke write into the rows that stand there: nothing is mounted again;
 * - the count is what there is; a group with more leads to its tab, a tab with none to All;
 * - recent searches stand under the first group, two of them, forgotten one by one or at once;
 * - a key that acts on the list acts on the list of what is typed, however fast it follows;
 * - an input method's word is searched once it is confirmed; until then the list stands as it was;
 * - Enter opens the row that is lit on the page;
 * - what is on the page stays where it is, and lit, whatever is found later: that joins below all
 *   of it. With nothing typed no row is there before the group that leads;
 * - a place two groups found is offered once, by the group that comes first, and on the other's own tab
 *   by that one; the row that is on the page already keeps it;
 * - an Enter ahead of the finds opens the first row as soon as it is lit on the page, and typing on, a
 *   key that moves the highlight, another tab and closing call it off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import { mount, pressEscape, settle as settleOnce, type, unmountAll } from "./helpers/dom";
import { PaletteDialog } from "../src/components/palette/palette-dialog";
import {
  closePalette,
  openPalette,
  paletteState,
  togglePalette,
} from "../src/lib/palette/palette-store";
import { readRecentQueries, rememberQuery } from "../src/lib/palette/recent-queries";
import { onCommand } from "../src/lib/shortcuts/dispatcher";
import { matchItems } from "../src/lib/palette/palette-match";
import type {
  PaletteItem,
  PalettePlace,
  PaletteSource,
  PaletteSourceResult,
} from "../src/lib/palette/palette-types";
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
/** What a source says about its finds beyond the items: a total, or that there are more. */
const told = new Map<string, Partial<PaletteSourceResult>>();
/** Draws the results again, as an answer that lands does. */
const redraws = new Map<string, () => void>();
function source(
  id: string,
  order: number,
  list: PaletteItem[],
  tab = id as PaletteSource["tab"],
): PaletteSource {
  return {
    id,
    tab,
    order,
    heading: () => id,
    use: (q) => {
      runs.set(id, (runs.get(id) ?? 0) + 1);
      const [, redraw] = useReducer((n: number) => n + 1, 0);
      redraws.set(id, redraw);
      return { items: matchItems(list, q.text), ...told.get(id) };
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
/** What is under way: nothing, unless a test tells of some. */
const UNDER_WAY: PaletteSource = {
  ...source("under-way", 5, [], "conversations"),
  recentOnly: true,
  laterHeading: () => "under-way elsewhere",
};
const SOURCES = [
  UNDER_WAY,
  { ...source("conversations", 10, CONVERSATIONS), starts: true },
  source("agents", 20, AGENTS),
  source("commands", 60, COMMANDS),
];

/** The app around the panel, which may go to another place. */
let goTo: (place: PalettePlace) => void;
function Host() {
  const [place, setPlace] = useState<PalettePlace>({ projectId: null, machine: "all" });
  goTo = setPlace;
  return createElement(PaletteDialog, { sources: SOURCES, place, userId: "u" });
}

/**
 * Lets the panel come to rest: the list follows the field by a frame, a few rows a frame. How many
 * rounds of timers that takes is up to the machine, so it waits until nothing changes any more.
 */
async function settle() {
  let last = "";
  for (let quiet = 0, i = 0; quiet < 10 && i < 400; i++) {
    await settleOnce();
    const now = document.body.innerHTML;
    quiet = now === last ? quiet + 1 : 0;
    last = now;
  }
}

const field = () => document.querySelector<HTMLInputElement>("[role=dialog] input")!;
const pressedTab = () =>
  [...document.querySelectorAll("[data-palette-tab][aria-pressed=true]")].map((b) => b.textContent);
const highlighted = () =>
  document.querySelector("[role=option][aria-selected=true]")?.getAttribute("data-value");

const rows = () =>
  [...document.querySelectorAll("[role=option]")]
    .sort((a, b) => Number(a.getAttribute("data-at")) - Number(b.getAttribute("data-at")))
    .map((row) => row.getAttribute("data-value"));
const option = (id: string) =>
  document.querySelector<HTMLElement>(`[role=option][data-value="${id}"]`);
const count = () => document.querySelector("[data-palette-count]")?.textContent;
const metaTitle = () =>
  document.querySelector("[data-palette-meta]")?.firstElementChild?.textContent;

async function key(k: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
  await settle();
}

/** What a source says from now on, and the panel hears of it. */
async function answer(id: string, says: Partial<PaletteSourceResult> | null) {
  if (says === null) told.delete(id);
  else told.set(id, says);
  await act(async () => redraws.get(id)?.());
  await settle();
}

beforeEach(async () => {
  setActiveStrings(zh);
  setPlatformForTests("mac");
  ran.length = 0;
  localStorage.clear();
  told.clear();
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  await mount(createElement(Host));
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
    expect(field().getAttribute("aria-controls")).toBe(
      document.querySelector("[role=listbox]")!.id,
    );
    expect(highlighted()).toBe("conversations:Redesign the palette");
    const row = document.querySelector("[role=option][aria-selected=true]")!;
    expect(field().getAttribute("aria-activedescendant")).toBe(row.id);
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
  });

  it("has the keyboard before the next key: none reaches what was focused as it opened", async () => {
    const composer = document.body.appendChild(document.createElement("textarea"));
    composer.focus();
    await act(async () => {
      openPalette();
      expect(document.activeElement).toBe(field());
      // Started over on a tab it is a new field, which has it as soon.
      openPalette({ scope: "agents" });
      expect(document.activeElement).toBe(field());
    });
    await settle();
    expect(document.activeElement).toBe(field());
    expect(pressedTab()).toEqual([S.commandPalette.tabs.agents]);
    // And closing gives it back to where it was.
    await key("Escape");
    expect(document.activeElement).toBe(composer);
    composer.remove();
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
      // What the same keys give with a Chinese input method on.
      ["》", "commands", "commands:Open settings"],
      ["＠", "agents", "agents:Researcher"],
      ["＃", "conversations", "conversations:Fix the dock"],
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
    expect(document.querySelector("[role=option]")).toBeNull();
    await pressEscape();
    expect(paletteState().open).toBe(false);
  });

  it("draws the rows on screen alone, and End, Page Down and Home go where they say", async () => {
    await open({ scope: "commands" });
    const drawn = () => document.querySelectorAll("[role=option]").length;
    const first = drawn();
    expect(first).toBeLessThan(20);
    expect(document.body.textContent).toContain(S.commandPalette.count(COMMANDS.length, false));
    await key("End");
    expect(highlighted()).toBe(COMMANDS.at(-1)!.id);
    expect(drawn()).toBeLessThan(20);
    await key("ArrowDown");
    expect(highlighted()).toBe(COMMANDS[0]!.id);
    await key("PageDown");
    const page = COMMANDS.findIndex((c) => c.id === highlighted());
    expect(page).toBeGreaterThan(4);
    await key("PageUp");
    expect(highlighted()).toBe(COMMANDS[0]!.id);
    // Each row says where it stands among them all.
    expect(document.querySelector("[role=option]")!.getAttribute("aria-setsize")).toBe("40");
  });

  it("writes a tab's rows and a keystroke's into the elements that stand there", async () => {
    await open();
    const list = document.querySelector("[role=listbox]")!;
    const second = document.querySelector("[role=option][data-at='2']")!;
    expect(second.getAttribute("data-value")).toBe("conversations:Fix the dock");
    await key("Tab", { shiftKey: true });
    expect(pressedTab()).toEqual([S.commandPalette.tabs.commands]);
    expect(document.querySelector("[role=listbox]")).toBe(list);
    expect(document.querySelector("[role=option][data-at='2']")).toBe(second);
    expect(second.getAttribute("data-value")).toBe("commands:Zeta command 1");
    await type(field(), "zeta");
    await settle();
    expect(document.querySelector("[role=option][data-at='2']")).toBe(second);
    expect(second.getAttribute("data-value")).toBe("commands:Zeta command 3");
  });

  it("opens the first find of what is typed, though Enter comes before the list has followed", async () => {
    await open();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(field(), "resea");
      field().dispatchEvent(new Event("input", { bubbles: true }));
      field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await settle();
    expect(ran).toEqual(["agents:Researcher"]);
  });

  describe("a row on the page stays under the hand", () => {
    const [UPLOAD] = items("conversations", ["Fix the flaky upload test on Windows"]);
    const [QUEUE] = items("commands", ["upload-queue.ts"]);
    const lit = "conversations:Fix the flaky upload test on Windows";
    /** The conversation is found at once; the file, whose name starts with the word, is not yet. */
    const search = async () => {
      told.set("conversations", { items: [UPLOAD!] });
      told.set("commands", { items: [], pending: true });
      await open();
      await type(field(), "upload");
      await settle();
      expect(highlighted()).toBe(lit);
    };
    /** An answer lands, and Enter comes before a frame has drawn it. */
    const landsUnderEnter = (id: string, says: Partial<PaletteSourceResult>) =>
      act(async () => {
        told.set(id, says);
        flushSync(() => redraws.get(id)!());
        expect(highlighted()).toBe(lit);
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });

    it("opens what is lit on the page when a better find lands under the press", async () => {
      await search();
      await landsUnderEnter("commands", { items: [QUEUE!] });
      expect(ran).toEqual([lit]);
    });

    it("opens what is lit on the page when its answer has just been replaced", async () => {
      await search();
      await landsUnderEnter("conversations", { items: items("conversations", ["Upload"]) });
      expect(ran).toEqual([lit]);
    });

    it("lights no row the last list left where the first one is about to be", async () => {
      await open();
      await type(field(), "researcher");
      await settle();
      expect(rows()).toEqual(["agents:Researcher"]);
      told.set("conversations", { items: [], pending: true });
      await type(field(), "redesign");
      await settle();
      expect(highlighted()).toBeUndefined();
      await act(async () => {
        told.delete("conversations");
        flushSync(() => redraws.get("conversations")!());
        expect(highlighted()).toBeUndefined();
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      await settle();
      expect(ran).toEqual(["conversations:Redesign the palette"]);
    });

    it("draws the first find of a new word before an Enter opens it", async () => {
      await open();
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        // One that the recents do not list, so nothing of it is on the page yet.
        set.call(field(), "command 30");
        field().dispatchEvent(new Event("input", { bubbles: true }));
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        expect(option("commands:Zeta command 30")).toBeNull();
        expect(ran).toEqual([]);
      });
      await settle();
      expect(ran).toEqual(["commands:Zeta command 30"]);
    });

    it("keeps it lit and in its place when a better find comes later: that joins below", async () => {
      await search();
      const top = option(lit)!.style.top;
      await answer("commands", { items: [QUEUE!] });
      expect(highlighted()).toBe(lit);
      expect(option(lit)!.style.top).toBe(top);
      expect(rows()).toEqual([lit, "commands:upload-queue.ts"]);
      await key("Enter");
      expect(ran).toEqual([lit]);
    });

    /** Where each row and heading on the page stands. */
    const places = () =>
      new Map(
        [...document.querySelectorAll<HTMLElement>("[role=option], [data-palette-heading]")].map(
          (e) => [
            e.getAttribute("data-value") ?? `heading: ${e.firstElementChild?.textContent}`,
            e.style.top,
          ],
        ),
      );
    /** What was on the page is where it was; what is new is below all of it. */
    const joinsBelow = async (change: () => Promise<void>, late: string[]) => {
      const before = places();
      expect(before.size).toBeGreaterThan(0);
      const [lit, last] = [highlighted(), rows().at(-1)];
      await change();
      const after = places();
      for (const [what, top] of before) expect([what, after.get(what)]).toEqual([what, top]);
      expect(highlighted()).toBe(lit);
      const now = rows();
      expect(now.slice(now.indexOf(last!) + 1)).toEqual(late);
    };

    it("keeps every row where it is when more comes under way in another Project", async () => {
      await open();
      const more = items("conversations", ["Elsewhere", "There too"]);
      await joinsBelow(
        () => answer("under-way", { items: more, total: 0 }),
        ["conversations:Elsewhere", "conversations:There too"],
      );
    });

    it("keeps the rows below the lit one too", async () => {
      told.set("agents", { items: items("agents", ["Upload helper"]) });
      told.set("conversations", { items: [UPLOAD!], pending: true });
      await open();
      await type(field(), "upload");
      await settle();
      const more = items("conversations", ["Upload", "Uploads of May"]);
      await joinsBelow(
        () => answer("conversations", { items: [UPLOAD!, ...more] }),
        ["conversations:Upload", "conversations:Uploads of May"],
      );
    });

    it("lists the name that was typed when it comes after as many weaker finds as a group has", async () => {
      const weaker = ["plan", "tests", "notes", "queue", "helper"].map((w) => `Upload ${w}`);
      const found = items("conversations", weaker);
      told.set("conversations", { items: found, pending: true });
      await open();
      await type(field(), "upload");
      await settle();
      expect(rows()).toEqual(found.map((i) => i.id));
      const late = items("conversations", ["Upload b", "Upload"]);
      await joinsBelow(
        () => answer("conversations", { items: [...found, ...late] }),
        // Then the other, as the group is alone and there is room.
        ["conversations:Upload", "conversations:Upload b"],
      );
    });

    it("keeps the recent searches where they are, under the first group or alone", async () => {
      for (const q of ["one", "two"]) rememberQuery("u", q);
      const [one, two] = items("conversations", ["One", "Two"]);
      told.set("conversations", { items: [one!] });
      await open();
      await joinsBelow(() => answer("conversations", { items: [one!, two!] }), []);
      await key("Escape");
      for (const id of ["conversations", "agents", "commands"]) told.set(id, { items: [] });
      await open();
      expect(rows()).toEqual(["recent-query:two", "recent-query:one"]);
      await joinsBelow(
        () => answer("agents", null),
        AGENTS.map((a) => a.id),
      );
    });

    it("puts no heading over rows that stood without one", async () => {
      await open({ scope: "conversations" });
      expect(places().size).toBe(2);
      await joinsBelow(
        () => answer("under-way", { items: items("conversations", ["Elsewhere"]), total: 0 }),
        ["conversations:Elsewhere"],
      );
      expect(document.querySelectorAll("[data-palette-heading]")).toHaveLength(1);
    });

    it("keeps the highlight on its row when another conversation becomes the last one", async () => {
      told.set("conversations", { start: "conversations:Redesign the palette" });
      await open();
      await joinsBelow(() => answer("conversations", { start: "conversations:Fix the dock" }), []);
      await key("Enter");
      expect(ran).toEqual(["conversations:Redesign the palette"]);
    });

    it("leaves a list that was scrolled where it is", async () => {
      told.set("commands", { items: COMMANDS.slice(0, 30) });
      await open({ scope: "commands" });
      const list = document.querySelector<HTMLElement>("[data-palette-list]")!;
      await act(async () => {
        list.scrollTop = 400;
        list.dispatchEvent(new Event("scroll"));
      });
      await settle();
      const first = rows()[0];
      expect(first).not.toBe("commands:Toggle sidebar");
      await answer("commands", null);
      expect(list.scrollTop).toBe(400);
      expect(rows()[0]).toBe(first);
    });

    it("keeps the row a key went to, and all above it, where they are", async () => {
      told.set("agents", { items: items("agents", ["Upload helper", "Upload checker"]) });
      told.set("conversations", { items: [], pending: true });
      told.set("commands", { items: [] });
      await open();
      await type(field(), "upload");
      await key("ArrowDown");
      expect(highlighted()).toBe("agents:Upload checker");
      const top = option("agents:Upload checker")!.style.top;
      await answer("agents", {
        items: items("agents", ["Upload", "Upload helper", "Upload checker"]),
      });
      await answer("conversations", { items: items("conversations", ["Upload"]) });
      expect(highlighted()).toBe("agents:Upload checker");
      expect(option("agents:Upload checker")!.style.top).toBe(top);
      expect(rows()).toEqual([
        "agents:Upload helper",
        "agents:Upload checker",
        "agents:Upload",
        "conversations:Upload",
      ]);
    });

    it("puts the best first again for the next letter", async () => {
      await search();
      await answer("commands", { items: [QUEUE!] });
      await type(field(), "upload-");
      await settle();
      expect(highlighted()).toBe("commands:upload-queue.ts");
    });
  });

  it("does not call a search that failed one that found nothing, and asks again on Enter", async () => {
    const retry = vi.fn();
    const words = () => document.querySelector("[data-palette-list]")!.textContent;
    told.set("conversations", { items: [], retry });
    await open();
    await type(field(), "quay");
    await settle();
    expect(words()).toContain(S.commandPalette.unfinished);
    expect(words()).not.toContain(S.commandPalette.noResults);
    await key("Enter");
    expect(retry).toHaveBeenCalledTimes(1);
    expect(paletteState().open).toBe(true);
    // With something to show the list shows it.
    await type(field(), "dock");
    await answer("conversations", { items: items("conversations", ["Fix the dock"]), retry });
    expect(highlighted()).toBe("conversations:Fix the dock");
    expect(words()).not.toContain(S.commandPalette.unfinished);
    // The line above it says that this may not be all.
    expect(metaTitle()).toBe(S.commandPalette.unfinished);
    await vi.waitFor(
      () =>
        expect(document.querySelector("[role=dialog] [role=status]")!.textContent).toBe(
          `${S.commandPalette.unfinished}, ${S.commandPalette.count(1)}`,
        ),
      10_000,
    );
    await answer("conversations", null);
    expect(metaTitle()).toBe(S.commandPalette.results);
  });

  it("says in the list that a long search goes on, where its first find comes to stand", async () => {
    const line = () => document.querySelector<HTMLElement>("[data-palette-searching]");
    const said = () => document.querySelector("[role=dialog] [role=status]")!.textContent;
    /** Waits for the state, however long a busy machine takes to get there. */
    const until = (check: () => void) =>
      vi.waitFor(async () => {
        await act(async () => new Promise((go) => setTimeout(go, 20)));
        check();
      }, 20_000);
    await open();
    told.set("conversations", { items: [], pending: true });
    const from = performance.now();
    await type(field(), "quay");
    await until(() => expect(line()?.textContent).toBe(S.commandPalette.searching));
    // Mostly the answer is there at once: the line would only flash.
    expect(performance.now() - from).toBeGreaterThan(290);
    await until(() => expect(said()).toBe(S.commandPalette.searching));
    const place = line()!.style.marginTop;
    await answer("conversations", { items: items("conversations", ["The quay at dawn"]) });
    expect(line()).toBeNull();
    expect(option("conversations:The quay at dawn")!.style.top).toBe(place);
    // Another search that has its finds at once says nothing of the kind.
    await answer("conversations", null);
    await type(field(), "dock");
    await until(() => expect(said()).toBe(S.commandPalette.count(1)));
    expect(line()).toBeNull();
  });

  describe("with conversations under way", () => {
    const busy = (title: string, label: string): PaletteItem => ({
      ...items("conversations", [title])[0]!,
      state: { label },
    });
    const headings = () =>
      [...document.querySelectorAll("[data-palette-heading]")].map((h) => h.textContent);

    it("lists them first, each once, and starts on the last conversation all the same", async () => {
      told.set("under-way", { items: [busy("Fix the dock", "runs")], total: 0 });
      await open();
      expect(rows().slice(0, 3)).toEqual([
        "conversations:Fix the dock",
        "conversations:Redesign the palette",
        "agents:Code Reviewer",
      ]);
      expect(headings().slice(0, 2)).toEqual(["under-way", "conversations"]);
      expect(option("conversations:Fix the dock")!.textContent).toContain("runs");
      expect(highlighted()).toBe("conversations:Redesign the palette");
      await key("ArrowUp");
      expect(highlighted()).toBe("conversations:Fix the dock");
    });

    it("starts on the last conversation where it is itself under way", async () => {
      told.set("under-way", {
        items: [busy("Fix the dock", "asks"), busy("Redesign the palette", "runs")],
        total: 0,
      });
      await open();
      expect(rows().filter((id) => id?.startsWith("conversations:"))).toEqual([
        "conversations:Fix the dock",
        "conversations:Redesign the palette",
      ]);
      expect(highlighted()).toBe("conversations:Redesign the palette");
      await key("Enter");
      expect(ran).toEqual(["conversations:Redesign the palette"]);
    });

    it("lists all of them on every tab, and says how many there are beyond those", async () => {
      const titles = ["One", "Two", "Three", "Four", "Five"];
      told.set("under-way", { items: titles.map((t) => busy(t, "runs")), total: 0 });
      await open();
      const listed = () => rows().filter((id) => titles.some((t) => id === `conversations:${t}`));
      expect(listed()).toHaveLength(5);
      expect(highlighted()).toBe("conversations:Redesign the palette");
      const named = () => document.querySelector("[data-palette-heading]")!.textContent;
      expect(named()).toBe("under-way");
      await answer("under-way", { items: titles.map((t) => busy(t, "runs")), total: 0, of: 8 });
      expect(named()).toBe(S.commandPalette.headings.ofMany("under-way", 8));
    });

    it("lists those that come late below all that is there, which keeps its place", async () => {
      told.set("under-way", { items: [busy("One", "runs")], total: 0 });
      await open();
      const row = () => option("conversations:Redesign the palette")!.style.top;
      const top = row();
      await answer("under-way", { items: [busy("Asks", "asks"), busy("One", "runs")], total: 0 });
      expect(highlighted()).toBe("conversations:Redesign the palette");
      expect(row()).toBe(top);
      expect(headings()).toEqual([
        "under-way",
        "conversations",
        "agents",
        "commands",
        "under-way elsewhere",
      ]);
      expect(rows().at(-1)).toBe("conversations:Asks");
    });

    it("starts where the last conversations' answer says", async () => {
      told.set("conversations", { start: "conversations:Fix the dock" });
      await open();
      expect(highlighted()).toBe("conversations:Fix the dock");
      await key("Enter");
      expect(ran).toEqual(["conversations:Fix the dock"]);
    });

    it("says the state in its short form where the panel is narrow", async () => {
      const said = () =>
        [...document.querySelectorAll("[data-palette-state]")].map((e) => e.textContent).join("");
      const waiting = { ...busy("Release notes", "Waiting for you") };
      waiting.state = { label: "Waiting for you", short: "Waiting", waits: true };
      told.set("under-way", { items: [waiting], total: 0 });
      await open();
      expect(said()).toBe("Waiting for you");
      act(() => closePalette());
      await settle();
      vi.stubGlobal("matchMedia", () => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      await open();
      expect(said()).toBe("Waiting");
    });

    it("gives a row 44 pixels under a finger, at the reader's own text size", async () => {
      const heights = () => [
        ...new Set(
          [...document.querySelectorAll<HTMLElement>("[role=option]")].map((e) => e.style.height),
        ),
      ];
      await open();
      expect(heights()).toEqual(["2.25rem"]);
      act(() => closePalette());
      await settle();
      vi.stubGlobal("matchMedia", (media: string) => ({
        matches: media === "(pointer: coarse)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      await open();
      expect(heights()).toEqual(["2.75rem"]);
      act(() => closePalette());
      await settle();
      document.documentElement.style.fontSize = "20px";
      await open();
      expect(heights()).toEqual(["2.25rem"]);
      document.documentElement.style.fontSize = "";
    });

    it("has the row it starts on in view, in a list too short for all before it", async () => {
      // Ten rem of room; the row ends 13.25 rem down, and the list keeps its margin below it.
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(private tell: (entries: unknown[]) => void) {}
          observe(element: Element) {
            if (element.hasAttribute("data-palette-list"))
              this.tell([{ contentRect: { height: 160 } }]);
          }
          unobserve() {}
          disconnect() {}
        },
      );
      const list = () => document.querySelector("[data-palette-list]")!;
      told.set("under-way", {
        items: ["One", "Two", "Three"].map((title) => busy(title, "runs")),
        total: 0,
      });
      await open({ scope: "conversations" });
      expect(highlighted()).toBe("conversations:Redesign the palette");
      expect(list().scrollTop).toBe(3.5 * 16);
      // Another search starts at the top again.
      await type(field(), "dock");
      await settle();
      expect(list().scrollTop).toBe(0);
    });

    it("counts a conversation once, and says nothing of them once something is typed", async () => {
      told.set("under-way", { items: [busy("Fix the dock", "runs")], total: 0 });
      await open({ scope: "conversations" });
      expect(count()).toBe(S.commandPalette.count(2));
      expect(headings()).toEqual(["under-way", "conversations"]);
      await type(field(), "dock");
      await settle();
      expect(rows()).toEqual(["conversations:Fix the dock"]);
      // One group is left, and the tab names it.
      expect(headings()).toEqual([]);
      expect(count()).toBe(S.commandPalette.count(1));
    });
  });

  it("draws no row in an empty field until the last conversations have answered", async () => {
    told.set("conversations", { items: [], pending: true });
    await open();
    expect(rows()).toEqual([]);
    expect(document.querySelectorAll("[data-palette-heading]")).toHaveLength(0);
    expect(field().hasAttribute("aria-activedescendant")).toBe(false);
    expect(count()).toBe(S.commandPalette.searching);
    await key("Enter");
    expect(ran).toEqual([]);
    await answer("conversations", null);
    expect(ran).toEqual(["conversations:Redesign the palette"]);
  });

  it("lights the next group's first row when there are no conversations", async () => {
    told.set("conversations", { items: [] });
    told.set("commands", { pending: true });
    await open();
    expect(highlighted()).toBe("agents:Code Reviewer");
  });

  describe("an Enter ahead of the finds", () => {
    const FOUND = items("conversations", ["Quay plan", "Quay costs"]);
    /** Types a word whose finds are still on their way, and presses Enter. */
    const early = async (init: KeyboardEventInit = {}) => {
      told.set("conversations", { items: [], pending: true });
      await open();
      await type(field(), "quay");
      await settle();
      expect(rows()).toEqual([]);
      await key("Enter", init);
      expect(ran).toEqual([]);
      expect(paletteState().open).toBe(true);
    };

    it("opens the first of them once it is there and drawn", async () => {
      await early();
      const [plan, costs] = FOUND;
      let seen: string | null | undefined;
      const run = () => {
        seen = highlighted();
        plan!.run();
      };
      await answer("conversations", { items: [{ ...plan!, run }, costs!] });
      expect(ran).toEqual(["conversations:Quay plan"]);
      // On screen first, as the lit row.
      expect(seen).toBe("conversations:Quay plan");
      expect(paletteState().open).toBe(false);
    });

    /** The items, each of which writes down what was lit on the page as it was opened. */
    const watched = (list: PaletteItem[], lit: Array<string | null | undefined>) =>
      list.map((item) => ({
        ...item,
        run: () => {
          lit.push(highlighted());
          item.run();
        },
      }));

    it("does not wait for other sources once a row is lit", async () => {
      await early();
      await answer("conversations", { items: FOUND, pending: true });
      expect(ran).toEqual(["conversations:Quay plan"]);
      expect(paletteState().open).toBe(false);
    });

    it("opens the row it lit, though a better one lands before it has opened", async () => {
      await early();
      const lit: Array<string | null | undefined> = [];
      told.set("conversations", { items: watched(FOUND, lit), pending: true });
      await act(async () => redraws.get("conversations")?.());
      // Until the row is lit, a frame or two; then the other answer comes at once.
      for (let i = 0; i < 40 && highlighted() === undefined && ran.length === 0; i++)
        await settleOnce();
      const best = items("conversations", ["Quay"]);
      await answer("conversations", { items: watched([...best, ...FOUND], lit) });
      expect(ran).toEqual(["conversations:Quay plan"]);
      expect(lit).toEqual(["conversations:Quay plan"]);
    });

    it("keeps ⌘Enter's meaning", async () => {
      await early({ metaKey: true });
      const [found] = items("conversations", ["Quay plan"], true);
      await answer("conversations", { items: [found!] });
      expect(ran).toEqual(["page:Quay plan"]);
    });

    it("opens nothing when nothing comes, nor what comes after that", async () => {
      await early();
      await answer("conversations", { items: [] });
      await answer("conversations", { items: FOUND });
      expect(rows()).toHaveLength(2);
      expect(ran).toEqual([]);
      expect(paletteState().open).toBe(true);
    });

    it.each([
      ["typing on", () => type(field(), "quay ")],
      ["a key that moves the highlight", () => key("ArrowDown")],
      ["another tab", () => key("Tab")],
      ["a key that moves the caret", () => key("ArrowLeft")],
      ["the key of the place menu", () => key("ArrowDown", { altKey: true })],
      [
        "a press anywhere in the panel",
        () =>
          act(async () => {
            const list = document.querySelector("[data-palette-list]")!;
            list.dispatchEvent(new Event("pointerdown", { bubbles: true }));
          }),
      ],
      [
        "closing",
        async () => {
          await act(async () => pressEscape());
          await settle();
        },
      ],
    ])("is called off by %s", async (_, then) => {
      await early();
      await then();
      await settle();
      await answer("conversations", { items: FOUND });
      expect(ran).toEqual([]);
    });

    it("is not one a held key repeats", async () => {
      told.set("conversations", { items: [], pending: true });
      await open();
      await type(field(), "quay");
      await settle();
      await key("Enter", { repeat: true });
      await answer("conversations", { items: FOUND });
      expect(ran).toEqual([]);
    });

    it("opens what it shows first when it comes with the last letter, and nothing after", async () => {
      told.set("conversations", { items: [], pending: true });
      const lit: Array<string | null | undefined> = [];
      told.set("commands", { items: watched(items("commands", ["Open settings"]), lit) });
      await open();
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        set.call(field(), "sett");
        field().dispatchEvent(new Event("input", { bubbles: true }));
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      expect(ran).toEqual([]);
      await settle();
      expect(ran).toEqual(["commands:Open settings"]);
      expect(lit).toEqual(["commands:Open settings"]);
      await answer("conversations", { items: items("conversations", ["Sett"]) });
      expect(ran).toHaveLength(1);
    });

    it("right after ⌘K opens the last conversation, not the group that was ready first", async () => {
      told.set("conversations", { items: [], pending: true });
      await act(async () => {
        openPalette();
      });
      await act(async () => {
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      expect(ran).toEqual([]);
      await answer("conversations", null);
      expect(ran).toEqual(["conversations:Redesign the palette"]);
    });

    it("right after ⌘K does not wait for other sources once the last conversation is there", async () => {
      told.set("commands", { pending: true });
      await act(async () => {
        openPalette();
      });
      await act(async () => {
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      await settle();
      expect(ran).toEqual(["conversations:Redesign the palette"]);
    });
  });

  describe("while an input method composes", () => {
    /** What Chromium sends for a word on its way: the field as it stands, and the word's own part. */
    const compose = (value: string, data: string) =>
      act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        set.call(field(), value);
        field().dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data }));
      });
    const confirm = () =>
      act(async () => {
        field().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      });
    const listText = () => document.querySelector("[data-palette-list]")!.textContent;

    it("keeps the list as it is until the word is confirmed, then searches it", async () => {
      await open();
      const before = [rows(), listText(), count(), metaTitle()];
      runs.clear();
      // The letters, the narrow space macOS sets between syllables, half a word chosen, the word.
      for (const word of ["re", "re\u2006sou", "re sou", "\u70edsou", "Research"]) {
        await compose(word, word);
        await settle();
        expect(field().value).toBe(word);
        expect([rows(), listText(), count(), metaTitle()]).toEqual(before);
        expect(highlighted()).toBe("conversations:Redesign the palette");
      }
      expect(runs.size).toBe(0);
      await confirm();
      await settle();
      expect(highlighted()).toBe("agents:Researcher");
      expect(rows()).toEqual(["agents:Researcher"]);
    });

    it("keeps the finds of the words before it", async () => {
      await open();
      await type(field(), "zeta");
      await settle();
      const before = [rows(), listText(), count()];
      await compose("zeta ming", "ming");
      await settle();
      expect([rows(), listText(), count()]).toEqual(before);
      // Given up: the field is what it was, and so is the list.
      await compose("zeta ", "");
      await confirm();
      await settle();
      expect([rows(), listText(), count()]).toEqual(before);
    });

    it("keeps to it in the first frames too, when the panel asks its sources one after another", async () => {
      await act(async () => openPalette());
      await compose("sou", "sou");
      await settle();
      expect(field().value).toBe("sou");
      expect(highlighted()).toBe("conversations:Redesign the palette");
      await confirm();
      await settle();
      expect(rows()).toEqual([]);
    });

    it("asks for the word an Enter means that follows its confirmation at once", async () => {
      await open();
      await compose("Fix", "Fix");
      await confirm();
      await key("Enter");
      expect(ran).toEqual(["conversations:Fix the dock"]);
    });

    it("narrows with a prefix that was composed", async () => {
      await open();
      await compose("\uff20", "\uff20");
      await confirm();
      await settle();
      expect(pressedTab()).toEqual([S.commandPalette.tabs.agents]);
      expect(field().value).toBe("");
    });

    it("searches Hangul as it is written: its last syllable stays open", async () => {
      await open();
      await compose("\ud55c", "\ud55c");
      await settle();
      expect(rows()).toEqual([]);
    });

    it("searches as typed on Android, where a keyboard composes plain words", async () => {
      vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10)" });
      await open();
      await compose("resea", "resea");
      await settle();
      expect(highlighted()).toBe("agents:Researcher");
    });
  });

  it("leaves the keys of an input method to it", async () => {
    await open();
    await key("Enter", { isComposing: true });
    await key("ArrowDown", { isComposing: true });
    expect(ran).toEqual([]);
    expect(highlighted()).toBe("conversations:Redesign the palette");
  });

  it("runs each source once per keystroke, so a keystroke draws the panel once", async () => {
    await open();
    runs.clear();
    await type(field(), "r");
    await settle();
    expect(Object.fromEntries(runs)).toEqual({
      "under-way": 1,
      conversations: 1,
      agents: 1,
      commands: 1,
    });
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
    // Said once typing pauses.
    await vi.waitFor(() => expect(region.textContent).toBe(S.commandPalette.count(1)), 10_000);
  });

  it("counts what there is, not what is listed, and goes to the rest from its heading", async () => {
    await open({ query: "zeta" });
    // Alone in the list, the group has the ten rows there is room for, of the 38 there are.
    expect(rows()).toHaveLength(10);
    expect(count()).toBe(S.commandPalette.count(38, false));
    const all = [...document.querySelectorAll("[data-palette-heading] button:not([hidden])")];
    expect(all.map((b) => b.textContent)).toEqual([S.commandPalette.showAll("38")]);
    await act(async () => (all[0] as HTMLElement).click());
    await settle();
    expect(pressedTab()).toEqual([S.commandPalette.tabs.commands]);
    expect(field().value).toBe("zeta");
    expect(count()).toBe(S.commandPalette.count(38, false));
  });

  it("fills the room under a lone group once all have answered, and leads nowhere for no more", async () => {
    const rest = () => document.querySelector("[data-palette-heading] button:not([hidden])");
    const plans = ["Plan a", "Plan b", "Plan c", "Plan d", "Plan e"];
    told.set("conversations", { items: items("conversations", plans) });
    told.set("agents", { items: [], pending: true });
    await open();
    await type(field(), "plan");
    await settle();
    const stood = plans.map((title) => `conversations:${title}`);
    expect(rows()).toEqual(stood);
    // Two of the name that was typed come late: both are listed though another source still looks.
    const named = ["one", "two"].map((id) => ({ id, title: "Plan", run: () => undefined }));
    const late = [...items("conversations", [...plans, "Plan f"]), ...named];
    await answer("conversations", { items: late });
    expect(rows()).toEqual([...stood, "one", "two"]);
    expect(rest()?.textContent).toBe(S.commandPalette.showAll("8"));
    await answer("agents", { items: [] });
    expect(rows()).toEqual([...stood, "one", "two", "conversations:Plan f"]);
    expect(rest()).toBeNull();
  });

  it("says the count is at least so many while a source cannot tell how many there are", async () => {
    told.set("commands", { more: true });
    await open({ query: "zeta" });
    expect(count()).toBe(S.commandPalette.count(38, true));
    told.set("commands", { pending: true });
    await type(field(), "zeta ");
    await key("Tab", { shiftKey: true });
    expect(count()).toBe(S.commandPalette.count(38, true));
  });

  it("gives no number when nothing is found and a source cannot tell: 0+ says nothing", async () => {
    told.set("commands", { more: true });
    await open({ query: "zzzz" });
    expect(count()).toBe("");
    expect(document.querySelector("[role=dialog]")!.textContent).toContain(
      S.commandPalette.noResults,
    );
  });

  it("says so when a tab lists only the first of its finds", async () => {
    told.set("commands", { total: 235 });
    await open({ scope: "commands" });
    expect(count()).toBe(S.commandPalette.count(235, false));
    await key("End");
    expect(document.querySelector("[role=listbox]")!.textContent).toContain(
      S.commandPalette.latestListed(COMMANDS.length),
    );
  });

  it("offers the two latest searches under the first group, and the last conversation on Enter", async () => {
    for (const q of ["one", "two", "three"]) rememberQuery("u", q);
    await open();
    expect(rows().slice(0, 5)).toEqual([
      "conversations:Redesign the palette",
      "conversations:Fix the dock",
      "recent-query:three",
      "recent-query:two",
      "agents:Code Reviewer",
    ]);
    await key("Enter");
    expect(ran).toEqual(["conversations:Redesign the palette"]);
  });

  it("runs a recent search again on a press, forgets one on ⌘Enter and all from the heading", async () => {
    await open();
    await type(field(), "dock");
    await settle();
    await key("Enter");
    expect(ran).toEqual(["conversations:Fix the dock"]);
    for (const q of ["one", "two", "three"]) rememberQuery("u", q);
    await open();
    await act(async () => option("recent-query:three")!.click());
    await settle();
    expect(field().value).toBe("three");
    expect(document.activeElement).toBe(field());
    await type(field(), "");
    await settle();
    await key("ArrowDown");
    await key("ArrowDown");
    expect(highlighted()).toBe("recent-query:three");
    await key("Enter", { metaKey: true });
    // The next one takes its place, under the highlight.
    expect(readRecentQueries("u")).toEqual(["two", "one", "dock"]);
    expect(highlighted()).toBe("recent-query:two");
    const clear = [
      ...document.querySelectorAll<HTMLElement>("[data-palette-heading] button:not([hidden])"),
    ];
    expect(clear.map((b) => b.textContent)).toEqual([S.commandPalette.clear]);
    await act(async () => clear[0]!.click());
    await settle();
    expect(readRecentQueries("u")).toEqual([]);
    expect(rows().some((id) => id!.startsWith("recent-query:"))).toBe(false);
    expect(paletteState().open).toBe(true);
  });

  it("names what it lists: suggestions, recent ones, a tab's own, or results", async () => {
    await open();
    const { listed } = S.commandPalette;
    expect(metaTitle()).toBe(listed.all);
    await key("Tab");
    expect(metaTitle()).toBe(listed.conversations);
    await key("Tab");
    expect(metaTitle()).toBe(listed.agents);
    await key("Tab");
    expect(metaTitle()).toBe(listed.commands);
    await type(field(), "zeta");
    await settle();
    expect(metaTitle()).toBe(S.commandPalette.results);
  });

  it("leads from a tab with no finds to All, by its button and by Enter", async () => {
    await open({ scope: "agents", query: "dock" });
    const lead = () =>
      [...document.querySelectorAll<HTMLElement>("[data-palette-list] button")].find(
        (b) => b.textContent === S.commandPalette.searchAll,
      );
    expect(document.querySelectorAll("[role=option]")).toHaveLength(0);
    expect(lead()).toBeDefined();
    await act(async () => lead()!.click());
    await settle();
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
    expect(highlighted()).toBe("conversations:Fix the dock");
    expect(document.activeElement).toBe(field());
    await key("Tab");
    await key("Tab");
    expect(document.querySelectorAll("[role=option]")).toHaveLength(0);
    await key("Enter");
    expect(pressedTab()).toEqual([S.commandPalette.tabs.all]);
    // Nothing anywhere: nothing left to offer.
    await type(field(), "qqqq");
    await settle();
    expect(lead()).toBeUndefined();
  });

  it("names the keys at the foot: the tabs' always, a row's with rows, its second while it has one", async () => {
    await open();
    const hints = () => document.querySelector("[data-palette-foot] [data-palette-hints]")!;
    const shown = (words: string) =>
      [...hints().querySelectorAll("span")].some(
        (e) => e.textContent === words && e.closest("[hidden], .invisible") === null,
      );
    // Nowhere else: what stands at the top never makes room for them.
    expect(document.querySelectorAll("[data-palette-meta] kbd")).toHaveLength(0);
    expect(shown(S.commandPalette.keySelect)).toBe(true);
    expect(shown(S.commandPalette.keyOpen)).toBe(true);
    expect(shown(S.commandPalette.keyTabs)).toBe(true);
    await key("End");
    await key("Home");
    await key("ArrowDown");
    await key("ArrowDown");
    expect(highlighted()).toBe("agents:Code Reviewer");
    expect(shown("page")).toBe(true);
    // Tab switches here as well.
    expect(shown(S.commandPalette.keyTabs)).toBe(true);
    await type(field(), "qqqq");
    await settle();
    expect(shown(S.commandPalette.keySelect)).toBe(false);
    expect(shown(S.commandPalette.keyOpen)).toBe(false);
    expect(shown(S.commandPalette.keyTabs)).toBe(true);
  });

  it("stays as it was while it fades: what the choice changes is not for this panel", async () => {
    let faded = () => undefined as void;
    const fade = new Promise<void>((done) => (faded = done));
    const none = Element.prototype.getAnimations;
    Element.prototype.getAnimations = () => [{ finished: fade } as unknown as Animation];
    try {
      await open();
      const [listed, lit] = [rows(), highlighted()];
      /** What stands on the panel; the live region tells the count in its own time. */
      const onPanel = () =>
        [...document.querySelectorAll("[role=dialog] > :not([role=status])")].map(
          (e) => e.textContent,
        );
      const words = onPanel();
      expect(words.join("")).toContain("Redesign the palette");
      await act(async () => {
        field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        // The conversation is another Project's: the sources answer for that one from here on.
        told.set("conversations", { items: items("conversations", ["Elsewhere"]) });
        told.set("agents", { items: [] });
        redraws.get("conversations")?.();
        goTo({ projectId: "elsewhere", machine: "all" });
      });
      await settle();
      expect(ran).toEqual(["conversations:Redesign the palette"]);
      expect(paletteState().open).toBe(false);
      expect(onPanel()).toEqual(words);
      expect([rows(), highlighted()]).toEqual([listed, lit]);
    } finally {
      Element.prototype.getAnimations = none;
      faded();
    }
    await settle();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    // Opened again it looks at what there is now.
    await open();
    expect(rows()[0]).toBe("conversations:Elsewhere");
  });

  describe("closing", () => {
    const box = () => document.querySelector<HTMLInputElement>("[data-test-box]")!;
    beforeEach(() => {
      const input = document.createElement("input");
      input.setAttribute("data-test-box", "");
      document.body.append(input);
      input.focus();
    });
    afterEach(() => box().remove());
    const press = (k: string) =>
      act(async () => {
        field().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
        // Still inside the press: whatever is typed next goes there.
        flushSync(() => undefined);
      });

    it("gives the caret back before the key after the one that dismisses it", async () => {
      await open();
      expect(document.activeElement).toBe(field());
      await press("Escape");
      expect(paletteState().open).toBe(false);
      expect(document.activeElement).toBe(box());
      await settle();
      expect(document.activeElement).toBe(box());
      // The chord that opened it closes it: the same.
      await open();
      await act(async () => togglePalette());
      expect(document.activeElement).toBe(box());
    });

    it("leaves the button that the mouse pressed for it, which a Space would press again", async () => {
      const button = document.body.appendChild(document.createElement("button"));
      button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      button.focus();
      await open();
      await press("Escape");
      expect(document.activeElement).toBe(document.body);
      await settle();
      expect(document.activeElement).toBe(document.body);
      button.remove();
    });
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

  it.each([
    { reduced: false, behavior: "smooth" },
    { reduced: true, behavior: "auto" },
  ])("on a phone, brings the tab into sight, $behavior", async ({ reduced, behavior }) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduced-motion") && reduced,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    // A strip of 200px with tabs of 100px, as a phone lays them out.
    const box = (name: "scrollWidth" | "clientWidth" | "offsetLeft" | "offsetWidth", px: number) =>
      vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(px);
    box("scrollWidth", 600);
    box("clientWidth", 200);
    box("offsetLeft", 300);
    box("offsetWidth", 100);
    const scrolls: ScrollToOptions[] = [];
    HTMLElement.prototype.scrollTo = ((to: ScrollToOptions) => void scrolls.push(to)) as never;
    try {
      await open();
      scrolls.length = 0;
      await key("Tab");
      const glides = scrolls.filter((to) => to.left !== undefined);
      expect(new Set(glides.map((to) => to.behavior))).toEqual(new Set([behavior]));
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
      vi.restoreAllMocks();
    }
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

describe("a place that two groups offer", () => {
  const offer = (id: string, title: string, place = "/models"): PaletteItem => ({
    id,
    title,
    place,
    run: () => void ran.push(id),
  });

  it("is listed once, by the first of them, and once on the other's own tab", async () => {
    told.set("agents", { items: [offer("app", "Zeta models")] });
    told.set("commands", { items: [offer("row", "Zeta models"), offer("other", "Zeta", "/z")] });
    await open();
    await type(field(), "zeta");
    await settle();
    expect(rows()!.sort()).toEqual(["app", "other"]);
    expect(count()).toBe(S.commandPalette.count(2));
    await act(async () => closePalette());
    await open({ scope: "commands" });
    await type(field(), "zeta");
    await settle();
    expect(rows()).toContain("row");
  });

  it("stays with the row on the page when the first of them finds it later", async () => {
    told.set("commands", { items: [offer("row", "Zeta models")] });
    await open();
    await type(field(), "zeta");
    await settle();
    expect(rows()).toEqual(["row"]);
    await answer("agents", { items: [offer("app", "Zeta models")] });
    expect(rows()).toEqual(["row"]);
  });
});
