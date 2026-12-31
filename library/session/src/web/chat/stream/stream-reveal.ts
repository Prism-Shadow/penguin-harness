/**
 * The pace at which a streaming reply comes on screen, as pure functions of the text and the clock
 * (use-stream-reveal.ts runs them once a frame). A cursor moves through the text at the theme's
 * rate, and what shows is cut where Markdown reads cleanly:
 *
 * - `typewriter` at the cursor, `fade` at the last word boundary before it;
 * - never inside a run of `*`, `_`, `~` or backticks, nor behind a line that is only block syntax
 *   so far: a lone `-` under a paragraph would make a heading of it for a frame.
 *
 * Text is on screen {@link REVEAL_MAX_LAG_MS} after it arrived at the latest: where the rate would
 * miss that, the cursor speeds up just enough.
 */
import type { StreamReveal } from "@prismshadow/penguin-kit/themes";
import type { RevealArrival } from "./stream-arrivals";

/** The most the reveal may trail the stream: text that arrived this long ago is on screen. */
export const REVEAL_MAX_LAG_MS = 1500;

/** One arrival not yet fully revealed: where it ends in the text and when it must be showing. */
export interface RevealDue {
  readonly end: number;
  readonly by: number;
}

export interface RevealState {
  /** The text received so far. */
  readonly text: string;
  /** The reveal cursor, in characters; fractional between frames. */
  readonly cursor: number;
  /** Arrivals the cursor has not passed yet, oldest first. */
  readonly due: readonly RevealDue[];
  /** When the latest arrival's deadline falls: until then the live edge may hold a partial word. */
  readonly settleBy: number;
  /** The clock at the last step, ms. */
  readonly at: number;
}

/** A reveal with nothing left to show: the whole text is on screen. */
export function settledReveal(text: string, now: number): RevealState {
  return { text, cursor: text.length, due: [], settleBy: now, at: now };
}

/**
 * A reply's reveal when it first renders. A new one is written out from its start, also when its
 * first delta was large. One with more than two backlogs of text (a reload), or that was `there`
 * before its view (a switch back), shows all it has: only what comes from then on is written out.
 */
export function startReveal(
  text: string,
  now: number,
  pace: { streaming: boolean; rate: number },
  there = false,
): RevealState {
  if (!pace.streaming || pace.rate <= 0) return settledReveal(text, now);
  const backlog = (pace.rate * REVEAL_MAX_LAG_MS) / 1000;
  const cursor = there || text.length > 2 * backlog ? text.length : 0;
  return {
    text,
    cursor,
    due: cursor < text.length ? [{ end: text.length, by: now + REVEAL_MAX_LAG_MS }] : [],
    settleBy: now + REVEAL_MAX_LAG_MS,
    at: now,
  };
}

/** How many streams left midway are remembered: more than can be on screen at once. */
const LEFT_MAX = 16;

/**
 * What was on screen of the streams whose view went away midway, for the view that brings one back.
 * They are told apart by their text alone, so whatever draws them keeps no key for it.
 */
export class LeftMidway {
  private texts: string[] = [];

  leave(shown: string): void {
    if (shown === "") return;
    this.texts = [...this.texts.filter((text) => text !== shown), shown].slice(-LEFT_MAX);
  }

  /** How much of the text a reader has had on screen: the longest one left that it goes on from. */
  seen(text: string): number {
    return Math.max(0, ...this.texts.filter((t) => beginsWith(text, t)).map((t) => t.length));
  }
}

/** Asked of the whole reply on every step: `startsWith` takes V8 twenty times as long. */
function beginsWith(text: string, start: string): boolean {
  return text.slice(0, start.length) === start;
}

/** The length of the prefix two strings share. */
function sharedPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/**
 * New text arrived. What extends the old text is due a deadline of its own. Text that replaced it
 * (the whole message, where the pieces differed) keeps what the two share and reveals the rest.
 */
export function receiveText(state: RevealState, text: string, now: number): RevealState {
  if (text === state.text) return state;
  const kept = beginsWith(text, state.text) ? state.text.length : sharedPrefix(state.text, text);
  const cursor = Math.min(state.cursor, kept);
  const due = state.due
    .map((d) => (d.end > kept ? { end: kept, by: d.by } : d))
    .filter((d) => d.end > cursor);
  const grew = text.length > kept;
  if (grew) due.push({ end: text.length, by: now + REVEAL_MAX_LAG_MS });
  return {
    text,
    cursor,
    due,
    settleBy: grew ? now + REVEAL_MAX_LAG_MS : state.settleBy,
    // One that had caught up stood still: that time is none in which text was revealed.
    at: state.cursor >= state.text.length ? now : state.at,
  };
}

