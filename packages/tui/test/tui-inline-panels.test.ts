/**
 * Pi-style bottom-anchored full-width inline panels (Picker, Help) and wrapped-subtitle
 * PromptInput / confirmation picker behavior.
 *
 * Scenarios:
 * - Given transcript history, an editor prompt, and a 1-line footer at `96x24` and `60x18`,
 *   when a model picker opens (`color: true`), it renders bottom-anchored at 100% terminal width
 *   with thin cyan top/bottom dividers (no box corners, side walls, or middle borders), covers
 *   the editor area without transcript fragments beside it, preserves the 1-line footer on the
 *   last row, keeps critical controls (`Enter`, `Esc`, `Ctrl+S`) visible at `60x18`, and places
 *   the hardware cursor on the search row.
 * - Given custom shortcuts at `100x30`, `60x18`, and `80x12`, when F1 Help opens, it renders
 *   full-width bottom-anchored with thin cyan top/bottom dividers and 1-line footer below,
 *   scrolls cleanly (`Down`, `PageDown`, `End`, `PageUp`, `Home`) all the way to the final
 *   built-in (`Ctrl+D`) and custom shortcuts, adapts on resize, and restores editor focus/draft.
 * - Given a masked secret `promptInput` and a confirmation `openPicker` whose English and CJK
 *   subtitles carry the server, scope, and actual endpoint URL, when rendered at widths `96` and
 *   `60` (`60x18`), CJK-aware wrapping keeps the complete destination endpoint plainly visible
 *   without ellipsis truncation, fits strictly within columns, and never leaks raw secret text.
 * - Given `color: false` (`NO_COLOR`) with `showHardwareCursor: true`, Picker, Help, and
 *   PromptInput emit zero ANSI SGR color sequences, show the hardware cursor only on focused text
 *   inputs (searchable Picker and PromptInput), hide it on Help and non-searchable Picker, and
 *   restore it to the editor on close.
 */
