/**
 * Expanded-by-default public thinking behavior, layout, contrast, sanitization, and opt-out
 * across `runTui` (fresh and resumed), `createTuiScreen`, `TranscriptView`, and `createScreenTheme`.
 *
 * Scenarios:
 * - Given a fresh `runTui` session with default options and a turn streaming `partial_thinking`
 *   followed by `thinking` and `assistant_text`, when the turn runs, then public thinking renders
 *   expanded by default with a short heading, one restrained `Ctrl+T` hint, indented body, and one
 *   blank line before the answer; when the user toggles `Ctrl+T` off and submits a second turn,
 *   the hidden preference stays honored across turns until toggled back on.
 * - Given an existing server Session whose history contains a `thinking` + `assistant_text` turn,
 *   when `runTui` launches with `resume`, then resumed thinking renders expanded by default
 *   immediately on startup and `/settings` shows `shown` and toggles it off/on cleanly while
 *   honoring the setting across subsequent turns.
 * - Given default `thinkingVisible: true`, when a provider emits empty, whitespace-only,
 *   escape-only, or hidden-only `partial_thinking` streams (`start` -> `delta` -> `stop` with no
 *   public text), then zero blank `Thinking` headings, zero `Ctrl+T` hints, and zero layout
 *   flashes appear before or after the answer; once public text arrives, it renders smoothly.
 * - Given multiple thinking blocks, multi-paragraph prose with excess blank lines, CJK text, and
 *   malicious OSC/CSI/C1/CR/bidi sequences rendered across wide, narrow, and ultra-narrow widths
 *   in EN/ZH and `NO_COLOR`, then thinking stays a contiguous indented block with zero heavy
 *   borders, at most one restrained `Ctrl+T` hint (omitted cleanly when too narrow), one blank
 *   line before the answer, stripped controls, strict column bounds, and zero ANSI under `NO_COLOR`.
 * - Given `createScreenTheme` across truecolor dark/light, 256-color dark/light, basic 16-color,
 *   `NO_COLOR`, and a legacy theme omitting optional `thinkingHeader`, then truecolor/256 thinking
 *   avoids SGR dim (`2`) with legible dark/light contrast and distinct upright headings, no line
 *   bleeds open SGR state, basic 16-color and `NO_COLOR` fall back cleanly, and existing theme
 *   contracts remain intact.
 * - Given standalone `createTuiScreen`, omitting `thinkingVisible` defaults to expanded (`true`),
 *   explicit `initialState: { thinkingVisible: false }` and `update({ thinkingVisible: false })`
 *   stay honored across later transcript updates, and `Ctrl+T` toggles cleanly.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  partialText,
  partialThinking,
  taskBegin,
  taskEnd,
  thinkingMessage,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { getScreenCopy } from "../src/screen/copy.js";
import {
  createTuiScreen,
  type PenguinTuiScreen,
  type TranscriptItem,
} from "../src/screen/index.js";
import { createScreenTheme, type ScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import { fullscreenPlainText } from "./tui-frame.js";

const SESSION_ID = "session-2026-12-16-06-30-00-abcd1234";
const BOX_CHROME_RE = /[┌┐└┘│├┤┬┴┼]/;
const SGR_RE = /\x1b\[([0-9;]*)m/g;

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }
  stop(): void {
    this.started = false;
    this.onInput = undefined;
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
  type(text: string): void {
    for (const ch of text) this.send(ch);
  }
  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }
  mark(): number {
    return this.writes.length;
  }
  plainOutput(): string {
    return this.outputSince(0);
  }
  outputSince(offset: number): string {
    return fullscreenPlainText(this.writes.slice(offset).join(""));
  }
  screenText(): string {
    const rows = Array.from({ length: this.rows }, () => "");
    const raw = this.writes.join("");
    const re = /(\x1b\[2J)|\x1b\[(\d+);1H\x1b\[2K/g;
    const ops: Array<{
      readonly clear: boolean;
      readonly row: number;
      readonly contentStart: number;
      readonly matchStart: number;
    }> = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(raw)) !== null) {
      ops.push({
        clear: match[1] !== undefined,
        row: match[2] !== undefined ? Number.parseInt(match[2], 10) - 1 : -1,
        contentStart: match.index + match[0].length,
        matchStart: match.index,
      });
    }
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i]!;
      if (op.clear) {
        rows.fill("");
        continue;
      }
      const end = i + 1 < ops.length ? ops[i + 1]!.matchStart : raw.length;
      const chunk = raw.slice(op.contentStart, end);
      const clean = stripTerminalSequences(chunk.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")).trimEnd();
      if (op.row >= 0 && op.row < rows.length) {
        rows[op.row] = clean;
      }
    }
    return rows.join("\n");
  }
}

interface SgrStyleState {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  fg: string | null;
}

function applySgr(state: SgrStyleState, params: string): void {
  if (params === "") {
    state.bold = state.dim = state.italic = false;
    state.fg = null;
    return;
  }
  const parts = params.split(";");
  for (let i = 0; i < parts.length; i += 1) {
    const code = parts[i] === "" ? 0 : Number.parseInt(parts[i]!, 10);
    if (code === 0) {
      state.bold = state.dim = state.italic = false;
      state.fg = null;
    } else if (code === 1) {
      state.bold = true;
    } else if (code === 2) {
      state.dim = true;
    } else if (code === 3) {
      state.italic = true;
    } else if (code === 22) {
      state.bold = state.dim = false;
    } else if (code === 23) {
      state.italic = false;
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
      state.fg = String(code);
    } else if (code === 38 && parts[i + 1] === "5" && parts[i + 2] !== undefined) {
      state.fg = `38;5;${parts[i + 2]}`;
      i += 2;
    } else if (code === 38 && parts[i + 1] === "2" && parts[i + 4] !== undefined) {
      state.fg = `38;2;${parts[i + 2]};${parts[i + 3]};${parts[i + 4]}`;
      i += 4;
    } else if (code === 39) {
      state.fg = null;
    } else if (code === 48 || code === 58) {
      if (parts[i + 1] === "5") i += 2;
      else if (parts[i + 1] === "2") i += 4;
    }
  }
}

function styleAt(lines: readonly string[], needle: string): SgrStyleState {
  for (const line of lines) {
    const plain = stripTerminalSequences(line);
    const targetIdx = plain.indexOf(needle);
    if (targetIdx < 0) continue;
    const state: SgrStyleState = { bold: false, dim: false, italic: false, fg: null };
    let visiblePos = 0;
    let i = 0;
    while (i < line.length) {
      if (line[i] === "\x1b" && line[i + 1] === "[") {
        SGR_RE.lastIndex = i;
        const m = SGR_RE.exec(line);
        if (m && m.index === i) {
          applySgr(state, m[1]!);
          i += m[0].length;
          continue;
        }
      }
      if (visiblePos === targetIdx) return { ...state };
      visiblePos += 1;
      i += 1;
    }
  }
  throw new Error(`Needle not found: ${needle}`);
}

function endSgrState(line: string): SgrStyleState {
  const state: SgrStyleState = { bold: false, dim: false, italic: false, fg: null };
  for (const m of line.matchAll(SGR_RE)) applySgr(state, m[1]!);
  return state;
}

function rgbLuma(fg: string | null): number {
  const m = /^38;2;(\d+);(\d+);(\d+)$/.exec(fg ?? "");
  if (!m) throw new Error(`Expected truecolor fg, got: ${String(fg)}`);
  return 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

const activeScreens: PenguinTuiScreen[] = [];
function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

let server: FakeServer;
let uninstall: () => void;
let savedExitCode: string | number | null | undefined;

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
  lang: "en" | "zh" = "en",
) {
  const term = new FakeTerminal(100, 34);
  const done = runTui({ approvalMode: "allow-all", verbose: false, ...opts }, getMessages(lang), {
    terminal: term,
    out: { write: () => true },
    color: false,
    spinnerIntervalMs: 0,
    processHooks: false,
    ...runtime,
  });
  return { term, done };
}

beforeEach(() => {
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(async () => {
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
  uninstall();
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});

describe("TUI default expanded public thinking and controls", () => {
  it("shows public streamed thinking expanded by default on fresh runTui startup and keeps Ctrl+T honored across turns", async () => {
    let turn = 0;
    server.onTask = () => {
      turn += 1;
      if (turn === 1) {
        return [
          taskBegin(),
          userText("audit cache"),
          partialThinking("start", "Inspect cache keys."),
          partialThinking("delta", "\nCheck invalidation path."),
          partialThinking("stop"),
          thinkingMessage("Inspect cache keys.\nCheck invalidation path."),
          partialText("start", "Cache looks healthy."),
          partialText("stop"),
          assistantText("Cache looks healthy."),
          taskEnd(),
        ];
      }
      return [
        taskBegin(),
        userText("check retry"),
        partialThinking("start", "Second turn reasoning."),
        partialThinking("stop"),
        thinkingMessage("Second turn reasoning."),
        assistantText("Retry backoff is bounded."),
        taskEnd(),
      ];
    };

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("audit cache");
    await vi.waitFor(() => expect(tui.term.screenText()).toContain("Cache looks healthy."));

    const turn1Screen = tui.term.screenText();
    expect(turn1Screen).toContain(
      "Thinking  Ctrl+T to hide\n  Inspect cache keys.\n  Check invalidation path.\n\nCache looks healthy.",
    );
    expect(occurrences(turn1Screen, "Ctrl+T to hide")).toBe(1);

    // Toggle thinking off with Ctrl+T and verify a subsequent turn keeps thinking hidden.
    tui.term.send("\x14");
    await vi.waitFor(() => expect(tui.term.screenText()).not.toContain("Inspect cache keys."));
    expect(tui.term.screenText()).toContain("Cache looks healthy.");

    tui.term.pasteAndSubmit("check retry");
    await vi.waitFor(() => expect(tui.term.screenText()).toContain("Retry backoff is bounded."));
    const turn2Hidden = tui.term.screenText();
    expect(turn2Hidden).not.toContain("Second turn reasoning.");
    expect(turn2Hidden).not.toContain("Inspect cache keys.");

    // Toggling Ctrl+T back on reveals both turns' thinking with only one restrained Ctrl+T hint.
    tui.term.send("\x14");
    await vi.waitFor(() => expect(tui.term.screenText()).toContain("Second turn reasoning."));
    const bothShown = tui.term.screenText();
    expect(bothShown).toContain("Inspect cache keys.");
    expect(bothShown).toContain("Second turn reasoning.");
    expect(occurrences(bothShown, "Ctrl+T to hide")).toBe(1);

    // Request payload was not modified to alter model thinking settings.
    const session = [...server.sessions.values()][0]!;
    expect(session.tasks).toEqual([
      { input: [{ type: "text", text: "audit cache" }], steerIfBusy: true },
      { input: [{ type: "text", text: "check retry" }], steerIfBusy: true },
    ]);
    expect(server.requests.some((r) => r.path.endsWith("/thinking"))).toBe(false);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("shows historical thinking expanded by default on resumed runTui startup and honors /settings toggles across turns", async () => {
    server.history = [
      taskBegin(),
      userText("earlier question"),
      thinkingMessage("Resumed thought from prior run."),
      assistantText("Earlier answer."),
      taskEnd(),
    ];
    server.onTask = () => [
      taskBegin(),
      userText("follow up"),
      thinkingMessage("Follow-up thought."),
      assistantText("Follow-up answer."),
      taskEnd(),
    ];
    server.addSession({ sessionId: SESSION_ID, status: "idle" });

    const tui = launchTui({ resume: "abcd1234" });
    await vi.waitFor(() => expect(tui.term.screenText()).toContain("Earlier answer."));

    const resumedScreen = tui.term.screenText();
    expect(resumedScreen).toContain(
      "Thinking  Ctrl+T to hide\n  Resumed thought from prior run.\n\nEarlier answer.",
    );

    // /settings shows Reasoning visibility as shown and toggles it off; preference sticks on next turn.
    const markSettings = tui.term.mark();
    tui.term.pasteAndSubmit("/settings");
    await vi.waitFor(() => expect(tui.term.outputSince(markSettings)).toContain("Settings"));
    expect(tui.term.outputSince(markSettings)).toContain("Reasoning visibility");
    expect(tui.term.outputSince(markSettings)).toContain("shown");

    tui.term.type("Reasoning");
    tui.term.send("\r");
    await vi.waitFor(() => {
      const screen = tui.term.screenText();
      expect(screen).toContain("Reasoning blocks are now hidden");
      expect(screen).not.toContain("Resumed thought from prior run.");
    });

    tui.term.pasteAndSubmit("follow up");
    await vi.waitFor(() => expect(tui.term.screenText()).toContain("Follow-up answer."));
    expect(tui.term.screenText()).not.toContain("Follow-up thought.");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("suppresses blank headings and flashes for empty, whitespace-only, escape-only, and hidden-only thinking streams", async () => {
    // 1. TranscriptView: empty/whitespace/control-only streaming thinking never emits a heading or changes cached lines.
    const view = new TranscriptView(null, {
      theme: createScreenTheme(false),
      copy: getScreenCopy("en"),
      toolsExpanded: false,
      thinkingVisible: true,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    });
    view.setItems([{ id: "u1", kind: "user", text: "Answer directly" }]);
    const baseline = view.render(80);

    view.upsertItem({
      id: "th-empty",
      kind: "assistant",
      text: "",
      thinking: "",
      thinkingStreaming: true,
    });
    expect(view.render(80)).toEqual(baseline);

    view.upsertItem({
      id: "th-empty",
      kind: "assistant",
      text: "",
      thinking: "   \n\t  \r\n ",
      thinkingStreaming: true,
    });
    expect(view.render(80)).toEqual(baseline);

    view.upsertItem({
      id: "th-empty",
      kind: "assistant",
      text: "",
      thinking: "\x1b]0;PWNED\x07\x1b[2J\u202e   ",
      thinkingStreaming: true,
    });
    expect(view.render(80)).toEqual(baseline);

    view.upsertItem({
      id: "th-empty",
      kind: "assistant",
      text: "",
      thinking: "",
      thinkingStreaming: false,
    });
    expect(view.render(80)).toEqual(baseline);

    // Merged item with empty streaming thinking and real answer omits any blank thinking header.
    view.upsertItem({
      id: "th-empty",
      kind: "assistant",
      text: "Direct answer.",
      thinking: "   \n",
      thinkingStreaming: false,
    });
    const directPlain = view.render(80).join("\n");
    expect(directPlain).toContain("Direct answer.");
    expect(directPlain).not.toContain("Thinking");
    expect(directPlain).not.toContain("Ctrl+T");

    // Once real thinking text arrives mid-stream, it appears cleanly and keeps one blank line before answer.
    view.upsertItem({
      id: "th-live",
      kind: "assistant",
      text: "",
      thinking: "",
      thinkingStreaming: true,
    });
    expect(view.render(80).join("\n")).not.toContain("Thinking");
    view.upsertItem({
      id: "th-live",
      kind: "assistant",
      text: "",
      thinking: "Real step.",
      thinkingStreaming: true,
    });
    expect(view.render(80).join("\n")).toContain("Thinking  Ctrl+T to hide\n  Real step.");
    view.upsertItem({
      id: "th-live",
      kind: "assistant",
      text: "Final reply.",
      thinking: "Real step.",
      thinkingStreaming: false,
    });
    expect(view.render(80).join("\n")).toContain(
      "Thinking  Ctrl+T to hide\n  Real step.\n\nFinal reply.",
    );

    // 2. End-to-end runTui hidden-only partial_thinking stream never flashes a Thinking heading.
    server.onTask = () => [
      taskBegin(),
      userText("hidden reasoning model"),
      partialThinking("start", ""),
      partialThinking("delta", "   \n  "),
      partialThinking("stop"),
      partialText("start", "Concise result."),
      partialText("stop"),
      assistantText("Concise result."),
      taskEnd(),
    ];
    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));
    tui.term.pasteAndSubmit("hidden reasoning model");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Concise result."));
    const allFramesText = tui.term.writes.map((chunk) => stripTerminalSequences(chunk)).join("\n");
    expect(allFramesText).not.toContain("Thinking");
    expect(allFramesText).not.toContain("Ctrl+T to hide");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("renders a quiet contiguous indented block with one restrained Ctrl+T hint, clean CJK/narrow wrapping, and stripped controls", () => {
    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Check CJK and control safety" },
      {
        id: "th1",
        kind: "assistant",
        text: "",
        thinking: "\n\nFirst step before tool.\n\n\n\nSecond paragraph.\n\n",
      },
      { id: "t1", kind: "tool", name: "read_file", summary: "src/app.ts", status: "done" },
      {
        id: "a1",
        kind: "assistant",
        thinking:
          "Inspect \x1b]0;TITLE\x07\x1b[31mred\x1b[0m\u202e and spoof\roverwrite\x08\x07\n分析中文字符宽度与终端自动换行边界，确保缩进一致且不溢出列宽。",
        text: "Done safely.",
      },
    ];

    const enView = new TranscriptView(null, {
      theme: createScreenTheme(false),
      copy: getScreenCopy("en"),
      toolsExpanded: false,
      thinkingVisible: true,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    });
    enView.setItems(items);

    const wideLines = enView.render(88);
    const wideText = wideLines.join("\n");
    expect(wideText).not.toContain("\x1b");
    expect(wideText).not.toMatch(BOX_CHROME_RE);
    expect(wideText).not.toMatch(/[\r\x07\x08\u202e]/);
    expect(wideText).not.toContain("TITLE");
    expect(occurrences(wideText, "Ctrl+T to hide")).toBe(1);
    expect(wideText).toContain("Thinking\n  First step before tool.\n\n  Second paragraph.");
    expect(wideText).not.toContain("First step before tool.\n\n\n");
    expect(wideText).toContain("Thinking  Ctrl+T to hide\n  Inspect red and spoof\n  overwrite");
    expect(wideText).toContain(
      "  分析中文字符宽度与终端自动换行边界，确保缩进一致且不溢出列宽。\n\nDone safely.",
    );

    // Narrow and ultra-narrow widths keep zero ANSI under NO_COLOR, fit column budgets, and drop hint cleanly when too tight.
    for (const width of [36, 18, 3]) {
      const lines = enView.render(width);
      expect(lines.join("\n")).not.toContain("\x1b");
      for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    }
    const tight18 = enView.render(18).join("\n");
    expect(tight18).toContain("Thinking");
    expect(tight18).not.toContain("Ctrl+T");

    // Chinese locale uses localized short heading and single restrained Ctrl+T hint with CJK bounds.
    enView.updateRenderOptions({ copy: getScreenCopy("zh") });
    const zhWide = enView.render(80).join("\n");
    expect(occurrences(zhWide, "Ctrl+T 收起")).toBe(1);
    expect(zhWide).toContain("思考过程  Ctrl+T 收起");
    for (const width of [32, 16]) {
      const zhNarrow = enView.render(width);
      expect(zhNarrow.join("\n")).not.toContain("\x1b");
      for (const line of zhNarrow) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    }
  });

  it("maintains legible non-double-dimmed dark/light contrast across color depths while preserving theme contracts", () => {
    const sampleItems: TranscriptItem[] = [
      {
        id: "a1",
        kind: "assistant",
        thinking: "Evaluate dark and light contrast carefully.",
        text: "Final answer.",
      },
    ];

    const renderWith = (theme: ScreenTheme, width = 80): readonly string[] => {
      const view = new TranscriptView(null, {
        theme,
        copy: getScreenCopy("en"),
        toolsExpanded: false,
        thinkingVisible: true,
        toolCollapseHead: 4,
        toolCollapseTail: 4,
        maxExpandedToolLines: 400,
        maxStoredToolLines: 2000,
      });
      view.setItems(sampleItems);
      return view.render(width);
    };

    const darkTrue = renderWith(
      createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" }),
    );
    const lightTrue = renderWith(
      createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" }),
    );
    const dark256 = renderWith(createScreenTheme(true, { colorDepth: "256", appearance: "dark" }));
    const light256 = renderWith(
      createScreenTheme(true, { colorDepth: "256", appearance: "light" }),
    );
    const basic = renderWith(createScreenTheme(true, { colorDepth: "basic", appearance: "dark" }));
    const noColor = renderWith(createScreenTheme(false));

    // Truecolor dark & light: italic non-dim body with calibrated luma, distinct upright non-dim heading, quiet dim hint.
    for (const [mode, lines] of [
      ["dark", darkTrue],
      ["light", lightTrue],
    ] as const) {
      const heading = styleAt(lines, "Thinking");
      const hint = styleAt(lines, "Ctrl+T to hide");
      const body = styleAt(lines, "Evaluate dark");
      expect(heading).toMatchObject({ dim: false, italic: false });
      expect(body).toMatchObject({ dim: false, italic: true });
      expect(hint.dim).toBe(true);
      expect(heading.fg).not.toBe(body.fg);
      if (mode === "dark") {
        expect(rgbLuma(heading.fg)).toBeGreaterThan(135);
        expect(rgbLuma(body.fg)).toBeGreaterThan(135);
      } else {
        expect(rgbLuma(heading.fg)).toBeLessThan(125);
        expect(rgbLuma(body.fg)).toBeLessThan(125);
      }
      for (const line of lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(80);
        expect(endSgrState(line)).toEqual({ bold: false, dim: false, italic: false, fg: null });
      }
    }

    // 256-color dark & light: xterm-256 indices only, no dim SGR on heading or body, distinct dark vs light.
    expect(dark256.join("\n")).not.toContain("38;2;");
    expect(styleAt(dark256, "Evaluate dark")).toMatchObject({ dim: false, italic: true });
    expect(styleAt(dark256, "Thinking")).toMatchObject({ dim: false, italic: false });
    expect(styleAt(dark256, "Evaluate dark").fg).toMatch(/^38;5;/);
    expect(styleAt(light256, "Evaluate dark").fg).toMatch(/^38;5;/);
    expect(styleAt(dark256, "Evaluate dark").fg).not.toBe(styleAt(light256, "Evaluate dark").fg);

    // Basic 16-color: no 256/RGB codes, upright dim heading + dim-italic body.
    expect(basic.join("\n")).not.toMatch(/38;[25];/);
    expect(styleAt(basic, "Thinking")).toMatchObject({ dim: true, italic: false });
    expect(styleAt(basic, "Evaluate dark")).toMatchObject({ dim: true, italic: true });

    // NO_COLOR: zero ANSI escapes.
    expect(noColor.join("\n")).not.toContain("\x1b");

    // Existing ScreenTheme contract preserved when a custom theme omits optional thinkingHeader.
    const baseTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const { thinkingHeader: _omit, ...legacyBase } = baseTheme;
    const legacyTheme: ScreenTheme = legacyBase;
    const legacyLines = renderWith(legacyTheme);
    expect(stripTerminalSequences(legacyLines.join("\n"))).toContain("Thinking  Ctrl+T to hide");
    expect(styleAt(legacyLines, "Thinking")).toMatchObject({ dim: true, italic: false });
    expect(styleAt(legacyLines, "Evaluate dark")).toMatchObject({ dim: false, italic: true });
  });

  it("defaults standalone createTuiScreen to expanded thinking while honoring explicit false opt-out", () => {
    const items: TranscriptItem[] = [
      { id: "a1", kind: "assistant", thinking: "Standalone thought", text: "Standalone answer" },
    ];

    const defaultScreen = trackScreen(
      createTuiScreen({
        terminal: new FakeTerminal(80, 24),
        color: false,
        initialState: { items },
      }),
    );
    defaultScreen.start();
    expect(defaultScreen.getThinkingVisible()).toBe(true);
    expect(defaultScreen.getRenderedLines(80).join("\n")).toContain("Standalone thought");

    // Explicit update({ thinkingVisible: false }) hides thinking and persists across subsequent updates.
    defaultScreen.update({ thinkingVisible: false });
    expect(defaultScreen.getThinkingVisible()).toBe(false);
    defaultScreen.upsertItem({
      id: "a1",
      kind: "assistant",
      thinking: "Updated standalone thought",
      text: "Updated standalone answer",
    });
    const afterUpdate = defaultScreen.getRenderedLines(80).join("\n");
    expect(afterUpdate).toContain("Updated standalone answer");
    expect(afterUpdate).not.toContain("Updated standalone thought");

    // Explicit initialState: { thinkingVisible: false } is honored from initial render.
    const optedOutTerm = new FakeTerminal(80, 24);
    const optedOut = trackScreen(
      createTuiScreen({
        terminal: optedOutTerm,
        color: false,
        initialState: { items, thinkingVisible: false },
      }),
    );
    optedOut.start();
    expect(optedOut.getThinkingVisible()).toBe(false);
    expect(optedOut.getRenderedLines(80).join("\n")).not.toContain("Standalone thought");

    optedOutTerm.send("\x14"); // Ctrl+T reveals it on demand
    expect(optedOut.getThinkingVisible()).toBe(true);
    expect(optedOut.getRenderedLines(80).join("\n")).toContain("Standalone thought");
  });
});
