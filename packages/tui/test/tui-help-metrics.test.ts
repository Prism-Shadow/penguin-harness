/**
 * Bilingual F1 / `/help` metrics and units reference inside the scrollable Help overlay.
 *
 * Scenarios:
 * - Given an English or Chinese screen opened via F1 (`openHelp`), when all help lines are
 *   rendered at 80 columns, existing keyboard shortcut sections remain intact and are followed
 *   by the metrics and units section as the last built-in section, explaining main ↑ (R/W) and
 *   ↓ (reasoning), last CH vs cumulative, tok/s μ/p10/p95/n20, TTFT, main ctx vs tool
 *   ctx ~... tok text estimate, session price incl subagents, ~ / + / — / last markers,
 *   last-second received KiB/s, no output, and Ctrl+O with zero cut-off ellipses, zero middle
 *   dots, and every line within 80 columns.
 * - Given 80x24 and short terminals (80x12, 80x8), when the user paginates end-to-end with
 *   PageDown/PageUp, Down/Up/j/k, End, and Home, the overlay stays within its vertical budget
 *   above the footer, reveals the full metrics legend including ctx ~... tok, reaches the last
 *   metrics row without overshooting, steps back immediately on Up, drops blank section
 *   separators when doing so avoids scrolling, and resets cleanly when resized tall enough to
 *   fit without scrolling.
 * - Given narrow terminals (60x18, 48x14, 30x14, and ultra-narrow widths) in both locales and
 *   both color and NO_COLOR modes, descriptions wrap onto aligned continuation lines and wide
 *   keys stack cleanly above descriptions so no metric term is truncated, End after resize
 *   lands on the final wrapped line, and NO_COLOR emits zero escape sequences.
 * - Given custom shortcuts (including wide keys or blank descriptions), HelpOverlay appends
 *   them cleanly without clipping, invalidates its width cache safely, and closes on Esc, F1,
 *   Enter, Ctrl+C, or q.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen } from "../src/screen/index.js";
import { HelpOverlay } from "../src/screen/overlays.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { PenguinTuiScreen, ScreenLocale } from "../src/screen/types.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {}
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

  captureFrame(screen: PenguinTuiScreen, preserveAnsi = false): string[] {
    this.writes = [];
    screen.renderNow(true);
    const rows = fullscreenRows(this.writes.join(""));
    return preserveAnsi ? rows : rows.map((row) => stripTerminalSequences(row));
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

function extractHelpPanel(frame: readonly string[], width: number): string[] {
  const rule = "─".repeat(width);
  const start = frame.indexOf(rule);
  const end = frame.lastIndexOf(rule);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return frame.slice(start, end + 1);
}

/** Collect every body line by stepping through a scrollable HelpOverlay from Home to End. */
function collectScrolledPlainText(
  overlay: HelpOverlay,
  width: number,
  maxSteps = 40,
): { readonly joined: string; readonly frames: readonly (readonly string[])[] } {
  const frames: string[][] = [];
  const seen = new Set<string>();
  const collected: string[] = [];

  overlay.handleInput("\x1b[H"); // Home
  for (let step = 0; step < maxSteps; step += 1) {
    const rawLines = overlay.render(width);
    const plainLines = rawLines.map((line) => stripTerminalSequences(line));
    frames.push(plainLines);
    for (const line of plainLines) {
      const trimmed = line.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        collected.push(trimmed);
      }
    }
    const footer = plainLines.at(-2) ?? "";
    const match = /(\d+)-(\d+)\/(\d+)/.exec(footer);
    if (!match || match[2] === match[3]) break;
    overlay.handleInput("\x1b[6~"); // PageDown
  }

  return { joined: collected.join("\n"), frames };
}

