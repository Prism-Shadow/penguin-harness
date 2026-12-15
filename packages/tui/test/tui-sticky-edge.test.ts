import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FullscreenLayout } from "../src/screen/layout.js";
import * as sanitizeModule from "../src/screen/sanitize.js";
import {
  formatStickyPromptLine,
  MAX_STICKY_PREVIEW_CHARS,
  MIN_STICKY_WIDTH,
  resolveStickyPromptForViewport,
  resolveStickyViewportState,
  sanitizeStickyPromptPreview,
} from "../src/screen/sticky-prompt.js";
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

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

const activeLayouts: FullscreenLayout[] = [];

function trackLayout(layout: FullscreenLayout): FullscreenLayout {
  activeLayouts.push(layout);
  return layout;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (activeLayouts.length > 0) {
    activeLayouts.pop()!.stop({ preserveScreen: true });
  }
});

describe("TUI sticky prompt edge cases", () => {
  it("keeps following and parked layout identical at scrollTop=5 across Ctrl+Shift+F search b4 and Esc when H-1 crosses into next user", () => {
    const term = new FakeTerminal(30, 9);
    const transcript = createTranscript([
      { id: "u1", kind: "user", text: "first question" },
      { id: "a1", kind: "assistant", text: "a1\na2\na3\na4" },
      { id: "u2", kind: "user", text: "second question" },
      { id: "a2", kind: "assistant", text: "b1\nb2\nb3\nb4" },
    ]);
    const layout = trackLayout(new FullscreenLayout(term, false));
    layout.addChild(transcript);
    layout.start();

    term.clearWrites();
    layout.renderNow(true);
    const followingFrame = term.renderedFrameLines();

    // Verify exact repro geometry: 14 lines total in 30x9 viewport -> maxScrollOff=5, maxScrollOn=6.
    const index = transcript.getStickyPromptLayout(30);
    expect(index.totalRows).toBe(14);
    expect(layout.isFollowingOutput).toBe(true);
    expect(layout.viewportTop).toBe(5);
    expect(followingFrame).toHaveLength(9);
    expect(followingFrame[0]!.trim()).toBe("a4");
    expect(followingFrame.some((line) => line.includes("first question"))).toBe(false);
    expect(followingFrame.some((line) => line.includes("second question"))).toBe(true);
    expect(followingFrame.some((line) => line.trim() === "b4")).toBe(true);

    // Pure resolver agrees across following, parked at maxScrollOff (5), and parked at maxScrollOn (6).
    const stateFollowing = resolveStickyViewportState(index, 9, 5, true, 30);
    const stateParkedOff = resolveStickyViewportState(index, 9, 5, false, 30);
    const stateParkedOn = resolveStickyViewportState(index, 9, 6, false, 30);
    expect(stateFollowing).toEqual({ match: null, bodyHeight: 9, scrollTop: 5 });
    expect(stateParkedOff).toEqual(stateFollowing);
    expect(stateParkedOn).toEqual(stateFollowing);

    // Ctrl+Shift+F, search "b4", then Esc: scrollTop stays 5, follow becomes parked, zero sticky jump.
    term.send("\x1b[102;6u");
    term.send("b");
    term.send("4");
    layout.renderNow(true);
    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(5);

    term.send("\x1b");
    term.clearWrites();
    layout.renderNow(true);
    const parkedAfterEscFrame = term.renderedFrameLines();

    expect(layout.isFollowingOutput).toBe(false);
    expect(layout.viewportTop).toBe(5);
    expect(parkedAfterEscFrame).toEqual(followingFrame);
    expect(parkedAfterEscFrame.some((line) => line.includes("first question"))).toBe(false);

    // Scrolling up 1 row (scrollTop=4) shows first prompt cleanly; scrolling back down suppresses again.
    term.send("\x1b[<64;1;1M");
    layout.renderNow(true);
    expect(layout.viewportTop).toBeLessThan(5);
    term.clearWrites();
    layout.renderNow(true);
    expect(term.renderedFrameLines()[0]).toContain("first question");

    // Ctrl+End returns to following with the exact same baseline frame.
    term.send("\x1b[1;5F");
    term.clearWrites();
    layout.renderNow(true);
    expect(layout.isFollowingOutput).toBe(true);
    expect(layout.viewportTop).toBe(5);
    expect(term.renderedFrameLines()).toEqual(followingFrame);
  });

  it("hides sticky prompt whenever viewport width is below 16 (15 and 5 hide; 16 shows)", () => {
    expect(MIN_STICKY_WIDTH).toBe(16);

    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "alpha prompt" },
      {
        id: "a1",
        kind: "assistant",
        text: Array.from({ length: 12 }, (_, idx) => `row-${idx + 1}`).join("\n"),
      },
    ];
    const transcript = createTranscript(items);

    // Pure resolver checks at 16, 15, 5, and degenerate widths.
    const idx16 = transcript.getStickyPromptLayout(16);
    const idx15 = transcript.getStickyPromptLayout(15);
    const idx5 = transcript.getStickyPromptLayout(5);
    expect(resolveStickyPromptForViewport(idx16, 4, 6)).not.toBeNull();
    expect(resolveStickyPromptForViewport(idx15, 4, 6)).toBeNull();
    expect(resolveStickyPromptForViewport(idx5, 4, 6)).toBeNull();
    expect(resolveStickyViewportState(idx16, 8, 4, false).match).not.toBeNull();
    expect(resolveStickyViewportState(idx15, 8, 4, false)).toEqual({
      match: null,
      bodyHeight: 8,
      scrollTop: 4,
    });
    expect(resolveStickyViewportState(idx5, 8, 4, false)).toEqual({
      match: null,
      bodyHeight: 8,
      scrollTop: 4,
    });
    // Explicit viewportWidth < 16 also suppresses sticky even if index.width >= 16.
    expect(resolveStickyViewportState(idx16, 8, 4, false, 15).match).toBeNull();
    expect(resolveStickyViewportState(idx16, 8, 4, false, 5).match).toBeNull();

    // End-to-end FullscreenLayout at widths 16, 15, 5, and back to 16.
    const term = new FakeTerminal(16, 8);
    const layout = trackLayout(new FullscreenLayout(term, false));
    layout.addChild(transcript);
    layout.start();

    term.clearWrites();
    layout.renderNow(true);
    const frame16 = term.renderedFrameLines();
    expect(frame16).toHaveLength(8);
    expect(frame16[0]).toContain("alpha");
    for (const line of frame16) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(16);
    }

    term.resize(15, 8);
    term.clearWrites();
    layout.renderNow(true);
    const frame15 = term.renderedFrameLines();
    expect(frame15).toHaveLength(8);
    expect(frame15[0]).not.toContain("alpha");
    expect(frame15[0]).not.toContain("›");
    for (const line of frame15) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(15);
    }

    term.resize(5, 8);
    term.clearWrites();
    layout.renderNow(true);
    const frame5 = term.renderedFrameLines();
    expect(frame5).toHaveLength(8);
    expect(frame5[0]).not.toContain("›");
    for (const line of frame5) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(5);
    }

    term.resize(16, 8);
    term.clearWrites();
    layout.renderNow(true);
    const restored16 = term.renderedFrameLines();
    expect(restored16[0]).toContain("alpha");
  });

  it("bounds 1MB prompt previews to ~512 chars safely for CJK/emoji and avoids repeated sanitization or rendering work", () => {
    const theme = createScreenTheme(false);
    const copy = getScreenCopy("en");
    const sanitizeSpy = vi.spyOn(sanitizeModule, "sanitizeSingleLine");

    // 1MB ASCII + escape prompt via getPromptPreview (through TranscriptView) never passes 1MB to sanitizeSingleLine.
    const hugePrompt = `\u001b[31mhello\u001b[0m\n${"a".repeat(1_000_000)}`;
    const transcript = createTranscript([
      { id: "u1", kind: "user", text: hugePrompt },
      {
        id: "a1",
        kind: "assistant",
        text: Array.from({ length: 12 }, (_, idx) => `line-${idx + 1}`).join("\n"),
      },
    ]);
    const index = transcript.getStickyPromptLayout(40);
    const preview = index.prompts[0]!.previewText;
    expect(preview.length).toBeLessThanOrEqual(MAX_STICKY_PREVIEW_CHARS);
    expect(preview.startsWith("hello aaaa")).toBe(true);
    expect(preview).not.toContain("\u001b");

    // Verify sanitizeSingleLine never received anything near 1MB.
    expect(sanitizeSpy).toHaveBeenCalled();
    for (const [arg] of sanitizeSpy.mock.calls) {
      expect(arg.length).toBeLessThanOrEqual(4096);
    }

    // Calling formatStickyPromptLine with the already-sanitized preview skips sanitizeSingleLine completely.
    sanitizeSpy.mockClear();
    const formatted = formatStickyPromptLine(
      { turnId: "u1", promptIndex: 0, previewText: preview, steering: false },
      40,
      theme,
      copy,
    );
    expect(sanitizeSpy).not.toHaveBeenCalled();
    expect(visibleWidth(formatted)).toBeLessThanOrEqual(40);
    expect(stripTerminalSequences(formatted)).toContain("hello aaaa");

    // Direct call to formatStickyPromptLine with raw 1MB input also bounds before sanitizing.
    const rawHuge = `\u001b]0;spoof\u0007real\tprompt ${"b".repeat(1_000_000)}`;
    const directFormatted = formatStickyPromptLine(
      { turnId: "u-raw", promptIndex: 0, previewText: rawHuge, steering: false },
      40,
      theme,
      copy,
    );
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy.mock.calls[0]![0].length).toBeLessThanOrEqual(4096);
    expect(visibleWidth(directFormatted)).toBeLessThanOrEqual(40);
    expect(stripTerminalSequences(directFormatted)).toContain("real prompt bbb");
    expect(directFormatted).not.toContain("spoof");

    // Unterminated 1MB OSC escape is stripped without scanning the 1MB buffer.
    sanitizeSpy.mockClear();
    expect(sanitizeStickyPromptPreview(`\u001b]0;${"x".repeat(1_000_000)}`)).toBe("");
    expect(sanitizeSpy.mock.calls[0]![0].length).toBeLessThanOrEqual(4096);

    // CJK and emoji / ZWJ / flag / combining boundaries stay <= 512 with zero broken graphemes or lone surrogates.
    const cjkPreview = sanitizeStickyPromptPreview("你好世界".repeat(250_000));
    expect(cjkPreview.length).toBeLessThanOrEqual(MAX_STICKY_PREVIEW_CHARS);
    expect(cjkPreview.length).toBe(MAX_STICKY_PREVIEW_CHARS);
    expect(hasLoneSurrogate(cjkPreview)).toBe(false);

    const surrogateBoundary = sanitizeStickyPromptPreview(`a${"😀".repeat(400)}`);
    expect(surrogateBoundary.length).toBe(511);
    expect(hasLoneSurrogate(surrogateBoundary)).toBe(false);

    const zwjBoundary = sanitizeStickyPromptPreview(`${"a".repeat(508)}👨‍👩‍👧‍👦tail`);
    expect(zwjBoundary).toBe("a".repeat(508));
    expect(hasLoneSurrogate(zwjBoundary)).toBe(false);

    const flagBoundary = sanitizeStickyPromptPreview(`${"a".repeat(510)}🇨🇳tail`);
    expect(flagBoundary).toBe("a".repeat(510));
    expect(hasLoneSurrogate(flagBoundary)).toBe(false);

    const combiningBoundary = sanitizeStickyPromptPreview(`${"a".repeat(511)}e\u0301tail`);
    expect(combiningBoundary).toBe("a".repeat(511));

    // Repeated frames on the same sticky prompt in FullscreenLayout do not re-render the sticky line.
    const term = new FakeTerminal(40, 8);
    const layout = trackLayout(new FullscreenLayout(term, false));
    const smallTranscript = createTranscript([
      { id: "u1", kind: "user", text: "steady prompt" },
      {
        id: "a1",
        kind: "assistant",
        text: Array.from({ length: 12 }, (_, idx) => `item-${idx + 1}`).join("\n"),
      },
    ]);
    const renderStickySpy = vi.spyOn(smallTranscript, "renderStickyPromptLine");
    layout.addChild(smallTranscript);
    layout.start();
    layout.renderNow(true);
    expect(renderStickySpy).toHaveBeenCalledTimes(1);

    // Streaming updates and extra renders within the same pinned turn reuse the cached sticky line.
    smallTranscript.upsertItem({
      id: "a1",
      kind: "assistant",
      text: Array.from({ length: 13 }, (_, idx) => `item-${idx + 1}`).join("\n"),
      streaming: true,
    });
    layout.renderNow(true);
    layout.renderNow(true);
    expect(renderStickySpy).toHaveBeenCalledTimes(1);
  });
});
