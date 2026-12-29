// @vitest-environment jsdom
/**
 * The round navigator in use (library/trace/src/web/traces/trace-round-nav.tsx, the kit's
 * Combobox), on the real Trace view against a fake of the Trace endpoints, inside the
 * panel's scroll box. A 60-round file, so the view draws the newest 50 rounds and the early ones
 * are reachable only through the navigator.
 *
 * - The rounds button names the round in view; opening it lists every round, that round selected,
 *   and puts focus in the list's field.
 * - A row for a round not drawn closes the list, draws and opens the round, focuses its head, and
 *   the button names it.
 * - Escape closes the list and hands focus back to the button.
 * - Digits in the field keep the rounds whose number starts with them, the round itself first
 *   (so Enter, on the highlighted first match, lands on it); words keep the rounds whose prompt
 *   holds them; a number past the last round matches nothing and Enter jumps nowhere.
 * - No row names a thinking level, not even where the round switched it.
 * - As the panel scrolls, the button follows the first round fully under the toolbar; scrolled
 *   to the end, it names the last round drawn.
 *
 * The view makes its file whole on this server first (the history stream's `fill` read), which a
 * Session on this server answers at once: the suite's socket answers it so.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp";
import type { TraceAnalysisResponse, TraceTaskStats } from "@prismshadow/penguin-server/api";
import { TraceFileView } from "@prismshadow/penguin-library-trace/web/traces/trace-file-view";
import { S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import {
  click,
  field,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { socketWorld } from "@prismshadow/penguin-web/test-helpers/api-socket-world";

vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const ROUNDS = 60;
/** Events per round: the prompt and the reply. */
const PER_ROUND = 2;
const iso = (ms: number): string => new Date(Date.UTC(2026, 9, 22) + ms).toISOString();

function round(k: number): TraceTaskStats {
  return {
    taskIndex: k,
    messageFrom: k * PER_ROUND,
    messageTo: (k + 1) * PER_ROUND - 1,
    startTs: iso(k * 60_000),
    endTs: iso(k * 60_000 + 5_000),
    tokens: { cacheRead: 900, cacheWrite: 100, output: 50 },
    llmMs: 4_000,
    toolMs: 0,
    prompt: `Question ${k + 1}`,
  };
}

const ANALYSIS: TraceAnalysisResponse = {
  elapsedMs: ROUNDS * 5_000,
  apiMs: ROUNDS * 4_000,
  toolMs: 0,
  // The level is stated in round 1 and switched in round 2.
  requests: [
    { beginTs: iso(0), taskIndex: 0, thinkingLevel: "medium" },
    { beginTs: iso(60_000), taskIndex: 1, thinkingLevel: "high" },
    { beginTs: iso(120_000), taskIndex: 2, thinkingLevel: "high" },
  ],
  tasks: Array.from({ length: ROUNDS }, (_, k) => round(k)),
  toolCalls: [],
  modelSegments: [],
  toolSpans: [],
  otherSpans: [],
  reconnectCount: 0,
  compactionCount: 0,
  usageTrend: [],
};

function event(i: number): AmspRecord {
  const k = Math.floor(i / PER_ROUND);
  return i % PER_ROUND === 0
    ? {
        timestamp: iso(k * 60_000),
        type: "model_msg",
        payload: { type: "text", role: "user", text: `Question ${k + 1}` },
      }
    : {
        timestamp: iso(k * 60_000 + 5_000),
        type: "model_msg",
        payload: { type: "text", role: "assistant", text: "Done." },
      };
}

const navButton = (): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>('[data-slot="nav-button"]')!;
const navRow = (k: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-round-item="${k}"]`);
const roundRow = (k: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-round="${k}"]`);
const toggleOf = (k: number): HTMLElement | null =>
  roundRow(k)?.querySelector<HTMLElement>("[data-round-toggle]") ?? null;