describe("F1 /help metrics and units reference", () => {
  it.each(["en", "zh"] as const)(
    "retains shortcuts and appends the %s metrics reference as the last section with zero cut-off at 80 columns",
    (locale: ScreenLocale) => {
      const term = new FakeTerminal(80, 50);
      const screen = trackScreen(
        createTuiScreen({
          terminal: term,
          locale,
          color: false,
          initialState: {
            footer: { agent: "default", model: "claude-opus-4" },
          },
        }),
      );
      screen.start();
      term.send("\x1bOP"); // F1 opens Help

      const frame = term.captureFrame(screen);
      const panel = extractHelpPanel(frame, 80);
      const plain = panel.join("\n");

      // Every line stays within 80 columns with no cut-off ellipses or middle dots.
      for (const line of frame) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      }
      expect(plain).not.toContain("…");
      expect(plain).not.toContain("·");

      // Existing shortcut sections stay intact before the final metrics section.
      const shortcutMarkers =
        locale === "zh"
          ? ["输入与发送", "模型、命令与视图", "会话控制"]
          : ["Compose and send", "Models, commands, and view", "Session control"];
      const metricsHeading = locale === "zh" ? "指标与单位" : "Metrics and units";

      let previousIndex = -1;
      for (const heading of [...shortcutMarkers, metricsHeading]) {
        const idx = plain.indexOf(heading);
        expect(idx).toBeGreaterThan(previousIndex);
        previousIndex = idx;
      }

      // Every unfamiliar footer/tool metric, unit, and mark is explained inside the last section.
      const metricsText = plain.slice(plain.indexOf(metricsHeading));
      expect(metricsText).toContain("↑ ↓ R W");
      expect(metricsText).toContain("CH");
      expect(metricsText).toContain("R/(R+W)");
      expect(metricsText).toContain("tok/s μ p10 p95");
      expect(metricsText).toContain("n20");
      expect(metricsText).toContain("TTFT");
      expect(metricsText).toContain("ctx");
      expect(metricsText).toContain("ctx ~... tok");
      expect(metricsText).toContain("$ +");
      expect(metricsText).toContain("~");
      expect(metricsText).toContain("—");
      expect(metricsText).toContain("last");
      expect(metricsText).toContain("KiB/s");
      expect(metricsText).toContain("0 B/s");
      expect(metricsText).toContain("Ctrl+O");

      if (locale === "en") {
        expect(metricsText).toContain("reasoning");
        expect(metricsText).toContain("not cumulative");
        expect(metricsText).toContain("subagents");
        expect(metricsText).toContain("estimate");
        expect(metricsText).toContain("partial");
        expect(metricsText).toContain("last 1s");
        expect(metricsText).toContain("no output");
      } else {
        expect(metricsText).toContain("推理");
        expect(metricsText).toContain("不同于整场累计");
        expect(metricsText).toContain("子 Agent");
        expect(metricsText).toContain("估算");
        expect(metricsText).toContain("部分计费");
        expect(metricsText).toContain("近 1 秒");
        expect(metricsText).toContain("未收到输出");
      }

      // Every metric row fits on a single line at 80 columns (no wrapped continuation lines).
      const metricsStartRow = panel.findIndex((line) => line.includes(metricsHeading));
      const closeRow = panel.findIndex((line) =>
        line.includes(locale === "zh" ? "按 Esc 或 F1 关闭" : "Esc or F1 to close"),
      );
      const metricRows = panel
        .slice(metricsStartRow + 1, closeRow)
        .filter((line) => line.trim().length > 0);
      expect(metricRows).toHaveLength(11);
      for (const row of metricRows) {
        expect(row.trimStart().length).toBeGreaterThan(0);
        expect(row.startsWith("    ")).toBe(true);
        expect(row[4]).not.toBe(" ");
      }

      // Main context (`ctx`) and tool text estimate (`ctx ~... tok`) have distinct bilingual explanations.
      const mainCtxRow = metricRows.find((row) => /^\s+ctx\s{2,}/.test(row));
      const toolCtxRow = metricRows.find((row) => row.includes("ctx ~... tok"));
      expect(mainCtxRow).toBeDefined();
      expect(toolCtxRow).toBeDefined();
      expect(toolCtxRow).not.toBe(mainCtxRow);

      const mainCtxDesc = mainCtxRow!.replace(/^\s+ctx\s+/, "");
      const toolCtxDesc = toolCtxRow!
        .slice(toolCtxRow!.indexOf("ctx ~... tok") + "ctx ~... tok".length)
        .trim();
      if (locale === "en") {
        expect(mainCtxDesc).toMatch(/\bmain\b/i);
        expect(mainCtxDesc).toMatch(/\b(?:ctx|context)\b/i);
        expect(toolCtxDesc).toMatch(/\btool\b/i);
        expect(toolCtxDesc).toMatch(/\b(?:text|output|result)\b/i);
        expect(toolCtxDesc).toMatch(/\b(?:est\.?|estimat\w*|approx\w*)/i);
      } else {
        expect(mainCtxDesc).toContain("主");
        expect(mainCtxDesc).toContain("上下文");
        expect(toolCtxDesc).toContain("工具");
        expect(toolCtxDesc).toMatch(/文本|输出|结果/);
        expect(toolCtxDesc).toMatch(/估算|近似/);
      }
    },
  );

  it("scrolls cleanly on 80x24 and short terminals (80x12, 80x8) to reach the final metrics row and adapts on resize", () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "en",
        color: false,
        initialState: { footer: { agent: "default", model: "claude-opus-4" } },
      }),
    );
    screen.start();
    screen.openHelp();

    // 80x24: panel budgets to <= 19 rows, keeps footer visible, and starts at row 1.
    const top24 = term.captureFrame(screen);
    const panel24 = extractHelpPanel(top24, 80);
    expect(top24).toHaveLength(24);
    expect(panel24.length).toBeLessThanOrEqual(19);
    expect(top24[23]).toContain("F1 help");
    expect(panel24.join("\n")).toContain("1-13/33");

    // PageDown paginates end-to-end from top through the metrics legend (incl. ctx ~... tok) to the bottom.
    term.send("\x1b[6~"); // PageDown
    const mid24 = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(mid24).toContain("Session control");
    expect(mid24).toContain("Metrics and units");
    expect(mid24).toContain("14-26/33");

    term.send("\x1b[6~"); // PageDown
    const pagedEnd24 = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(pagedEnd24).toContain("Metrics and units");
    expect(pagedEnd24).toContain("ctx ~... tok");
    expect(pagedEnd24).toContain("KiB/s");
    expect(pagedEnd24).toContain("no output");
    expect(pagedEnd24).toContain("Expand or collapse tool output");
    expect(pagedEnd24).toContain("21-33/33");

    // End jumps straight to the final metrics rows; Down clamps; Up steps back one row.
    term.send("\x1b[H"); // Home
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("1-13/33");
    term.send("\x1b[F"); // End
    const end24 = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(end24).toContain("Metrics and units");
    expect(end24).toContain("ctx ~... tok");
    expect(end24).toContain("KiB/s");
    expect(end24).toContain("no output");
    expect(end24).toContain("Expand or collapse tool output");
    expect(end24).toContain("21-33/33");

    term.send("j"); // Down at bottom clamps without overshooting
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("21-33/33");
    term.send("k"); // Up steps back cleanly by one row
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("20-32/33");

    // PageUp + Home navigate back to the top shortcut section.
    term.send("\x1b[5~"); // PageUp
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("7-19/33");
    term.send("\x1b[H"); // Home
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("1-13/33");

    // Short 80x12 and very short 80x8 terminals drop spacers, stay in bounds, paginate end-to-end
    // across the full metrics legend, and reach the bottom via End.
    for (const [rows, maxPanelRows] of [
      [12, 9],
      [8, 6],
    ] as const) {
      term.resize(80, rows);
      term.send("\x1b[H"); // Home
      const shortPages: string[] = [];
      let reachedBottom = false;
      for (let step = 0; step < 25; step += 1) {
        const pageFrame = term.captureFrame(screen);
        const pagePanel = extractHelpPanel(pageFrame, 80);
        const pagePlain = pagePanel.join("\n");
        expect(pageFrame).toHaveLength(rows);
        expect(pagePanel.length).toBeLessThanOrEqual(maxPanelRows);
        expect(pageFrame[rows - 1]).toContain("F1 help");
        for (const line of pageFrame) {
          expect(visibleWidth(line)).toBeLessThanOrEqual(80);
        }
        shortPages.push(pagePlain);
        const range = /(\d+)-(\d+)\/(\d+)/.exec(pagePlain);
        expect(range).not.toBeNull();
        expect(range![3]).toBe("33");
        if (range![2] === range![3]) {
          reachedBottom = true;
          break;
        }
        term.send("\x1b[6~"); // PageDown
      }
      expect(reachedBottom).toBe(true);
      const allShortPages = shortPages.join("\n");
      expect(allShortPages).toContain("Compose and send");
      expect(allShortPages).toContain("Metrics and units");
      expect(allShortPages).toContain("ctx ~... tok");
      expect(allShortPages).toContain("Expand or collapse tool output");

      term.send("\x1b[H"); // Home
      term.send("\x1b[F"); // End
      const shortFrame = term.captureFrame(screen);
      const shortPanel = extractHelpPanel(shortFrame, 80);
      const shortPlain = shortPanel.join("\n");
      expect(shortFrame).toHaveLength(rows);
      expect(shortPanel.length).toBeLessThanOrEqual(maxPanelRows);
      expect(shortFrame[rows - 1]).toContain("F1 help");
      expect(shortPlain).toContain("Expand or collapse tool output");
      expect(shortPlain).toContain("/33");
      expect(shortPlain).toContain("Esc or F1 to close");
      for (const line of shortFrame) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      }
    }

    // At 45 rows (maxHeight=36, maxBodyLines=30): compact 30 lines fit without separators or scroll.
    term.resize(80, 45);
    const compactPanel = extractHelpPanel(term.captureFrame(screen), 80);
    const compactTall = compactPanel.join("\n");
    expect(compactTall).toContain("Compose and send");
    expect(compactTall).toContain("Metrics and units");
    expect(compactTall).toContain("ctx ~... tok");
    expect(compactTall).toContain("Expand or collapse tool output");
    expect(compactTall).not.toContain("/33");
    expect(compactTall).not.toContain("/30");

    // At 50 rows (maxHeight=40, maxBodyLines=34): expanded 33 lines fit with blank separators.
    term.resize(80, 50);
    const roomyPanel = extractHelpPanel(term.captureFrame(screen), 80);
    const roomyTall = roomyPanel.join("\n");
    expect(roomyPanel.length).toBe(compactPanel.length + 3);
    expect(roomyTall).toContain("Compose and send");
    expect(roomyTall).toContain("Metrics and units");
    expect(roomyTall).toContain("ctx ~... tok");
    expect(roomyTall).toContain("Expand or collapse tool output");
    expect(roomyTall).not.toContain("/33");
  });

  it("wraps descriptions and stacks wide keys on narrow viewports (60, 48, 30 cols) with zero truncation and clean NO_COLOR output", () => {
    for (const locale of ["en", "zh"] as const) {
      for (const color of [true, false] as const) {
        let rows = 14;
        let cols = 60;
        const overlay = new HelpOverlay(
          createScreenTheme(color),
          getScreenCopy(locale),
          [],
          () => {},
          () => rows,
          () => cols,
        );

        for (const width of [60, 48, 30] as const) {
          cols = width;
          const { joined, frames } = collectScrolledPlainText(overlay, width, 60);

          for (const frame of frames) {
            expect(frame.length).toBeLessThanOrEqual(11);
            for (const line of frame) {
              expect(visibleWidth(line)).toBeLessThanOrEqual(width);
            }
          }

          // No metric text or key is cut off by an ellipsis when wrapped across lines.
          const bodyJoined = frames.flatMap((frame) => frame.slice(2, -2)).join("\n");
          expect(bodyJoined).not.toContain("…");

          const lastFooter = frames.at(-1)?.at(-2) ?? "";
          const finalRange = /(\d+)-(\d+)\/(\d+)/.exec(lastFooter);
          expect(finalRange).not.toBeNull();
          expect(finalRange![2]).toBe(finalRange![3]);

          // Verify key terms remain fully intact even at 30 columns.
          const compact = joined.replace(/\s+/g, "");
          expect(compact).toContain("tok/sμp10p95");
          expect(compact).toContain("TTFT");
          expect(compact).toContain("ctx~...tok");
          expect(compact).toContain("KiB/s");
          expect(compact).toContain("n20");
          expect(compact).toContain("Ctrl+O");

          if (!color) {
            for (const rawLine of overlay.render(width)) {
              expect(rawLine).not.toContain("\x1b");
            }
          }
        }

        // Pressing End before a narrower render lands on the exact last wrapped line.
        rows = 12;
        overlay.render(80);
        overlay.handleInput("\x1b[F"); // End
        const end48 = overlay
          .render(48)
          .map((line) => stripTerminalSequences(line))
          .join("\n");
        expect(end48).toContain("Ctrl+O");
        const rangeMatch = /(\d+)-(\d+)\/(\d+)/.exec(end48);
        expect(rangeMatch).not.toBeNull();
        expect(rangeMatch![2]).toBe(rangeMatch![3]);
      }
    }
  });

  it("handles custom shortcuts (wide keys, empty descriptions), ultra-narrow widths, cache invalidation, and close keys", () => {
    let closed = 0;
    const overlay = new HelpOverlay(
      createScreenTheme(false),
      getScreenCopy("en"),
      [
        { keys: "Ctrl+Alt+Shift+Super+K", description: "Trigger custom plugin inspector" },
        { keys: "Ctrl+Y", description: "" },
        { keys: "", description: "Standalone custom note" },
      ],
      () => {
        closed += 1;
      },
      () => 60,
      () => 80,
    );

    // Input before first render uses fallback width cleanly.
    overlay.handleInput("\x1b[B"); // Down
    overlay.handleInput("\x1b[H"); // Home

    const wide = overlay.render(80);
    const widePlain = wide.join("\n");
    expect(widePlain).not.toContain("\x1b");
    expect(widePlain).toContain("Additional shortcuts");
    expect(widePlain).toContain("Ctrl+Alt+Shift+Super+K");
    expect(widePlain).toContain("Trigger custom plugin inspector");
    expect(widePlain).toContain("Ctrl+Y");
    expect(widePlain).toContain("Standalone custom note");
    for (const line of wide) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // Cache invalidation and ultra-narrow widths never overflow or throw.
    overlay.invalidate();
    for (const narrowWidth of [12, 6] as const) {
      for (const line of overlay.render(narrowWidth)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(narrowWidth);
        expect(line).not.toContain("\x1b");
      }
    }

    // All documented close keys invoke onClose.
    for (const key of ["\x1b", "\x03", "\x1bOP", "\r", "q"]) {
      overlay.handleInput(key);
    }
    expect(closed).toBe(5);
  });
});
