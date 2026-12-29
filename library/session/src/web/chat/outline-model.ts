/**
 * A conversation's exchanges: a question with the start of its answer. One begins at a prompt and
 * takes in every reply up to the next one; a prompt's text and its images are one question. What a
 * machine wrote begins none (a hand-off, a goal's later rounds), but a schedule's prompt does. A
 * steer neither begins nor ends one.
 */
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { parseUserMessageBody } from "./user-message-body";

export interface OutlineEntry {
  /** Stream item id of the turn's opening user message — the [data-outline-anchor] jump target. */
  anchorId: number;
  /** The user's question (protocol-stripped, trimmed); "" for an image/attachment-only prompt. */
  question: string;
  /** Plain accumulated assistant reply (capped — a preview source, not a transcript); "" while nothing arrived. */
  answer: string;
}

/** Answer accumulation cap: enough for any preview length while keeping rebuilds O(entries) cheap. */
const ANSWER_CAP = 500;

/** With fewer turns an index is of no use. */
export const OUTLINE_MIN_TURNS = 5;

/**
 * `turnOffset` is the number of turns before the loaded part, which the server counts by the same
 * rule. Only these two helpers add it.
 */

/** Global 1-based turn number of loaded entry `index` (its position in the loaded entries array). */
export function globalTurnNumber(turnOffset: number, index: number): number {
  return turnOffset + index + 1;
}

/** Whether the outline earns its place: the gate counts the WHOLE conversation — unloaded earlier turns included — never just the loaded window. */
export function outlineVisible(turnOffset: number, loadedCount: number): boolean {
  return turnOffset + loadedCount >= OUTLINE_MIN_TURNS;
}

/** Rail window half-widths: at most this many ticks render before/after the active one. */
export const OUTLINE_WINDOW_BEFORE = 20;
export const OUTLINE_WINDOW_AFTER = 20;

/**
 * The ticks the rail draws: a window around the active entry, moved and never made smaller at the
 * ends. With none active it stands at the end. `end` is exclusive.
 */
export function windowOutline(
  entryCount: number,
  activeIndex: number | null,
  before: number = OUTLINE_WINDOW_BEFORE,
  after: number = OUTLINE_WINDOW_AFTER,
): { start: number; end: number } {
  const size = before + 1 + after;
  if (entryCount <= size) return { start: 0, end: entryCount };
  if (activeIndex === null || activeIndex < 0 || activeIndex >= entryCount) {
    return { start: entryCount - size, end: entryCount };
  }
  const start = Math.min(Math.max(0, activeIndex - before), entryCount - size);
  return { start, end: start + size };
}

/** Tick pitch bounds (px): compress toward MIN as the window outgrows the rail, never past hoverability. */
export const TICK_PITCH_MAX = 12;
export const TICK_PITCH_MIN = 5;

/** Vertical allowance (px) the tick stack keeps free inside the rail: the edge dots plus breathing room. */
const RAIL_STACK_ALLOWANCE = 48;

/** Tick pitch (px) for `count` ticks in a `height`-px rail: MAX, compressed toward MIN as the stack outgrows it. */
export function railTickPitch(height: number, count: number): number {
  return Math.max(
    TICK_PITCH_MIN,
    Math.min(TICK_PITCH_MAX, Math.floor((height - RAIL_STACK_ALLOWANCE) / Math.max(1, count))),
  );
}

/** How many ticks to each side fit the rail's height, at the smallest pitch. */
export function railWindowHalf(height: number): number {
  const fits = Math.floor((height - RAIL_STACK_ALLOWANCE) / TICK_PITCH_MIN);
  return Math.min(OUTLINE_WINDOW_BEFORE, Math.max(0, Math.floor((fits - 1) / 2)));
}

export function buildOutline(items: readonly ChatItem[]): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  let current: OutlineEntry | null = null;
  let lastWasUser = false;
  for (const item of items) {
    if (item.kind === "user_text" || item.kind === "user_image") {
      let body = "";
      if (item.kind === "user_text") {
        const parsed = parseUserMessageBody(item.text);
        // It is no question, but it parts two of them: a prompt after it begins its own. The notice
        // of a background task keeps its turn.
        if (!parsed || (item.sender === "harness" && !parsed.backgroundDone)) {
          lastWasUser = false;
          continue;
        }
        body = parsed.body;
      }
      if (lastWasUser && current) {
        // Same prompt, next fragment: only adopt a question if the entry has none yet
        // (text after images), never overwrite one.
        if (current.question === "" && body !== "") current.question = body;
      } else {
        current = { anchorId: item.id, question: body, answer: "" };
        out.push(current);
      }
      lastWasUser = true;
      continue;
    }
    lastWasUser = false;
    if (item.kind === "assistant_text" && current && current.answer.length < ANSWER_CAP) {
      const text = item.text.trim();
      if (text !== "") {
        current.answer = (current.answer === "" ? text : `${current.answer} ${text}`).slice(
          0,
          ANSWER_CAP,
        );
      }
    }
  }
  return out;
}

/** Markdown as one short plain line, for a preview. */
export function previewText(md: string, max: number): string {
  let text = md
    .replace(/```[^\n]*/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > max) text = `${text.slice(0, max).trimEnd()}…`;
  return text;
}