import {
  CURSOR_MARKER,
  stripTerminalSequences,
  visibleWidth,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { createTuiScreen, type ModelChoice, type PenguinTuiScreen } from "../src/screen/index.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  cursorVisible = true;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 96, rows = 24) {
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
    for (const match of data.matchAll(/\x1b\[\?25([hl])/g)) {
      this.cursorVisible = match[1] === "h";
    }
  }

  moveBy(): void {}
  hideCursor(): void {
    this.cursorVisible = false;
  }
  showCursor(): void {
    this.cursorVisible = true;
  }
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
    for (const ch of text) {
      this.send(ch);
    }
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  clearWrites(): void {
    this.writes = [];
  }

  rawOutput(): string {
    return this.writes.join("");
  }

  captureFrame(screen: PenguinTuiScreen): {
    readonly raw: string;
    readonly colorLines: string[];
    readonly plainLines: string[];
  } {
    this.clearWrites();
    screen.renderNow(true);
    const raw = this.writes.join("");
    const colorLines = fullscreenRows(raw);
    const plainLines = colorLines.map((line) => stripTerminalSequences(line));
    return { raw, colorLines, plainLines };
  }
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("Pi-style bottom-anchored inline panels and wrapped prompt subtitles", () => {
  it("renders bottom-anchored full-width Picker replacing editor without box walls or transcript fragments, adapting cleanly at 60x18", async () => {
    const term = new FakeTerminal(96, 24);
    const models: ModelChoice[] = Array.from({ length: 12 }, (_, idx) => ({
      provider: idx % 2 === 0 ? "openai" : "anthropic",
      modelId: `model-${idx + 1}`,
      description: `Detail summary for model-${idx + 1}`,
      current: idx === 0,
    }));
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        showHardwareCursor: true,
        initialState: {
          banner: { version: "0.2.22", agent: "default", model: "model-1" },
          items: [
            {
              id: "u1",
              kind: "user",
              text: "FULL_WIDTH_TRANSCRIPT_WORD_NEVER_SLICED_IN_HALF",
            },
            {
              id: "a1",
              kind: "assistant",
              text: "Assistant reply line one\nAssistant reply line two\nAssistant reply line three",
            },
          ],
          editorPlaceholder: "/ for commands",
          footer: { agent: "default", model: "model-1", workspace: "/repo/penguin" },
          models,
        },
      }),
    );
    screen.start();
    screen.renderNow(true);

    const pickPromise = screen.openModelPicker({ items: models, saveHint: "save default" });
    const wide = term.captureFrame(screen);

    expect(wide.plainLines).toHaveLength(24);
    const fullRule = "─".repeat(96);
    const ruleIndices = wide.plainLines
      .map((line, index) => (line === fullRule ? index : -1))
      .filter((index) => index >= 0);
    expect(ruleIndices).toHaveLength(2);
    const [topRuleIdx, bottomRuleIdx] = ruleIndices as [number, number];

    // Top & bottom dividers are full-width cyan rules; bottom divider sits directly above the 1-line footer.
    expect(wide.colorLines[topRuleIdx]).toContain(`\x1b[36m${fullRule}\x1b[0m`);
    expect(wide.colorLines[bottomRuleIdx]).toContain(`\x1b[36m${fullRule}\x1b[0m`);
    expect(bottomRuleIdx).toBe(22);
    expect(wide.plainLines[23]).toContain("model-1");
    expect(wide.plainLines[23]).toContain("F1 help");

    // No box corners, side walls, or middle borders; editor placeholder is hidden while picker is open.
    const panelPlain = wide.plainLines.slice(topRuleIdx, bottomRuleIdx + 1).join("\n");
    const wideTitleRow = wide.plainLines[topRuleIdx + 1]!;
    expect(panelPlain).not.toMatch(/[┌┐└┘│├┤]/);
    expect(wideTitleRow).toContain("Switch model");
    expect(wideTitleRow).not.toMatch(/\d+\/\d+/);
    expect(panelPlain).toContain("1/12 ↓");
    expect(panelPlain).not.toContain("12/12");
    expect(panelPlain.match(/\b1\/12\b/g)).toHaveLength(1);
    expect(panelPlain).toContain("Ctrl+S save default");
    expect(wide.plainLines.join("\n")).not.toContain("/ for commands");
    expect(wide.plainLines.slice(0, topRuleIdx).join("\n")).toContain(
      "FULL_WIDTH_TRANSCRIPT_WORD_NEVER_SLICED_IN_HALF",
    );
    expect(wide.raw).not.toContain(CURSOR_MARKER);
    const wideCursor = wide.raw.match(/\x1b\[(\d+);(\d+)H\x1b\[\?25h\x1b\[\?2026l$/);
    expect(wideCursor).not.toBeNull();
    const wideCursorRow = Number(wideCursor![1]) - 1;
    expect(wideCursorRow).toBeGreaterThan(topRuleIdx);
    expect(wideCursorRow).toBeLessThan(bottomRuleIdx);
    expect(wide.plainLines[wideCursorRow]).toContain("/ ");
    expect(term.cursorVisible).toBe(true);
    for (const line of wide.plainLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(96);
    }

    // Compact 60x18 terminal keeps full-width cyan rules, footer below, search, selection, detail, and controls intact.
    term.resize(60, 18);
    const compact = term.captureFrame(screen);
    expect(compact.plainLines).toHaveLength(18);
    const rule60 = "─".repeat(60);
    const compactRules = compact.plainLines
      .map((line, index) => (line === rule60 ? index : -1))
      .filter((index) => index >= 0);
    expect(compactRules).toHaveLength(2);
    expect(compactRules[1]).toBe(16);
    expect(compact.plainLines[17]).toContain("model-1");

    const compactPanel = compact.plainLines
      .slice(compactRules[0]!, compactRules[1]! + 1)
      .join("\n");
    const compactTitleRow = compact.plainLines[compactRules[0]! + 1]!;
    expect(compactPanel).not.toMatch(/[┌┐└┘│├┤]/);
    expect(compactTitleRow).toContain("Switch model");
    expect(compactTitleRow).not.toMatch(/\d+\/\d+/);
    expect(compactPanel).toContain("1/12 ↓");
    expect(compactPanel).not.toContain("12/12");
    expect(compactPanel.match(/\b1\/12\b/g)).toHaveLength(1);
    expect(compactPanel).toContain("model-1");
    expect(compactPanel).toContain("Detail summary for model-1");
    expect(compactPanel).toContain("Enter select");
    expect(compactPanel).toContain("Ctrl+S save default");
    expect(compactPanel).toContain("Esc cancel");
    expect(compact.plainLines.join("\n")).not.toContain("/ for commands");
    for (const line of compact.plainLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }

    // PageDown advances cleanly and Ctrl+S selects with saveDefault preserved.
    term.send("\x1b[6~");
    const afterPageFrame = term.captureFrame(screen);
    const afterPageRules = afterPageFrame.plainLines
      .map((line, index) => (line === rule60 ? index : -1))
      .filter((index) => index >= 0);
    const afterPagePanel = afterPageFrame.plainLines
      .slice(afterPageRules[0]!, afterPageRules[1]! + 1)
      .join("\n");
    expect(afterPageFrame.plainLines[afterPageRules[0]! + 1]).not.toMatch(/\d+\/\d+/);
    expect(afterPagePanel).toContain("↑ 5/12 ↓");
    expect(afterPagePanel).not.toContain("12/12");
    expect(afterPagePanel.match(/\b5\/12\b/g)).toHaveLength(1);
    term.send("\x13");
    const picked = await pickPromise;
    expect(picked?.modelId).toBe("model-5");
    expect(picked?.saveDefault).toBe(true);
  });

  it("renders bottom-anchored full-width Help panel and scrolls to bottom shortcuts including custom commands at 100x30, 60x18, and 80x12", () => {
    const parseHelpRange = (
      text: string,
    ): { readonly start: number; readonly end: number; readonly total: number } | null => {
      const match = /\b(\d+)-(\d+)\/(\d+)\b/.exec(text);
      if (!match) return null;
      return {
        start: Number(match[1]),
        end: Number(match[2]),
        total: Number(match[3]),
      };
    };

    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        customShortcuts: [{ keys: "Ctrl+K", description: "Custom command" }],
        initialState: {
          banner: { version: "0.2.22", agent: "default" },
          editorPlaceholder: "/ for commands",
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();
    screen.setDraft("keep draft");

    term.send("\x1bOP"); // F1
    const top100 = term.captureFrame(screen);
    const top100Plain = top100.plainLines.join("\n");
    const top100Range = parseHelpRange(top100Plain);
    expect(top100.plainLines).toHaveLength(30);
    const rule100 = "─".repeat(100);
    const rules100 = top100.plainLines
      .map((line, index) => (line === rule100 ? index : -1))
      .filter((index) => index >= 0);
    expect(rules100).toHaveLength(2);
    expect(rules100[1]).toBe(28);
    expect(top100.plainLines[29]).toContain("claude-opus-4");
    expect(top100Plain).not.toMatch(/[┌┐└┘│├┤]/);
    expect(top100Plain).not.toContain("› keep draft");
    expect(top100Plain).toContain("Keyboard shortcuts");
    expect(top100Plain).toContain("Esc or F1 to close");
    expect(top100Range).not.toBeNull();
    expect(top100Range!.start).toBe(1);
    const pageSize100 = top100Range!.end - top100Range!.start + 1;
    expect(pageSize100).toBeGreaterThan(0);
    expect(top100Range!.end).toBeLessThan(top100Range!.total);

    // PageDown advances to the bottom metrics and custom shortcuts while covering original shortcuts along the path.
    const pages100: string[] = [top100Plain];
    let bottom100 = top100Plain;
    let bottom100Range = top100Range;
    for (let step = 0; step < 10 && bottom100Range!.end < bottom100Range!.total; step += 1) {
      term.send("\x1b[6~");
      bottom100 = term.captureFrame(screen).plainLines.join("\n");
      bottom100Range = parseHelpRange(bottom100);
      expect(bottom100Range).not.toBeNull();
      pages100.push(bottom100);
    }
    const scroll100Plain = pages100.join("\n");
    expect(scroll100Plain).toContain("Session control");
    expect(scroll100Plain).toContain("Ctrl+D");
    expect(bottom100Range).toEqual({
      start: top100Range!.total - pageSize100 + 1,
      end: top100Range!.total,
      total: top100Range!.total,
    });
    expect(bottom100).toContain("Metrics and units");
    expect(bottom100).toContain("tok/s");
    expect(bottom100).toContain("TTFT");
    expect(bottom100).toContain("no output");
    expect(bottom100).toContain("Custom command");
    expect(bottom100).toContain("Esc or F1 to close");

    // Compact 60x18 viewport wraps lines and scrolls cleanly via PageDown/PageUp/End/Home without clipping dividers or footer.
    term.resize(60, 18);
    term.send("\x1b[H"); // Home
    const top60 = term.captureFrame(screen);
    const top60Plain = top60.plainLines.join("\n");
    const top60Range = parseHelpRange(top60Plain);
    expect(top60.plainLines).toHaveLength(18);
    const rule60 = "─".repeat(60);
    const rules60 = top60.plainLines
      .map((line, index) => (line === rule60 ? index : -1))
      .filter((index) => index >= 0);
    expect(rules60).toHaveLength(2);
    expect(rules60[1]).toBe(16);
    expect(top60.plainLines[17]).toContain("claude-opus-4");
    expect(top60Plain).toContain("Compose and send");
    expect(top60Range).not.toBeNull();
    expect(top60Range!.start).toBe(1);
    const pageSize60 = top60Range!.end - top60Range!.start + 1;
    expect(pageSize60).toBeGreaterThan(0);
    expect(top60Range!.total).toBeGreaterThan(top100Range!.total);
    for (const line of top60.plainLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }

    const pages60: string[] = [top60Plain];
    let current60Range = top60Range!;
    for (let step = 0; step < 20 && current60Range.end < current60Range.total; step += 1) {
      term.send("\x1b[6~"); // PageDown
      const pagePlain = term.captureFrame(screen).plainLines.join("\n");
      const nextRange = parseHelpRange(pagePlain);
      expect(nextRange).not.toBeNull();
      expect(nextRange!.start).toBeGreaterThan(current60Range.start);
      current60Range = nextRange!;
      pages60.push(pagePlain);
    }
    expect(current60Range).toEqual({
      start: top60Range!.total - pageSize60 + 1,
      end: top60Range!.total,
      total: top60Range!.total,
    });
    const scroll60Plain = pages60.join("\n");
    expect(scroll60Plain).toContain("Session control");
    expect(scroll60Plain).toContain("Ctrl+D");
    expect(scroll60Plain).toContain("Metrics and units");
    expect(scroll60Plain).toContain("tok/s");
    expect(scroll60Plain).toContain("TTFT");
    expect(scroll60Plain).toContain("KiB/s");

    term.send("\x1b[5~"); // PageUp steps back cleanly from the clamped bottom
    const afterPageUp60 = parseHelpRange(term.captureFrame(screen).plainLines.join("\n"));
    expect(afterPageUp60).not.toBeNull();
    expect(afterPageUp60!.start).toBeLessThan(current60Range.start);
    expect(afterPageUp60!.end).toBeLessThan(top60Range!.total);

    term.send("\x1b[F"); // End returns to the clamped bottom showing metrics and custom shortcut
    const end60 = term.captureFrame(screen).plainLines.join("\n");
    const end60Range = parseHelpRange(end60);
    expect(end60Range).toEqual({
      start: top60Range!.total - pageSize60 + 1,
      end: top60Range!.total,
      total: top60Range!.total,
    });
    expect(end60).toContain("no output");
    expect(end60).toContain("Expand or collapse tool output");
    expect(end60).toContain("Custom command");
    expect(end60).toContain("Esc or F1 to close");

    // Tight 80x12 viewport drops spacer rows so controls, bottom metrics, and custom shortcuts stay reachable.
    term.resize(80, 12);
    term.send("\x1b[F"); // End reaches the bottom under the smaller viewport budget
    const end12 = term.captureFrame(screen);
    const end12Plain = end12.plainLines.join("\n");
    const end12Range = parseHelpRange(end12Plain);
    const rule80 = "─".repeat(80);
    const rules12 = end12.plainLines
      .map((line, index) => (line === rule80 ? index : -1))
      .filter((index) => index >= 0);
    expect(rules12).toHaveLength(2);
    expect(end12Range).not.toBeNull();
    expect(end12Range!.end).toBe(end12Range!.total);
    expect(end12Range!.total).toBeLessThan(top60Range!.total);
    expect(end12Plain).toContain("no output");
    expect(end12Plain).toContain("Custom command");
    expect(end12Plain).toContain("Esc or F1 to close");
    for (const line of end12.plainLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    term.send("\x1b"); // Esc closes Help and restores editor draft
    expect(screen.hasOverlay()).toBe(false);
    expect(screen.getDraft()).toBe("keep draft");
  });

  it("wraps English and CJK destination endpoints cleanly in masked PromptInput and confirmation pickers at 96 and 60 columns", async () => {
    const term = new FakeTerminal(96, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: true }));
    screen.start();

    const enEndpoint = "https://api.openai.com/v1/responses";
    const enSubtitle = `Server http://127.0.0.1:18432 (local)  Scope: Project workspace-prod / OpenAI group  Endpoint: ${enEndpoint}`;
    const enPrompt = screen.promptInput({
      title: "API key for OpenAI",
      subtitle: enSubtitle,
      placeholder: "Paste API key (input hidden)",
      secret: true,
    });
    term.type("sk-secret-value-999");

    for (const width of [96, 60]) {
      const rendered = screen.getRenderedLines(width);
      const plain = stripTerminalSequences(rendered.join("\n"));
      expect(plain).toContain("Server http://127.0.0.1:18432 (local)");
      expect(plain).toContain(enEndpoint);
      expect(plain).not.toContain("sk-secret");
      expect(plain).toContain("•");
      for (const line of rendered) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
    term.send("\x1b");
    expect(await enPrompt).toBeNull();

    // Chinese masked key prompt at 60 cols keeps CJK scope and full endpoint intact.
    screen.setLocale("zh");
    const zhEndpoint = "https://gateway.example.com/openai/compatible/v1";
    const zhPrompt = screen.promptInput({
      title: "输入 OpenAI 的 API Key",
      subtitle: `服务端 http://127.0.0.1:18432（本机）  作用范围：Project 默认项目 / 仅模型 openai/gpt-5  端点：${zhEndpoint}`,
      secret: true,
    });
    const zhLines60 = screen.getRenderedLines(60);
    const zhPlain60 = stripTerminalSequences(zhLines60.join("\n"));
    expect(zhPlain60).toContain("默认项目");
    expect(zhPlain60).toContain(zhEndpoint);
    expect(zhPlain60).toContain("Enter 确认  Esc 取消");
    for (const line of zhLines60) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }
    term.send("\x1b");
    expect(await zhPrompt).toBeNull();

    // Confirmation picker wraps long subtitle + focused detail cleanly at 60x18 without clipping options or controls.
    term.resize(60, 18);
    const confirmPromise = screen.openPicker({
      title: "确认保存模型配置",
      subtitle: `服务端 http://127.0.0.1:18432（本机）  作用范围：Project 默认项目 / OpenAI 分组  端点：${zhEndpoint}`,
      searchable: false,
      items: [
        {
          id: "save",
          label: "确认保存",
          value: true,
          detail: "模型：openai/gpt-5  鉴权：新输入的 API Key（已隐藏，将写入当前项目配置）",
        },
        {
          id: "cancel",
          label: "取消（不保存）",
          value: false,
        },
      ],
    });
    const confirmFrame = term.captureFrame(screen);
    const confirmPlain = confirmFrame.plainLines.join("\n");
    const confirmContinuous = confirmFrame.plainLines.map((l) => l.trim()).join("");
    expect(confirmPlain).not.toMatch(/[┌┐└┘│├┤]/);
    expect(confirmPlain).toContain(zhEndpoint);
    expect(confirmPlain).toContain("确认保存");
    expect(confirmPlain).toContain("取消（不保存）");
    expect(confirmContinuous).toContain("将写入当前项目配置");
    expect(confirmPlain).toContain("Enter 选择");
    for (const line of confirmFrame.plainLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    }
    term.send("\r");
    expect((await confirmPromise)?.value).toBe(true);
  });

  it("preserves NO_COLOR output and hardware cursor transitions across Picker, Help, and PromptInput", async () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        showHardwareCursor: true,
        initialState: {
          footer: { agent: "default", model: "claude-sonnet-4" },
        },
      }),
    );
    screen.start();
    const initialFrame = term.captureFrame(screen);
    expect(initialFrame.raw).toMatch(/\x1b\[\d+;\d+H\x1b\[\?25h\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(true);

    // 1. Searchable Picker: zero ANSI SGR color sequences, hardware cursor visible on search input.
    const searchablePick = screen.openPicker({
      title: "Select model",
      subtitle: "Endpoint: https://api.anthropic.com/v1",
      items: [{ id: "m1", label: "claude-sonnet-4", value: "m1" }],
    });
    const searchFrame = term.captureFrame(screen);
    expect(searchFrame.raw).not.toContain(CURSOR_MARKER);
    expect(searchFrame.raw).not.toMatch(/\x1b\[(?:[1-9][0-9;]*|0;[0-9;]+)m/);
    expect(searchFrame.raw).toMatch(/\x1b\[\d+;\d+H\x1b\[\?25h\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(true);
    term.send("\x1b");
    expect(await searchablePick).toBeNull();

    // 2. Non-searchable Picker: zero ANSI SGR color sequences, hardware cursor hidden.
    const staticPick = screen.openPicker({
      title: "Confirm action",
      searchable: false,
      items: [{ id: "ok", label: "Continue", value: "ok" }],
    });
    const staticFrame = term.captureFrame(screen);
    expect(staticFrame.raw).not.toMatch(/\x1b\[(?:[1-9][0-9;]*|0;[0-9;]+)m/);
    expect(staticFrame.raw).toMatch(/\x1b\[\?25l\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(false);
    term.send("\x1b");
    expect(await staticPick).toBeNull();

    // 3. Help panel: zero ANSI SGR color sequences, hardware cursor hidden, restored on close.
    screen.openHelp();
    const helpFrame = term.captureFrame(screen);
    expect(helpFrame.raw).not.toMatch(/\x1b\[(?:[1-9][0-9;]*|0;[0-9;]+)m/);
    expect(helpFrame.raw).toMatch(/\x1b\[\?25l\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(false);
    term.send("\x1b");
    const restoredFrame = term.captureFrame(screen);
    expect(restoredFrame.raw).toMatch(/\x1b\[\d+;\d+H\x1b\[\?25h\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(true);

    // 4. PromptInput: zero ANSI SGR color sequences, hardware cursor visible and stripped from writes.
    const promptPromise = screen.promptInput({
      title: "API key",
      subtitle: "Endpoint: https://api.openai.com/v1",
      secret: true,
    });
    const promptFrame = term.captureFrame(screen);
    expect(promptFrame.raw).not.toContain(CURSOR_MARKER);
    expect(promptFrame.raw).not.toMatch(/\x1b\[(?:[1-9][0-9;]*|0;[0-9;]+)m/);
    expect(promptFrame.raw).toMatch(/\x1b\[\d+;\d+H\x1b\[\?25h\x1b\[\?2026l$/);
    expect(term.cursorVisible).toBe(true);
    term.send("\x1b");
    expect(await promptPromise).toBeNull();
  });
});