/** A key press on `target`, by default what holds focus. */
async function press(key: string, target: Element | null = document.activeElement): Promise<void> {
  if (target === null) throw new Error("nothing has focus");
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

/** Lets a frame pass: what the list's focus and the scroll measurement wait for. */
async function nextFrame(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

async function openList(): Promise<void> {
  await click(navButton());
  await nextFrame();
}

/** Places an element at a viewport `top` with a `height`, as layout would. */
function place(el: Element, top: number, height: number): void {
  el.getBoundingClientRect = () => ({
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 400,
    width: 400,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
}

describe("the round navigator", () => {
  beforeEach(async () => {
    // jsdom has no `matchMedia`; the theme asks it for the system's light or dark.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    stubFetch((req) => {
      if (req.path.endsWith("/analysis")) return json(ANALYSIS);
      const offset = Number(req.query.get("offset"));
      const limit = Number(req.query.get("limit"));
      const total = ROUNDS * PER_ROUND;
      const events = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, j) =>
        event(offset + j),
      );
      return json({ events, offset, limit, total });
    });
    await mount(
      h(
        ThemeProvider,
        null,
        h(
          "div",
          { "data-scroll-box": "" },
          h(TraceFileView, {
            projectId: "p",
            agentId: "a",
            sessionId: "s",
            index: 1,
            running: false,
            reloadSignal: 0,
            highlight: null,
            onHighlight: () => {},
          }),
        ),
      ),
    );
    await run(() => socketWorld.emit("/history?fill=only&file=1&agent=a", "filled", {}));
    await waitFor(() => document.querySelector('[data-slot="nav-button"]') !== null);
  });
  afterEach(async () => {
    await unmountAll();
    socketWorld.reset();
  });

  it("names the round in view, and opens on every round with that one selected", async () => {
    expect(navButton().textContent).toContain(S.traces.task(60));
    expect(navRow(0)).toBeNull();

    await openList();

    expect(document.querySelectorAll("[data-round-item]")).toHaveLength(ROUNDS);
    expect(navButton().getAttribute("aria-expanded")).toBe("true");
    expect(navRow(59)?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(field(S.traces.jumpToRound));
  });

  it("a row for a round not drawn closes the list, draws and opens the round, and focuses its head", async () => {
    expect(roundRow(2)).toBeNull();
    await openList();

    await click(navRow(2)!);

    expect(navRow(2)).toBeNull();
    expect(toggleOf(2)?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggleOf(2));
    expect(navButton().textContent).toContain(S.traces.task(3));
  });

  it("Escape closes the list and hands focus back to the button", async () => {
    // A browser asks an element for its animations before it takes a closed list away; jsdom has no such call.
    const host: { getAnimations?: unknown } = Element.prototype;
    host.getAnimations = () => [];
    onTestFinished(() => void delete host.getAnimations);
    await openList();

    await press("Escape");
    await nextFrame();

    expect(navRow(59)).toBeNull();
    expect(document.activeElement).toBe(navButton());
  });

  // The list's keyboard (the highlight, ArrowDown, Enter on the highlighted round) is the kit's
  // Combobox, which highlights from layout jsdom does not have: these cases check what the field
  // keeps, and a pick is checked by a click above.
  it("digits keep the rounds numbered from them, the round itself first", async () => {
    await openList();
    await type(field(S.traces.jumpToRound), "1");
    await nextFrame();
    const shown = [...document.querySelectorAll<HTMLElement>("[data-round-item]")].map((el) =>
      Number(el.dataset.roundItem),
    );
    expect(shown).toEqual([0, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it("words keep the rounds whose prompt holds them", async () => {
    await openList();
    await type(field(S.traces.jumpToRound), "question 42");
    await nextFrame();
    const shown = [...document.querySelectorAll<HTMLElement>("[data-round-item]")].map((el) =>
      Number(el.dataset.roundItem),
    );
    expect(shown).toEqual([41]);
  });

  it("a number past the last round matches nothing, and Enter then jumps nowhere", async () => {
    await openList();
    const box = field(S.traces.jumpToRound) as HTMLInputElement;
    const drawn = () => document.querySelectorAll("[data-round]").length;
    const before = drawn();

    await type(box, "999");
    await nextFrame();
    expect(document.querySelector("[data-round-item]")).toBeNull();
    expect(document.body.textContent).toContain(S.traces.noRoundMatch);
    await press("Enter", box);
    await nextFrame();
    expect(drawn()).toBe(before);
    expect(navButton().textContent).toContain(S.traces.task(60));
  });

  it("no row names a thinking level, not even where the round switched it", async () => {
    await openList();
    const names = Object.values(S.chat.thinkingLevelNames);

    for (const k of [0, 1, 2]) {
      const text = navRow(k)?.textContent ?? "";
      expect(text).not.toContain("→");
      for (const name of names) expect(text).not.toContain(name);
    }
  });

  /**
   * Lays the drawn rounds out as collapsed 30px rows under a toolbar ending at 40 — round 19
   * mostly behind it, round 20 the first wholly under it — in an 800px box.
   */
  function layoutPanel(): HTMLElement {
    place(document.querySelector('[data-slot="toolbar"]')!, 0, 40);
    const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-round]"));
    const roundIds = rows.map((row) => Number(row.dataset.round));
    expect(roundIds).toEqual(Array.from({ length: ROUNDS - 10 }, (_, i) => 10 + i));
    for (const row of rows) {
      const top = 44 + (Number(row.dataset.round) - 20) * 30;
      place(row, top, 30);
      place(row.querySelector('[data-slot="head"]')!, top, 30);
    }
    const box = document.querySelector<HTMLElement>("[data-scroll-box]")!;
    place(box, 0, 800);
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: 3000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 800 });
    return box;
  }

  async function scrollTo(box: HTMLElement, scrollTop: number): Promise<void> {
    Object.defineProperty(box, "scrollTop", { configurable: true, value: scrollTop });
    await act(async () => {
      box.dispatchEvent(new Event("scroll"));
    });
    await nextFrame();
  }

  it("as the panel scrolls, the button follows the first round fully under the toolbar", async () => {
    await scrollTo(layoutPanel(), 1000);
    expect(navButton().textContent).toContain(S.traces.task(21));
  });

  it("scrolled to the end, the button names the last round drawn", async () => {
    const box = layoutPanel();
    await scrollTo(box, 1000);
    // The same heads, the box now at its end: the last rounds can climb no further.
    await scrollTo(box, 2200);
    expect(navButton().textContent).toContain(S.traces.task(60));
  });
});
