/**
 * The streaming reveal behind AssistantText (components/chat/assistant-text/): the theme's stream
 * tokens (stream-style.ts), the pacing (stream-reveal.ts) and the hook that drives it
 * (use-stream-reveal.ts).
 *
 * The pacing is a pure function of an explicit clock, so these tests drive the clock
 * themselves, frame by frame, the way use-stream-reveal.ts does from requestAnimationFrame:
 * typewriter by character, fade by word, the 1.5 s backlog cap, finishing at the rate after the
 * stream ends, and `instant` (Primer, no tokens, reduced motion) showing the text whole; and
 * under `fade`, the runs each new stretch makes while the theme fades it in. The hook's frame
 * loop and the runs on screen are the Web App's stream-arrival.test.ts, in a live DOM.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STREAM_STYLE,
  effectiveReveal,
  nextStreamStyle,
  readStreamStyle,
} from "../src/components/chat/assistant-text/stream-style";
import type { StreamReveal } from "../src/tokens";
import {
  LeftMidway,
  MAX_ARRIVALS,
  REVEAL_MAX_LAG_MS,
  noteArrival,
  receiveText,
  revealCut,
  revealFrameMs,
  startReveal,
  stepReveal,
  visibleLength,
} from "../src/components/chat/assistant-text/stream-reveal";
import type { RevealState } from "../src/components/chat/assistant-text/stream-reveal";

const FRAME = 16;

const reader = (tokens: Record<string, string>) => (name: string) => tokens[name] ?? "";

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

interface Chunk {
  at: number;
  text: string;
}

/**
 * Plays a stream frame by frame: each chunk is received at its own time, the stream closes at
 * `closeAt`, and every frame records the visible length and the text received so far.
 */
function play(opts: {
  chunks: readonly Chunk[];
  closeAt: number;
  until: number;
  rate: number;
  mode: StreamReveal;
}): { t: number; shown: number; received: number }[] {
  let state = startReveal("", 0, { streaming: true, rate: opts.rate });
  let received = "";
  let next = 0;
  const frames: { t: number; shown: number; received: number }[] = [];
  for (let t = FRAME; t <= opts.until; t += FRAME) {
    while (next < opts.chunks.length && opts.chunks[next]!.at <= t) {
      const chunk = opts.chunks[next++]!;
      received += chunk.text;
      state = receiveText(state, received, Math.max(chunk.at, state.at));
    }
    state = stepReveal(state, t, opts.rate);
    const streaming = t < opts.closeAt;
    const shown = visibleLength(state, opts.mode, streaming, t);
    frames.push({ t, shown, received: received.length });
  }
  return frames;
}

describe("readStreamStyle", () => {
  it("reads the two tokens a theme defines", () => {
    expect(
      readStreamStyle(
        reader({ "--ui-stream-reveal": " typewriter", "--ui-stream-rate": " 90" }),
        null,
      ),
    ).toEqual({ reveal: "typewriter", rate: 90, fadeMs: 0, reducedMotion: false });
    expect(
      readStreamStyle(reader({ "--ui-stream-reveal": "fade", "--ui-stream-rate": "220" }), null),
    ).toMatchObject({ reveal: "fade", rate: 220 });
  });

  it("reads a missing, unknown or unusable token as instant with no pace", () => {
    expect(readStreamStyle(reader({}), null)).toEqual(DEFAULT_STREAM_STYLE);
    expect(
      readStreamStyle(reader({ "--ui-stream-reveal": "wiggle", "--ui-stream-rate": "x" }), null),
    ).toEqual(DEFAULT_STREAM_STYLE);
    expect(readStreamStyle(reader({ "--ui-stream-rate": "-5" }), null).rate).toBe(0);
  });

  it("reads how long a fade's runs take from the reveal duration", () => {
    const fadeMs = (value: string) => readStreamStyle(reader({ "--ui-dur-reveal": value }), null);
    expect(fadeMs(" 360ms").fadeMs).toBe(360);
    expect(fadeMs("0.36s").fadeMs).toBe(360);
    // No duration, or none worth fading over: the runs are not kept apart.
    expect(fadeMs("0ms").fadeMs).toBe(0);
    expect(fadeMs("soft").fadeMs).toBe(0);
    // A typo of a duration is held to a fade a reader would still wait through.
    expect(fadeMs("36s").fadeMs).toBe(2000);
  });

  it("carries the root's reduced-motion switch", () => {
    expect(readStreamStyle(reader({}), "reduced").reducedMotion).toBe(true);
    expect(readStreamStyle(reader({}), "full").reducedMotion).toBe(false);
  });

  it("hands out the same record while nothing it reads changed", () => {
    const first = readStreamStyle(reader({ "--ui-stream-reveal": "fade" }), null);
    const again = readStreamStyle(reader({ "--ui-stream-reveal": "fade" }), null);
    expect(nextStreamStyle(first, again)).toBe(first);
    const changed = readStreamStyle(reader({ "--ui-stream-reveal": "typewriter" }), null);
    expect(nextStreamStyle(first, changed)).toBe(changed);
  });
});

