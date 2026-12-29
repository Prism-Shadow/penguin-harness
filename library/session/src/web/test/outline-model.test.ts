/**
 * outline-model.ts unit tests: turn segmentation into outline entries (merge of adjacent
 * user items, banner/goal-round handling, answer accumulation), the plain-text preview
 * reduction, and the tick rail's sliding-window bounds.
 */
import { describe, expect, it } from "vitest";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { handoffMessage } from "@prismshadow/penguin-library-session/web/chat/agent-handoff";
import { buildScheduledMessage } from "@prismshadow/amsp/markers";
import {
  OUTLINE_WINDOW_AFTER,
  OUTLINE_WINDOW_BEFORE,
  buildOutline,
  globalTurnNumber,
  railTickPitch,
  railWindowHalf,
  windowOutline,
} from "@prismshadow/penguin-library-session/web/chat/outline-model";

let nextId = 0;
const user = (text: string): ChatItem => ({ kind: "user_text", id: nextId++, text });
// A harness-injected input (a goal round's protocol): opens no entry, separates user runs.
const harness = (text: string): ChatItem => ({
  kind: "user_text",
  id: nextId++,
  text,
  sender: "harness",
});
const steering = (text: string): ChatItem => ({ kind: "user_steering", id: nextId++, text });
const assistant = (text: string, streaming = false): ChatItem => ({
  kind: "assistant_text",
  id: nextId++,
  text,
  streaming,
});
const stats = (): ChatItem => ({
  kind: "task_stats",
  id: nextId++,
  stats: null,
  assistantText: "",
});

describe("buildOutline", () => {
  it("opens one entry per exchange and accumulates that turn's assistant text", () => {
    const items: ChatItem[] = [
      user("question A"),
      assistant("part one."),
      assistant("part two."),
      stats(),
      user("question B"),
      assistant("reply B"),
    ];
    const outline = buildOutline(items);
    expect(outline).toHaveLength(2);
    expect(outline[0]).toMatchObject({ question: "question A", answer: "part one. part two." });
    expect(outline[1]).toMatchObject({ question: "question B", answer: "reply B" });
    expect(outline[0]!.anchorId).toBe((items[0] as { id: number }).id);
  });

  it("banner-only texts open no entry but separate user runs; steering stays inside the turn", () => {
    const banner = handoffMessage({ agentId: "a", sessionId: "s", workspace: "/w" });
    const items: ChatItem[] = [
      user(banner),
      user("real question"),
      steering("mid-run note"),
      assistant("answer"),
    ];
    const outline = buildOutline(items);
    expect(outline).toHaveLength(1);
    expect(outline[0]).toMatchObject({ question: "real question", answer: "answer" });
  });

  it("keeps one entry per goal run (harness rounds merge into the objective) and includes scheduled turns", () => {
    const items: ChatItem[] = [
      user("do the thing"),
      harness("goal round 1 protocol"),
      assistant("round 1 reply"),
      harness("goal round 2 protocol"),
      assistant("round 2 reply"),
      user(buildScheduledMessage("nightly", "2026-08-01T00:00:00Z", "scheduled prompt")),
      assistant("scheduled reply"),
    ];
    const outline = buildOutline(items);
    expect(outline).toHaveLength(2);
    expect(outline[0]).toMatchObject({
      question: "do the thing",
      answer: "round 1 reply round 2 reply",
    });
    expect(outline[1]).toMatchObject({ question: "scheduled prompt", answer: "scheduled reply" });
  });
});

describe("windowOutline", () => {
  /** The default window size the components render at most (20 + active + 20). */
  const SIZE = OUTLINE_WINDOW_BEFORE + 1 + OUTLINE_WINDOW_AFTER;

  it("shifts (never shrinks) at both edges, keeping the full window", () => {
    // Near the start: still SIZE entries from index 0.
    expect(windowOutline(100, 0)).toEqual({ start: 0, end: SIZE });
    expect(windowOutline(100, OUTLINE_WINDOW_BEFORE)).toEqual({ start: 0, end: SIZE });
    expect(windowOutline(100, OUTLINE_WINDOW_BEFORE + 1)).toEqual({ start: 1, end: SIZE + 1 });
    // Near the end: the last SIZE entries (the active one included).
    expect(windowOutline(100, 99)).toEqual({ start: 100 - SIZE, end: 100 });
    expect(windowOutline(100, 99 - OUTLINE_WINDOW_AFTER)).toEqual({ start: 100 - SIZE, end: 100 });
    expect(windowOutline(100, 98 - OUTLINE_WINDOW_AFTER)).toEqual({ start: 99 - SIZE, end: 99 });
  });
});

describe("rail fit (pitch and height-adaptive window half-width)", () => {
  it("the windowed stack always fits inside the rail (the overlap-with-composer guard)", () => {
    for (let height = 60; height <= 1200; height += 7) {
      const count = 2 * railWindowHalf(height) + 1;
      // Ticks plus the two edge-dot marks (~36px worst case) stay within the rail.
      expect(count * railTickPitch(height, count) + 36).toBeLessThanOrEqual(height);
    }
  });
});

describe("windowed-history offset (globalTurnNumber / outlineVisible)", () => {
  it("numbers loaded entries globally: offset (unloaded earlier turns) + loaded index + 1", () => {
    // A conversation of 10 turns loaded from turn 8 on (server earlierTurns = 7): the
    // three loaded entries must read 第 8/9/10 轮 — the window never renumbers.
    const items: ChatItem[] = [
      user("q8"),
      assistant("a8"),
      stats(),
      user("q9"),
      assistant("a9"),
      stats(),
      user("q10"),
    ];
    const entries = buildOutline(items);
    expect(entries.map((_, i) => globalTurnNumber(7, i))).toEqual([8, 9, 10]);
    // Without an offset the numbering degenerates to the classic 1-based index.
    expect(globalTurnNumber(0, 0)).toBe(1);
  });
});
