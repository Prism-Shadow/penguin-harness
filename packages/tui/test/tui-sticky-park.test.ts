import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FullscreenLayout } from "../src/screen/layout.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = true;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.onInput = undefined;
    this.onResize = undefined;
  }

  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  clearWrites(): void {
    this.writes = [];
  }

  renderedFrameLines(): string[] {
    return fullscreenRows(this.writes.join("")).map((line) => stripTerminalSequences(line));
  }
}

function createTranscript(items: readonly TranscriptItem[]): TranscriptView {
  const view = new TranscriptView(null, {
    theme: createScreenTheme(false),
    copy: getScreenCopy("en"),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 200,
    maxStoredToolLines: 1000,
  });
  view.setItems(items);
  return view;
}

const activeLayouts: FullscreenLayout[] = [];

function trackLayout(layout: FullscreenLayout): FullscreenLayout {
  activeLayouts.push(layout);
  return layout;
}

afterEach(() => {
  while (activeLayouts.length > 0) {
    activeLayouts.pop()!.stop({ preserveScreen: true });
  }
});

describe("TUI sticky prompt parked suppression across appends", () => {
  it("keeps parked 30x9 frame unchanged when appending after Ctrl+Shift+F b4 Esc, and releases on scroll, resize, or session change", () => {
    const baseItems: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "first question" },
      { id: "a1", kind: "assistant", text: "a1\na2\na3\na4" },
      { id: "u2", kind: "user", text: "second question" },
      { id: "a2", kind: "assistant", text: "b1\nb2\nb3\nb4" },
    ];
    const term = new FakeTerminal(30, 9);
    const transcript = createTranscript(baseItems);
    const layout = trackLayout(new FullscreenLayout(term, false));
    layout.addChild(transcript);
    layout.start();

    const capture = () => {
      term.clearWrites();
      layout.renderNow(true);
      return term.renderedFrameLines();
    };

    const followingFrame = capture();
    expect(layout.viewportTop).toBe(5);
    expect(followingFrame[0]!.trim()).toBe("a4");

    // Ctrl+Shift+F -> "b4" -> Esc parks at scrollTop=5 with sticky suppressed.
    term.send("\x1b[102;6u");
    term.send("b");
    term.send("4");
    layout.renderNow(true);
    term.send("\x1b");
    const parkedFrame = capture();
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(5);
    expect(parkedFrame).toEqual(followingFrame);

    // Appending a new assistant message below must not pop in "› first question" or shift content.
    transcript.upsertItem({ id: "a3", kind: "assistant", text: "c1\nc2" });
    const afterAppendFrame = capture();
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(5);
    expect(afterAppendFrame).toEqual(parkedFrame);
    expect(afterAppendFrame[0]!.trim()).toBe("a4");
    expect(afterAppendFrame.some((line) => line.includes("first question"))).toBe(false);
    expect(afterAppendFrame.some((line) => line.includes("c1"))).toBe(false);

    // Explicit scroll releases suppression cleanly.
    term.send("\x1b[<64;1;1M");
    const scrolledUpFrame = capture();
    expect(layout.viewportTop).toBeLessThan(5);
    expect(scrolledUpFrame[0]).toContain("first question");

    // Re-park at end on fresh base items, append, then verify resize releases suppression.
    transcript.setItems(baseItems);
    layout.resetHistoryView();
    capture();
    term.send("\x1b[102;6u");
    term.send("b");
    term.send("4");
    layout.renderNow(true);
    term.send("\x1b");
    expect(capture()).toEqual(followingFrame);

    transcript.upsertItem({ id: "a3", kind: "assistant", text: "c1\nc2" });
    expect(capture()).toEqual(followingFrame);

    term.resize(32, 9);
    const afterResizeFrame = capture();
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(5);
    expect(afterResizeFrame[0]).toContain("first question");

    // Session replacement (unrelated items) also releases suppression.
    term.resize(30, 9);
    transcript.setItems(baseItems);
    layout.resetHistoryView();
    capture();
    term.send("\x1b[102;6u");
    term.send("b");
    term.send("4");
    layout.renderNow(true);
    term.send("\x1b");
    expect(capture()).toEqual(followingFrame);

    transcript.setItems([
      { id: "s2-u1", kind: "user", text: "new session prompt" },
      {
        id: "s2-a1",
        kind: "assistant",
        text: Array.from({ length: 14 }, (_, i) => `s2-line-${i + 1}`).join("\n"),
      },
    ]);
    const newSessionFrame = capture();
    expect(newSessionFrame[0]).toContain("new session prompt");
  });

  it("keeps clamped 48x16->120x16 parked frame unchanged without popping in MSG37 when appending MSG46", () => {
    const items: TranscriptItem[] = Array.from({ length: 45 }, (_, i) => ({
      id: `m-${i + 1}`,
      kind: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      text: `MSG${String(i + 1).padStart(2, "0")} ${"reflow-check ".repeat(7).trim()}`,
    }));
    const term = new FakeTerminal(48, 16);
    const transcript = createTranscript(items);
    const layout = trackLayout(new FullscreenLayout(term, false));
    layout.addChild(transcript);
    layout.start();

    const capture = () => {
      term.clearWrites();
      layout.renderNow(true);
      return term.renderedFrameLines();
    };

    capture();
    term.send("\x1b[5~"); // PageUp at 48x16
    capture();
    expect(layout.isFollowingOutput).toBe(false);

    // Widen to 120x16: clamps desiredTop to maxScrollOff=74 with sticky suppressed (row 0 is MSG38).
    term.resize(120, 16);
    const widenedFrame = capture();
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(74);
    expect(widenedFrame[0]).toContain("MSG38");
    expect(widenedFrame[0]).not.toContain("MSG37");

    // Appending MSG46 keeps top=74 and identical frame without popping in "› MSG37".
    transcript.upsertItem({ id: "m-46", kind: "assistant", text: "MSG46 appended while reading" });
    const afterAppendFrame = capture();
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(74);
    expect(afterAppendFrame).toEqual(widenedFrame);
    expect(afterAppendFrame.some((line) => line.includes("MSG46"))).toBe(false);

    // Explicit scroll up releases suppression and shows sticky prompt cleanly.
    term.send("\x1b[<64;1;1M");
    const scrolledFrame = capture();
    expect(layout.viewportTop).toBeLessThan(74);
    expect(scrolledFrame[0]).toContain("›");
  });
});