describe("effectiveReveal", () => {
  const typewriter = { reveal: "typewriter", rate: 90, fadeMs: 0, reducedMotion: false } as const;

  it("paces in the theme's mode when it has a rate", () => {
    expect(effectiveReveal(typewriter, false)).toBe("typewriter");
    expect(effectiveReveal({ ...typewriter, reveal: "fade", rate: 220 }, false)).toBe("fade");
  });

  it("is instant with no rate, and under reduced motion by either signal", () => {
    expect(effectiveReveal({ ...typewriter, rate: 0 }, false)).toBe("instant");
    expect(effectiveReveal({ ...typewriter, reducedMotion: true }, false)).toBe("instant");
    expect(effectiveReveal(typewriter, true)).toBe("instant");
    expect(effectiveReveal(DEFAULT_STREAM_STYLE, false)).toBe("instant");
  });
});

describe("the paced reveal", () => {
  it("types character by character at the rate", () => {
    const s = opened("Hello world", 100);
    const early = showAt(s, 50, 100, "typewriter");
    expect(early.shown).toBe("Hello");
    expect(showAt(early.state, 80, 100, "typewriter").shown).toBe("Hello wo");
  });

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

  it("treats every CJK character as a word of its own", () => {
    expect(showAt(opened("你好世界", 100), 20, 100, "fade").shown).toBe("你好");
  });

  it("shows the text whole when instant", () => {
    const s = opened("Hello world", 100);
    expect(visibleLength(s, "instant", true, 0)).toBe(11);
    // No rate: nothing to pace with, so the reply starts, and stays, whole.
    const unpaced = startReveal("Hello", 0, { streaming: true, rate: 0 });
    expect(visibleLength(unpaced, "fade", true, 0)).toBe(5);
  });

  it("returns the whole text under reduced motion, whatever the theme asks for", () => {
    const frost = { reveal: "fade", rate: 220, fadeMs: 360, reducedMotion: false } as const;
    const s = opened("Hello world", frost.rate);
    // The operating system's preference, then the root's switch.
    expect(visibleLength(s, effectiveReveal(frost, true), true, 0)).toBe(11);
    const switched = effectiveReveal({ ...frost, reducedMotion: true }, false);
    expect(visibleLength(s, switched, true, 0)).toBe(11);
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

  it("never trails a fast stream by more than the cap, and eases along without jumps", () => {
    const chunk = "lorem ipsum dolor sit amet ok "; // 30 characters, every 100 ms: 300 a second
    const chunks = Array.from({ length: 50 }, (_, i) => ({ at: i * 100, text: chunk }));
    const frames = play({ chunks, closeAt: 5000, until: 8000, rate: 50, mode: "typewriter" });
    const arrivedBy = (time: number) =>
      time < 0 ? 0 : Math.min(1500, (Math.floor(time / 100) + 1) * chunk.length);
    let previous = 0;
    for (const f of frames) {
      expect(f.shown).toBeGreaterThanOrEqual(arrivedBy(f.t - REVEAL_MAX_LAG_MS));
      expect(f.shown).toBeLessThanOrEqual(f.received);
      expect(f.shown - previous).toBeLessThanOrEqual(12);
      previous = f.shown;
    }
    // Still revealing after the stream closed, and done once the last deadline passed.
    expect(frames.find((f) => f.t === 5008)!.shown).toBeLessThan(1500);
    expect(frames.find((f) => f.t === 6400)!.shown).toBe(1500);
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

  it("does not count time spent caught up as reveal time", () => {
    const caughtUp = showAt(opened("Hello", 100), 1000, 100, "typewriter").state;
    const s = receiveText(caughtUp, "Hello world", 10_000);
    expect(showAt(s, 10_016, 100, "typewriter").shown).toBe("Hello ");
  });

  it("falls back to the shared prefix when the text is replaced", () => {
    const shown = showAt(opened("Hello world", 100), 2000, 100, "typewriter", false).state;
    const replaced = receiveText(shown, "Hello there!", 2000);
    expect(replaced.cursor).toBe(6);
    expect(showAt(replaced, 2030, 100, "typewriter").shown).toBe("Hello the");
  });

  it("starts a reply that mounts mid-stream whole, and a settled one too", () => {
    const text = "a".repeat(1000);
    expect(startReveal(text, 0, { streaming: true, rate: 100 }).cursor).toBe(1000);
    expect(startReveal(text, 0, { streaming: false, rate: 100 }).cursor).toBe(1000);
    expect(startReveal("", 0, { streaming: true, rate: 100 }).cursor).toBe(0);
  });

  it("shows a reply that comes back with all that was written meanwhile, and paces the rest", () => {
    const left = new LeftMidway();
    const read = "word ".repeat(40);
    left.leave(read);
    left.leave("word ");
    const text = `${read}and more`;
    expect(left.seen(text)).toBe(200);
    expect(left.seen("Another reply")).toBe(0);
    let s = startReveal(text, 0, { streaming: true, rate: 100 }, left.seen(text) > 0);
    // The last word may still grow: it waits for the next delta, as at any live edge.
    expect(visibleLength(s, "fade", true, 0)).toBe(`${read}and `.length);
    s = receiveText(s, `${text} than ever before`, 500);
    s = stepReveal(s, 600, 100);
    expect(visibleLength(s, "fade", true, 600)).toBe(`${text} than `.length);
  });

  it("forgets the streams left longest ago", () => {
    const left = new LeftMidway();
    for (let n = 1; n <= 40; n += 1) left.leave(`reply ${n}.`);
    expect(left.seen("reply 1. goes on")).toBe(0);
    expect(left.seen("reply 40. goes on")).toBe(9);
  });

  it("reveals a new reply whose first delta was large from its start, within the lag cap", () => {
    // 250 characters at 100 a second: under two backlogs, so nothing of it shows at once.
    let s = startReveal("abcd ".repeat(50), 0, { streaming: true, rate: 100 });
    expect(visibleLength(s, "fade", true, 0)).toBe(0);
    s = stepReveal(s, REVEAL_MAX_LAG_MS, 100);
    expect(visibleLength(s, "fade", true, REVEAL_MAX_LAG_MS)).toBe(250);
  });

  it("hands React fewer prefixes as the reply grows", () => {
    expect(revealFrameMs(0)).toBe(33);
    expect(revealFrameMs(6000)).toBe(60);
    expect(revealFrameMs(50_000)).toBe(120);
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

  it("drops runs over text that was taken back", () => {
    const runs = noteArrival(noteArrival([], 0, 0, 360), 20, 40, 360);
    expect(noteArrival(runs, 10, 80, 360)).toEqual([
      { start: 0, at: 0 },
      { start: 10, at: 80 },
    ]);
  });

  it("keeps a bounded number of runs however fast the prefixes come", () => {
    let runs = noteArrival([], 0, 0, 360);
    for (let i = 1; i <= 100; i++) runs = noteArrival(runs, i * 5, i, 360);
    expect(runs).toHaveLength(MAX_ARRIVALS);
    // The newest are the ones kept, the latest last.
    expect(runs[runs.length - 1]).toEqual({ start: 500, at: 100 });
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

  it("holds a heading's marks, a quote's and a table's rule until text follows", () => {
    expect(cut("## Setup", "#")).toBe("");
    expect(cut("## Setup", "## ")).toBe("");
    expect(cut("## Setup", "## S")).toBe("## S");
    expect(cut("> quoted", "> ")).toBe("");
    const table = "| a | b |\n|---|---|\n| x | y |";
    expect(cut(table, "| a | b |\n|---|-")).toBe("| a | b |\n");
    expect(cut(table, "| a | b |\n|---|---|\n| x")).toBe("| a | b |\n|---|---|\n| x");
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

  it("leaves plain text where the cursor is", () => {
    expect(cut("plain words here", "plain wo")).toBe("plain wo");
  });
});
