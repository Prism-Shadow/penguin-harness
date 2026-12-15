/**
 * Bilingual F1 / `/help` metrics and units reference inside the scrollable Help overlay.
 *
 * Scenarios:
 * - Given an English or Chinese screen opened via F1 (`openHelp`), when all help lines are
 *   rendered at 80 columns, existing keyboard shortcut sections remain intact and are followed
 *   by the metrics and units section as the last built-in section, explaining main ↑ (R/W) and
 *   ↓ (reasoning), last CH vs cumulative, tok/s μ/p10/p95/n20, TTFT, ctx, session price incl
 *   subagents, ~ / + / — / last markers, last-second received KiB/s, no output, and Ctrl+O
 *   with zero cut-off ellipses, zero middle dots, and every line within 80 columns.
 * - Given 80x24 and short terminals (80x12, 80x8), when the user scrolls with Down/Up/j/k,
 *   PageDown/PageUp, End, and Home, the overlay stays within its vertical budget above the
 *   footer, reaches the last metrics row without overshooting, steps back immediately on Up,
 *   drops blank section separators when doing so avoids scrolling, and resets cleanly when
 *   resized tall enough to fit without scrolling.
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
      expect(metricRows).toHaveLength(10);
      for (const row of metricRows) {
        expect(row.trimStart().length).toBeGreaterThan(0);
        expect(row.startsWith("    ")).toBe(true);
        expect(row[4]).not.toBe(" ");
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
    expect(panel24.join("\n")).toContain("1-13/32");

    // End jumps straight to the final metrics rows; Down clamps; Up steps back one row.
    term.send("\x1b[F"); // End
    const end24 = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(end24).toContain("Metrics and units");
    expect(end24).toContain("KiB/s");
    expect(end24).toContain("no output");
    expect(end24).toContain("Expand or collapse tool output");
    expect(end24).toContain("20-32/32");

    term.send("j"); // Down at bottom clamps without overshooting
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("20-32/32");
    term.send("k"); // Up steps back cleanly by one row
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("19-31/32");

    // PageUp + Home navigate back to the top shortcut section.
    term.send("\x1b[5~"); // PageUp
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("6-18/32");
    term.send("\x1b[H"); // Home
    expect(extractHelpPanel(term.captureFrame(screen), 80).join("\n")).toContain("1-13/32");

    // Short 80x12 and very short 80x8 terminals drop spacers, stay in bounds, and reach the bottom.
    for (const [rows, maxPanelRows] of [
      [12, 9],
      [8, 6],
    ] as const) {
      term.resize(80, rows);
      term.send("\x1b[F"); // End
      const shortFrame = term.captureFrame(screen);
      const shortPanel = extractHelpPanel(shortFrame, 80);
      const shortPlain = shortPanel.join("\n");
      expect(shortFrame).toHaveLength(rows);
      expect(shortPanel.length).toBeLessThanOrEqual(maxPanelRows);
      expect(shortFrame[rows - 1]).toContain("F1 help");
      expect(shortPlain).toContain("Expand or collapse tool output");
      expect(shortPlain).toContain("/32");
      expect(shortPlain).toContain("Esc or F1 to close");
      for (const line of shortFrame) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      }
    }

    // At 45 rows (maxHeight=36, maxBodyLines=30): compact 29 lines fit without separators or scroll.
    term.resize(80, 45);
    const compactTall = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(compactTall).toContain("Compose and send");
    expect(compactTall).toContain("Metrics and units");
    expect(compactTall).toContain("Expand or collapse tool output");
    expect(compactTall).not.toContain("/32");
    expect(compactTall).not.toContain("/29");

    // At 50 rows (maxHeight=40, maxBodyLines=34): expanded 32 lines fit with blank separators.
    term.resize(80, 50);
    const roomyTall = extractHelpPanel(term.captureFrame(screen), 80).join("\n");
    expect(roomyTall).toContain("Compose and send");
    expect(roomyTall).toContain("Metrics and units");
    expect(roomyTall).toContain("Expand or collapse tool output");
    expect(roomyTall).not.toContain("/32");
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

          // Verify key terms remain fully intact even at 30 columns.
          const compact = joined.replace(/\s+/g, "");
          expect(compact).toContain("tok/sμp10p95");
          expect(compact).toContain("TTFT");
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
