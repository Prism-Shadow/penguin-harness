/**
 * The streaming reveal behind a reply (chat/stream/): the theme's stream
 * tokens (stream-style.ts), the pacing (stream-reveal.ts) and the hook that drives it
 * (use-stream-reveal.ts).
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_STREAM_STYLE, effectiveReveal } from "../chat/stream/stream-style";
import type { StreamReveal } from "@prismshadow/penguin-kit/themes";
import {
  REVEAL_MAX_LAG_MS,
  noteArrival,
  receiveText,
  revealCut,
  startReveal,
  stepReveal,
  visibleLength,
} from "../chat/stream/stream-reveal";
import type { RevealState } from "../chat/stream/stream-reveal";

const FRAME = 16;

/** A reply that opened empty at `t = 0` and has just received `text`. */
function opened(text: string, rate: number, at = 0): RevealState {
  return receiveText(startReveal("", 0, { streaming: true, rate }), text, at);
}

/** What shows at `t` after stepping frame by frame from the state's clock. */
function showAt(
  state: RevealState,
  t: number,
  rate: number,
  mode: StreamReveal,
  streaming = true,
): { state: RevealState; shown: string } {
  let s = state;
  for (let at = s.at + FRAME; at < t; at += FRAME) s = stepReveal(s, at, rate);
  s = stepReveal(s, t, rate);
  return { state: s, shown: s.text.slice(0, visibleLength(s, mode, streaming, t)) };
}

describe("effectiveReveal", () => {
  const typewriter = { reveal: "typewriter", rate: 90, fadeMs: 0, reducedMotion: false } as const;

  it("is instant with no rate, and under reduced motion by either signal", () => {
    expect(effectiveReveal({ ...typewriter, rate: 0 }, false)).toBe("instant");
    expect(effectiveReveal({ ...typewriter, reducedMotion: true }, false)).toBe("instant");
    expect(effectiveReveal(typewriter, true)).toBe("instant");
    expect(effectiveReveal(DEFAULT_STREAM_STYLE, false)).toBe("instant");
  });
});

describe("the paced reveal", () => {
  it("fades word by word at the same characters-per-second pace", () => {
    const s = opened("Hello world", 100);
    expect(showAt(s, 50, 100, "fade").shown).toBe("");
    const first = showAt(s, 60, 100, "fade");
    expect(first.shown).toBe("Hello ");
    // Caught up at the live edge: the partial last word waits for the next delta…
    const edge = showAt(first.state, 200, 100, "fade");
    expect(edge.shown).toBe("Hello ");
    // …and shows once the stream has ended, or once its arrival is past the deadline.
    expect(visibleLength(edge.state, "fade", false, 200)).toBe(11);
    expect(showAt(edge.state, REVEAL_MAX_LAG_MS, 100, "fade").shown).toBe("Hello world");
  });

  it("speeds up smoothly so a burst is on screen within the lag cap", () => {
    const text = "abc ".repeat(750); // 3,000 characters in one burst
    let s = opened(text, 10);
    let last = 0;
    let t = 0;
    let largest = 0;
    while (t < REVEAL_MAX_LAG_MS) {
      t += FRAME;
      s = stepReveal(s, t, 10);
      const shown = visibleLength(s, "typewriter", true, t);
      expect(shown).toBeGreaterThanOrEqual(last);
      largest = Math.max(largest, shown - last);
      last = shown;
      if (t === 752) expect(shown).toBeGreaterThan(1400); // halfway there at halfway through
    }
    expect(last).toBe(3000);
    // At 10 characters a second it would have shown 15; it got there in even frames instead.
    expect(largest).toBeLessThanOrEqual(40);
  });

  it("finishes the rest at the rate once the stream ends, without jumping to the end", () => {
    // 100 characters: few enough that the rate, not the lag cap, sets the pace.
    const text = "abcd ".repeat(20);
    const s = opened(text, 100);
    const half = showAt(s, 496, 100, "typewriter", false);
    expect(half.shown.length).toBeGreaterThanOrEqual(45);
    expect(half.shown.length).toBeLessThanOrEqual(55);
    expect(showAt(half.state, 1008, 100, "typewriter", false).shown).toBe(text);
  });

  it("falls back to the shared prefix when the text is replaced", () => {
    const shown = showAt(opened("Hello world", 100), 2000, 100, "typewriter", false).state;
    const replaced = receiveText(shown, "Hello there!", 2000);
    expect(replaced.cursor).toBe(6);
    expect(showAt(replaced, 2030, 100, "typewriter").shown).toBe("Hello the");
  });
});

describe("the runs a fade reveal leaves to fade in", () => {
  it("makes each new stretch a run of its own until it has faded, then lets it rejoin the text", () => {
    let runs = noteArrival([], 0, 100, 360);
    runs = noteArrival(runs, 12, 140, 360);
    runs = noteArrival(runs, 30, 300, 360);
    expect(runs).toEqual([
      { start: 0, at: 100 },
      { start: 12, at: 140 },
      { start: 30, at: 300 },
    ]);
    // 360 ms after the first, it has faded: the text it brought is plain again.
    expect(noteArrival(runs, 41, 460, 360)).toEqual([
      { start: 12, at: 140 },
      { start: 30, at: 300 },
      { start: 41, at: 460 },
    ]);
  });
});

describe("revealCut (half-typed Markdown)", () => {
  /** The text shown when the cursor has reached the end of `upTo`, a prefix of `text`. */
  const cut = (text: string, upTo: string) =>
    text.slice(0, revealCut(text, upTo.length, "typewriter"));

  it("holds a list mark until the item has text, so a paragraph never flips to a heading", () => {
    const text = "Steps:\n- install\n- run";
    expect(cut(text, "Steps:\n-")).toBe("Steps:\n");
    expect(cut(text, "Steps:\n- ")).toBe("Steps:\n");
    expect(cut(text, "Steps:\n- i")).toBe("Steps:\n- i");
    expect(cut("1. one\n2. two", "1. one\n2")).toBe("1. one\n");
  });

  it("opens a fence with its info string or first line, and closes it only when whole", () => {
    const text = "```ts\nconst a = 1;\n```\nafter";
    expect(cut(text, "``")).toBe("");
    expect(cut(text, "```")).toBe("");
    expect(cut(text, "```t")).toBe("```t");
    expect(cut(text, "```ts\nconst a = 1;\n``")).toBe("```ts\nconst a = 1;\n");
    expect(cut(text, "```ts\nconst a = 1;\n```\na")).toBe("```ts\nconst a = 1;\n```\na");
    const bare = "```\nx\n```";
    expect(cut(bare, "```\n")).toBe("```\n");
    expect(cut(bare, "```\nx")).toBe("```\nx");
  });

  it("never splits a run of marks or a surrogate pair", () => {
    expect(cut("a **b** c", "a *")).toBe("a **");
    expect(cut("use `x`", "use `")).toBe("use `");
    expect(cut("a😀b", "a\ud83d")).toBe("a😀");
  });
});