/** Moves the cursor to `now` at `rate`, or as much faster as reaches each arrival's end in time. */
export function stepReveal(state: RevealState, now: number, rate: number): RevealState {
  const length = state.text.length;
  if (now <= state.at) return state;
  if (state.cursor >= length) return { ...state, due: [], at: now };
  const dt = now - state.at;
  let cursor = state.cursor + (rate * dt) / 1000;
  for (const d of state.due) {
    const left = d.by - state.at;
    const needed = left <= dt ? d.end : state.cursor + ((d.end - state.cursor) * dt) / left;
    if (needed > cursor) cursor = needed;
  }
  cursor = Math.min(cursor, length);
  return { ...state, cursor, due: state.due.filter((d) => d.end > cursor), at: now };
}

/** Rounding slack for the fractional cursor, far below one character. */
const CURSOR_EPSILON = 1e-6;
/** Whitespace, where a word ends. */
const SPACE = /\s/;
/** CJK ideographs, kana, Hangul, CJK and fullwidth punctuation: each one is a word for `fade`. */
const WIDE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]/;
/** How far back `fade` looks for a word boundary before giving up and cutting mid-token. */
const WORD_LOOKBACK = 48;
/** Characters whose runs mean something different by length (`*` / `**`, `` ` `` / ` ``` `). */
const RUN_MARKS = "*_~`";
/** A line of block syntax and nothing else yet: marks, a fence, a table's rule, a list's number. */
const SYNTAX_ONLY_LINE = /^[\s>*+\-#`~=_|:.)[\]\d]*$/;

/** Whether `fade` may cut the text at `p`: after whitespace, or beside a CJK character. */
function isWordBoundary(text: string, p: number): boolean {
  if (p <= 0) return true;
  const before = text[p - 1]!;
  if (SPACE.test(before) || WIDE.test(before)) return true;
  return p < text.length && WIDE.test(text[p]!);
}

/** Where to cut the text for a cursor at `n`; past `n` only to finish a run of marks. */
export function revealCut(text: string, n: number, mode: StreamReveal): number {
  const length = text.length;
  let p = Math.max(0, Math.min(length, Math.floor(n)));
  if (mode === "fade") {
    const floor = Math.max(0, p - WORD_LOOKBACK);
    let q = p;
    while (q > floor && !isWordBoundary(text, q)) q--;
    if (isWordBoundary(text, q)) p = q;
  }
  // Never between the two halves of a surrogate pair (an emoji would show as a broken glyph).
  if (p > 0 && p < length) {
    const code = text.charCodeAt(p - 1);
    if (code >= 0xd800 && code <= 0xdbff) p++;
  }
  // Never inside a run of marks: finish the run.
  if (p > 0 && p < length && text[p - 1] === text[p] && RUN_MARKS.includes(text[p]!)) {
    const mark = text[p];
    while (p < length && text[p] === mark) p++;
  }
  // Hold back a line that is block syntax only so far.
  const lineStart = p === 0 ? 0 : text.lastIndexOf("\n", p - 1) + 1;
  const line = text.slice(lineStart, p);
  if (line.trim() !== "" && SYNTAX_ONLY_LINE.test(line)) p = lineStart;
  return p;
}

/**
 * How many characters show at `now`. At the end of what has come, half a word or a lone list mark
 * waits for the next delta while the stream is open, until its deadline.
 */
export function visibleLength(
  state: RevealState,
  mode: StreamReveal,
  streaming: boolean,
  now: number,
): number {
  const length = state.text.length;
  if (mode === "instant") return length;
  const cursor = Math.min(length, state.cursor + CURSOR_EPSILON);
  if (cursor >= length && (!streaming || now >= state.settleBy)) return length;
  return revealCut(state.text, cursor, mode);
}

/**
 * How often a new prefix is handed to React, ms, by the length on screen. Each one parses the reply
 * again, so they get rarer as it grows: from 30 a second to the stream's own 8.
 */
export function revealFrameMs(length: number): number {
  return Math.min(120, Math.max(33, length / 100));
}

/** The most runs kept fading at once: about a dozen are ever live, this bounds an odd clock. */
export const MAX_ARRIVALS = 16;

/**
 * The live runs after the visible text grew from `from` characters at `now`. Those that have faded,
 * or lie in text that was taken back, join the text again.
 */
export function noteArrival(
  arrivals: readonly RevealArrival[],
  from: number,
  now: number,
  fadeMs: number,
): readonly RevealArrival[] {
  const live = arrivals.filter((arrival) => now - arrival.at < fadeMs && arrival.start < from);
  live.push({ start: from, at: now });
  return live.slice(-MAX_ARRIVALS);
}
