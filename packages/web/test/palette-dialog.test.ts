// @vitest-environment jsdom
/**
 * The search palette's panel (components/palette/palette-dialog.tsx), driven by the keys:
 *
 * - it has the keyboard before the next key, and gives it back before the one after it closes;
 * - Enter runs the highlighted row and closes the panel; ⌘Enter runs its second action;
 * - Enter and a press open the row that is lit on the page: what is found later joins below it;
 * - an Enter ahead of the finds opens the first row as soon as it is lit on the page, or nothing;
 * - an input method's word is searched once it is confirmed;
 * - a search that failed is not one that found nothing;
 * - only the rows on screen are drawn, whatever the count.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import { mount, settle as settleOnce, type, unmountAll } from "./helpers/dom";
import { PaletteDialog } from "../src/components/palette/palette-dialog";
import {
  closePalette,
  openPalette,
  paletteState,
  togglePalette,
} from "../src/lib/palette/palette-store";
import { readRecentQueries, rememberQuery } from "../src/lib/palette/recent-queries";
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

    it("opens what is lit on the page when its answer has just been replaced", async () => {
      await search();
      await landsUnderEnter("conversations", { items: items("conversations", ["Upload"]) });
      expect(ran).toEqual([lit]);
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

    it("opens nothing when nothing comes, nor what comes after that", async () => {
      await early();
      await answer("conversations", { items: [] });
      await answer("conversations", { items: FOUND });
      expect(rows()).toHaveLength(2);
      expect(ran).toEqual([]);
      expect(paletteState().open).toBe(true);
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
  });
});
