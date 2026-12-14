/**
 * PenguinEditor full-width quiet neutral surface shading, native fallback, cursor/popup geometry,
 * and enhanced slash suggestion menu (match highlighting + narrow description wrapping).
 *
 * Scenarios:
 * - Given a capable terminal (`truecolor` or `256color`, dark or light `COLORFGBG` palette),
 *   `PenguinEditor` shades one padding row above, all content rows, and one padding row below
 *   across the full width (re-applying background after inner SGR resets and shifting subtly when
 *   unfocused), replaces cyan horizontal borders, and preserves `CURSOR_MARKER`, mouse click
 *   coordinates, and `↑`/`↓` scroll indicators on long drafts.
 * - Given `NO_COLOR=1`, `color: false`, `TERM=dumb`, `TERM=vt100`, `TERM=xterm`, or `FORCE_COLOR=1`,
 *   `PenguinEditor` falls back to native horizontal rules with zero background shading and zero
 *   ANSI SGR sequences when color is disabled.
 * - Given slash command suggestions in color mode, typing a prefix (`/mo`), fuzzy initials (`/sm`),
 *   or description query (`/shortcut`) highlights matched characters (name first, else description),
 *   preserves aligned plain descriptions at wide widths, never invents commands, and emits zero
 *   ANSI SGR codes under `NO_COLOR`.
 * - Given narrow terminal widths (24–40 cols) with English and Chinese slash descriptions, the
 *   rendered menu keeps option rows compact and stationary while wrapping the selected item's
 *   description in a reserved CJK-safe detail block below all options as selection moves, stays
 *   strictly within width, ignores clicks on detail/footer rows, and maps option clicks accurately.
 * - Given `@` workspace file completion and slash argument completion alongside shaded composer
 *   rendering, Pi editor completion confirmation (Tab/Enter) and popup geometry remain intact
 *   without composer shading bleeding into the popup rows.
 */
import {
  CURSOR_MARKER,
  TuiMainScreen,
  stripTerminalSequences,
  visibleWidth,
  type Terminal,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { PenguinAutocompleteProvider } from "../src/tui/screen/autocomplete.js";
import { PenguinEditor, type PenguinEditorOptions } from "../src/tui/screen/composer.js";
import {
  applyFullWidthBackground,
  detectComposerSurfaceMode,
  resolveComposerSurfaceBg,
} from "../src/tui/screen/composer-surface.js";
import { findMatchSpans } from "../src/tui/screen/slash-menu.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { ScreenSlashCommand } from "../src/tui/screen/types.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(): void {}
  stop(): void {}
  async drainInput(): Promise<void> {}
  write(): void {}
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}
}

function leftClick(x: number, y: number, width: number, height = 10): TuiMouseEvent {
  return {
    type: "click",
    button: "left",
    x,
    y,
    screenX: x,
    screenY: y,
    width,
    height,
    shift: false,
    ctrl: false,
    alt: false,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
}

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;
const ANSI_BG_RE = /\x1b\[48;(?:2|5);[0-9;]+m/;
const activeEditors: PenguinEditor[] = [];

function createEditor(options: {
  readonly columns?: number;
  readonly rows?: number;
  readonly color?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly commands?: readonly ScreenSlashCommand[];
  readonly workspacePaths?: readonly { readonly path: string; readonly isDirectory?: boolean }[];
  readonly editorOptions?: PenguinEditorOptions;
}) {
  const terminal = new FakeTerminal(options.columns ?? 80, options.rows ?? 24);
  const tui = new TuiMainScreen(terminal, true);
  const submitted: string[] = [];
  const editor = new PenguinEditor(
    tui,
    createScreenTheme(options.color ?? true),
    {},
    {
      autocompleteMaxVisible: 5,
      env: options.env,
      ...options.editorOptions,
    },
  );
  editor.focused = true;
  editor.onSubmit = (text) => submitted.push(text);
  if (options.commands || options.workspacePaths) {
    const provider = new PenguinAutocompleteProvider({
      commands: options.commands ?? [],
      remote: true,
      ...(options.workspacePaths ? { workspacePathProvider: () => options.workspacePaths! } : {}),
    });
    editor.setAutocompleteProvider(provider);
  }
  activeEditors.push(editor);
  return { editor, terminal, tui, submitted };
}

function sendChars(editor: PenguinEditor, text: string): void {
  for (const ch of text) {
    editor.handleInput(ch);
  }
}

afterEach(() => {
  while (activeEditors.length > 0) {
    activeEditors.pop()!.dispose();
  }
});

describe("PenguinEditor full-width composer surface shading and native fallback", () => {
  it("shades top/bottom padding and content rows across full width in capable terminals while preserving cursor, mouse, and scroll geometry", () => {
    const truecolorEnv = { TERM: "xterm-256color", COLORTERM: "truecolor" };
    const { editor } = createEditor({ color: true, env: truecolorEnv });
    editor.setPlaceholder("/ for commands");

    const lines = editor.render(60);
    // Exact 3-row geometry: 1 shaded top padding row + 1 prompt row + 1 shaded bottom padding row.
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(visibleWidth(line)).toBe(60);
      expect(line).toMatch(ANSI_BG_RE);
      expect(stripTerminalSequences(line)).not.toContain("─");
      // Never renders cyan horizontal rule dividers in capable terminals.
      expect(line).not.toContain("\x1b[36m─");
    }
    expect(stripTerminalSequences(lines[0]!).trim()).toBe("");
    expect(stripTerminalSequences(lines[2]!).trim()).toBe("");
    expect(stripTerminalSequences(lines[1]!).trimEnd()).toBe("› / for commands");

    // CURSOR_MARKER stays at exact column 2 on row 1, and background re-applies after inner SGR resets.
    const focusedBg = resolveComposerSurfaceBg(true, true, truecolorEnv)!;
    const markerIdx = lines[1]!.indexOf(CURSOR_MARKER);
    expect(markerIdx).toBeGreaterThan(-1);
    expect(visibleWidth(lines[1]!.slice(0, markerIdx))).toBe(2);
    expect(lines[1]!).toContain(`\x1b[0m${focusedBg}`);

    // Unfocus shifts to a quieter surface shade and drops CURSOR_MARKER.
    editor.focused = false;
    const unfocusedLines = editor.render(60);
    const unfocusedBg = resolveComposerSurfaceBg(true, false, truecolorEnv)!;
    expect(unfocusedBg).not.toBe(focusedBg);
    expect(unfocusedLines[0]).toContain(unfocusedBg);
    expect(unfocusedLines[1]).not.toContain(CURSOR_MARKER);

    // Mouse clicks still map across the 2-column `› ` gutter on row 1.
    editor.focused = true;
    editor.setText("abcdef");
    editor.render(60);
    editor.handleMouse(leftClick(4, 1, 60, 3));
    expect(editor.getCursor()).toEqual({ line: 0, col: 2 });

    // Long scrolled draft keeps quiet ↑ / ↓ scroll indicators inside the shaded top/bottom padding rows.
    const longDraft = Array.from({ length: 12 }, (_, i) => `line-${i + 1}`).join("\n");
    editor.setText(longDraft);
    const scrolledBottom = editor.render(48);
    expect(scrolledBottom[0]).toMatch(ANSI_BG_RE);
    expect(stripTerminalSequences(scrolledBottom[0]!)).toContain("↑");
    expect(stripTerminalSequences(scrolledBottom[0]!)).not.toContain("─");
    for (const line of scrolledBottom) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(48);
    }
    // Move cursor back to top line so bottom shaded padding shows quiet ↓ scroll indicator.
    for (let i = 0; i < 12; i += 1) editor.handleInput("\x1b[A");
    const scrolledTop = editor.render(48);
    expect(scrolledTop.at(-1)).toMatch(ANSI_BG_RE);
    expect(stripTerminalSequences(scrolledTop.at(-1)!)).toContain("↓");
    expect(stripTerminalSequences(scrolledTop.at(-1)!)).not.toContain("─");

    // 256-color (including Apple_Terminal and FORCE_COLOR=2/3) and light palettes resolve distinct quiet shades.
    expect(detectComposerSurfaceMode(true, { TERM: "xterm-256color" })).toBe("256color");
    expect(detectComposerSurfaceMode(true, { TERM_PROGRAM: "Apple_Terminal" })).toBe("256color");
    expect(detectComposerSurfaceMode(true, { FORCE_COLOR: "2" })).toBe("256color");
    expect(detectComposerSurfaceMode(true, { FORCE_COLOR: "3" })).toBe("truecolor");
    expect(resolveComposerSurfaceBg(true, true, { TERM: "xterm-256color" })).toBe("\x1b[48;5;236m");
    expect(resolveComposerSurfaceBg(true, false, { TERM: "xterm-256color" })).toBe(
      "\x1b[48;5;235m",
    );
    expect(
      resolveComposerSurfaceBg(true, true, { TERM: "xterm-256color", COLORFGBG: "0;15" }),
    ).toBe("\x1b[48;5;254m");
    expect(
      resolveComposerSurfaceBg(true, false, { TERM: "xterm-256color", COLORFGBG: "0;15" }),
    ).toBe("\x1b[48;5;255m");
    expect(
      resolveComposerSurfaceBg(true, true, {
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        COLORFGBG: "0;15",
      }),
    ).toBe("\x1b[48;2;238;238;240m");
    expect(
      resolveComposerSurfaceBg(true, false, {
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        COLORFGBG: "0;15",
      }),
    ).toBe("\x1b[48;2;244;244;246m");

    // Extended SGR color params containing `0` (256-color and truecolor) do not falsely re-inject background.
    const rgbLine = applyFullWidthBackground(
      "\x1b[38;2;0;0;0mrgb\x1b[38;5;0midx\x1b[0m",
      12,
      focusedBg,
    );
    expect(rgbLine).toContain("\x1b[38;2;0;0;0mrgb");
    expect(rgbLine).not.toContain(`\x1b[38;2;0;0;0m${focusedBg}`);
    expect(rgbLine).not.toContain(`\x1b[38;5;0m${focusedBg}`);
  });

  it("falls back to native horizontal rules on NO_COLOR, color=false, and low-color terminals", () => {
    for (const env of [
      { NO_COLOR: "1", TERM: "xterm-256color", COLORTERM: "truecolor" },
      { TERM: "dumb", COLORTERM: "truecolor" },
      { TERM: "vt100" },
      { TERM: "xterm" },
      { FORCE_COLOR: "1", TERM: "xterm-256color" },
      { FORCE_COLOR: "0", COLORTERM: "truecolor" },
    ]) {
      expect(detectComposerSurfaceMode(true, env)).toBe("native");
    }

    // NO_COLOR / color=false: plain rules, zero ANSI SGR codes at standard and tiny widths.
    const { editor: noColorEditor } = createEditor({
      color: false,
      env: { NO_COLOR: "1", TERM: "xterm-256color", COLORTERM: "truecolor" },
    });
    noColorEditor.setPlaceholder("/ for commands");
    for (const width of [60, 24, 8, 3]) {
      const lines = noColorEditor.render(width);
      for (const line of lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(line).not.toMatch(ANSI_SGR_RE);
      }
    }
    expect(noColorEditor.render(40)[0]).toBe("─".repeat(40));
    expect(noColorEditor.render(40)[2]).toBe("─".repeat(40));

    // Low-color (16-color) terminal with color=true keeps native rule dividers with zero 256/truecolor bg.
    const { editor: lowColorEditor } = createEditor({
      color: true,
      env: { TERM: "vt100" },
    });
    const lowColorLines = lowColorEditor.render(40);
    expect(lowColorLines[0]).toBe(`\x1b[36m${"─".repeat(40)}\x1b[0m`);
    expect(lowColorLines[2]).toBe(`\x1b[36m${"─".repeat(40)}\x1b[0m`);
    for (const line of lowColorLines) {
      expect(line).not.toMatch(ANSI_BG_RE);
    }
  });
});

describe("PenguinEditor enhanced slash suggestion menu", () => {
  const sampleCommands: readonly ScreenSlashCommand[] = [
    { name: "login", description: "Connect a provider or API key" },
    { name: "model", description: "Pick or switch the active model for this session" },
    { name: "scoped-models", description: "Choose ready models for Ctrl+P cycling" },
    { name: "hotkeys", description: "Show keyboard shortcuts" },
    { name: "help", description: "Show keyboard shortcuts" },
    { name: "settings", description: "Open quick settings menu" },
  ];

  it("highlights matched command and description characters without inventing commands or leaking ANSI on NO_COLOR", async () => {
    const env = { TERM: "xterm-256color", COLORTERM: "truecolor" };
    const { editor } = createEditor({ color: true, env, commands: sampleCommands });

    // Prefix match `/mo` highlights `mo` in `/model` and keeps popup rows unshaded below the composer.
    sendChars(editor, "/mo");
    await flushMicrotasks();
    const prefixLines = editor.render(80);
    const modelRow = prefixLines.find((line) => stripTerminalSequences(line).includes("/model"))!;
    expect(modelRow).toBeDefined();
    expect(modelRow).toContain("\x1b[1;36mmo\x1b[0m");
    expect(modelRow).not.toMatch(ANSI_BG_RE);
    // Composer itself remains shaded across rows 0..2 while popup starts cleanly at row 3.
    expect(prefixLines[0]).toMatch(ANSI_BG_RE);
    expect(prefixLines[2]).toMatch(ANSI_BG_RE);
    expect(prefixLines[3]).not.toMatch(ANSI_BG_RE);

    // Fuzzy initial match `/sm` highlights `s` and `m` in `/scoped-models`.
    editor.setText("");
    sendChars(editor, "/sm");
    await flushMicrotasks();
    const fuzzyLines = editor.render(80);
    const scopedRow = fuzzyLines.find((line) =>
      stripTerminalSequences(line).includes("/scoped-models"),
    )!;
    expect(scopedRow).toContain("\x1b[1;36ms\x1b[0m");
    expect(scopedRow).toContain("\x1b[1;36mm\x1b[0m");
    expect(findMatchSpans("scoped-models", "sm")).toEqual([
      { start: 0, end: 1 },
      { start: 7, end: 8 },
    ]);

    // Description-only match `/shortcut` highlights `shortcut` in the description column.
    editor.setText("");
    sendChars(editor, "/shortcut");
    await flushMicrotasks();
    const descLines = editor.render(80);
    const hotkeysRow = descLines.find((line) => stripTerminalSequences(line).includes("/hotkeys"))!;
    expect(hotkeysRow).toContain("\x1b[1;36mshortcut\x1b[0m");

    // Never invents unregistered commands: only the supplied commands appear on bare `/`.
    const { editor: subsetEditor } = createEditor({
      color: false,
      env: { NO_COLOR: "1" },
      commands: [{ name: "custom", description: "Only registered command" }],
    });
    sendChars(subsetEditor, "/");
    await flushMicrotasks();
    const subsetLines = subsetEditor.render(70);
    const subsetPlain = subsetLines.join("\n");
    expect(subsetPlain).toContain("/custom");
    expect(subsetPlain).not.toContain("/login");
    expect(subsetPlain).not.toContain("/model");
    for (const line of subsetLines) {
      expect(line).not.toMatch(ANSI_SGR_RE);
    }
  });

  it("wraps the selected item description cleanly at narrow widths for English and CJK and preserves mouse click mapping", async () => {
    const zhCommands: readonly ScreenSlashCommand[] = [
      {
        name: "model",
        description: "Pick or switch the active model for this session cleanly",
      },
      {
        name: "settings",
        description: "打开快捷设置菜单并管理模型、凭证与思考等级",
      },
      {
        name: "compact",
        description: "Compact current context",
      },
    ];

    const { editor } = createEditor({
      columns: 34,
      color: true,
      env: { TERM: "xterm-256color" },
      commands: zhCommands,
    });

    sendChars(editor, "/");
    await flushMicrotasks();

    // At width 34, all options stay compact on contiguous single lines while `/model`'s wrapped
    // description appears in the reserved detail block below all options (not interleaved).
    const narrowFirst = editor.render(34);
    for (const line of narrowFirst) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }
    const plainFirst = narrowFirst.map((l) => stripTerminalSequences(l).trimEnd());
    const menuFirst = plainFirst.slice(3);
    expect(menuFirst.slice(0, 3)).toEqual(["  → /model", "    /settings", "    /compact"]);
    const detailFirst = menuFirst.slice(3);
    expect(detailFirst[0]).toContain("Pick or switch");
    expect(
      detailFirst
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" "),
    ).toBe("Pick or switch the active model for this session cleanly");
    // Unselected item descriptions stay hidden on narrow widths until selected.
    expect(menuFirst.join("\n")).not.toContain("打开快捷设置菜单");

    // Moving Down selects `/settings`: option rows and total height stay stationary while the
    // detail block below all options wraps its Chinese CJK description safely within width 34.
    editor.handleInput("\x1b[B");
    const narrowSecond = editor.render(34);
    expect(narrowSecond).toHaveLength(narrowFirst.length);
    for (const line of narrowSecond) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }
    const menuSecond = narrowSecond.slice(3).map((l) => stripTerminalSequences(l).trimEnd());
    expect(menuSecond.slice(0, 3)).toEqual(["    /model", "  → /settings", "    /compact"]);
    const detailSecond = menuSecond.slice(3);
    expect(detailSecond.map((l) => l.trim()).join("")).toBe(
      "打开快捷设置菜单并管理模型、凭证与思考等级",
    );
    expect(menuSecond.join("\n")).not.toContain("Pick or switch");

    // Detail rows sit below all options and ignore clicks; clicking `/compact` selects `/compact`.
    const compactRowIdx = narrowSecond.findIndex((line) =>
      stripTerminalSequences(line).includes("/compact"),
    );
    const detailRowIdx = narrowSecond.findIndex((line) =>
      stripTerminalSequences(line).includes("打开快捷设置菜单"),
    );
    expect(compactRowIdx).toBe(5);
    expect(detailRowIdx).toBeGreaterThan(compactRowIdx);
    editor.handleMouse(leftClick(6, detailRowIdx, 34, narrowSecond.length));
    expect(editor.getText()).toBe("/");
    editor.handleMouse(leftClick(6, compactRowIdx, 34, narrowSecond.length));
    expect(editor.getText()).toBe("/compact ");

    // Scrolling > 5 commands renders scroll counter and side-by-side long descriptions wrap cleanly
    // in the detail block below options (zero ANSI on NO_COLOR).
    const manyCommands: readonly ScreenSlashCommand[] = [
      {
        name: "model",
        description:
          "Pick or switch the active model for this session with a long description that wraps cleanly across bounded lines",
      },
      { name: "plan" },
      ...Array.from({ length: 6 }, (_, i) => ({
        name: `extra-${i + 1}`,
        description: `Extra command ${i + 1}`,
      })),
    ];
    const { editor: scrollEditor } = createEditor({
      columns: 52,
      color: false,
      env: { NO_COLOR: "1" },
      commands: manyCommands,
    });
    sendChars(scrollEditor, "/");
    await flushMicrotasks();
    const scrolledMenu = scrollEditor.render(52);
    for (const line of scrolledMenu) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(52);
      expect(line).not.toMatch(ANSI_SGR_RE);
    }
    const scrolledPlain = scrolledMenu.join("\n");
    expect(scrolledPlain).toContain("(1/8)");
    expect(scrolledPlain).toContain("/plan");
    expect(scrolledPlain).toContain("…");
    const extra3Idx = scrolledMenu.findIndex((line) => line.includes("/extra-3"));
    const wrappedDetailIdx = scrolledMenu.findIndex((line) => line.includes("bounded lines"));
    expect(wrappedDetailIdx).toBeGreaterThan(extra3Idx);
    // Clicking the scroll footer or detail row is handled safely; clicking an option selects it.
    scrollEditor.handleMouse(leftClick(4, scrolledMenu.length - 1, 52, scrolledMenu.length));
    scrollEditor.handleMouse(leftClick(4, wrappedDetailIdx, 52, scrolledMenu.length));
    expect(scrollEditor.getText()).toBe("/");
    const extra2Idx = scrolledMenu.findIndex((line) => line.includes("/extra-2"));
    scrollEditor.handleMouse(leftClick(6, extra2Idx, 52, scrolledMenu.length));
    expect(scrollEditor.getText()).toBe("/extra-2 ");
  });

  it("shows full selected long command name at 80 cols and preserves recognizable suffixes via CJK-safe middle-ellipsis", async () => {
    const longCommands: readonly ScreenSlashCommand[] = [
      {
        name: "penguin-harness-shared-prefix-command-alpha",
        description: "Run alpha workflow",
      },
      {
        name: "penguin-harness-shared-prefix-command-beta",
        description: "Run beta workflow",
      },
      {
        name: "penguin-harness-extremely-long-shared-prefix-command-name-that-exceeds-eighty-columns-gamma",
        description: "Run gamma workflow",
      },
      {
        name: "工作区自动化检查流水线-前端构建验证",
        description: "检查前端构建",
      },
      {
        name: "工作区自动化检查流水线-后端服务部署",
        description: "检查后端部署",
      },
    ];

    const { editor } = createEditor({
      columns: 80,
      color: true,
      env: { TERM: "xterm-256color" },
      commands: longCommands,
    });

    sendChars(editor, "/");
    await flushMicrotasks();

    const lines80 = editor.render(80);
    for (const line of lines80) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
    const plain80 = lines80.map((l) => stripTerminalSequences(l).trimEnd());
    const menu80 = plain80.slice(3);
    const optionRows80 = menu80.slice(0, longCommands.length);
    const detailRows80 = menu80.slice(longCommands.length);
    // Option rows use a fixed-width label column with recognizable middle-ellipsized suffixes and
    // aligned side-by-side descriptions, while the full selected command name appears below options.
    expect(optionRows80[0]).toContain("→ ");
    expect(optionRows80[0]).toContain("…");
    expect(optionRows80[0]).toContain("command-alpha");
    expect(optionRows80[0]).toContain("Run alpha workflow");
    expect(optionRows80[1]).toContain("…");
    expect(optionRows80[1]).toContain("command-beta");
    expect(optionRows80[1]).toContain("Run beta workflow");
    expect(optionRows80[2]).toContain("…");
    expect(optionRows80[2]).toContain("columns-gamma");
    expect(optionRows80[2]).toContain("Run gamma workflow");
    expect(optionRows80[3]).toContain("…");
    expect(optionRows80[3]).toContain("前端构建验证");
    expect(optionRows80[3]).toContain("检查前端构建");
    expect(optionRows80[4]).toContain("…");
    expect(optionRows80[4]).toContain("后端服务部署");
    expect(optionRows80[4]).toContain("检查后端部署");
    expect(
      visibleWidth(optionRows80[0]!.slice(0, optionRows80[0]!.indexOf("Run alpha workflow"))),
    ).toBe(visibleWidth(optionRows80[1]!.slice(0, optionRows80[1]!.indexOf("Run beta workflow"))));
    expect(detailRows80).toHaveLength(1);
    expect(detailRows80[0]!.trim()).toBe("/penguin-harness-shared-prefix-command-alpha");

    // Moving down to the >80-col command keeps menu height stationary and shows a wider
    // middle-ellipsized command name in the detail row below options while preserving its suffix.
    editor.handleInput("\x1b[B");
    editor.handleInput("\x1b[B");
    const gammaLines = editor.render(80);
    expect(gammaLines).toHaveLength(lines80.length);
    for (const line of gammaLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
    const gammaMenu = gammaLines.slice(3).map((l) => stripTerminalSequences(l).trimEnd());
    const gammaSelected = gammaMenu[2]!;
    expect(gammaSelected).toContain("→ ");
    expect(gammaSelected).toContain("…");
    expect(gammaSelected).toContain("columns-gamma");
    expect(gammaSelected).toContain("Run gamma workflow");
    const gammaDetail = gammaMenu[longCommands.length]!;
    expect(gammaDetail).toContain("…");
    expect(gammaDetail).toContain("exceeds-eighty-columns-gamma");

    // Clicking the detail row below options does nothing; clicking the CJK option row selects it.
    editor.handleMouse(leftClick(6, gammaLines.length - 1, 80, gammaLines.length));
    expect(editor.getText()).toBe("/");
    const cjkRowIdx = gammaLines.findIndex((l) =>
      stripTerminalSequences(l).includes("前端构建验证"),
    );
    expect(cjkRowIdx).toBe(6);
    editor.handleMouse(leftClick(6, cjkRowIdx, 80, gammaLines.length));
    expect(editor.getText()).toBe("/工作区自动化检查流水线-前端构建验证 ");

    // Narrow width with suffix query highlights matched suffix characters and stays CJK-width safe.
    editor.setText("");
    sendChars(editor, "/验证");
    await flushMicrotasks();
    const narrowCjk = editor.render(26);
    for (const line of narrowCjk) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(26);
    }
    const matchedRow = narrowCjk.find((l) => stripTerminalSequences(l).includes("→ "))!;
    expect(stripTerminalSequences(matchedRow)).toContain("…");
    expect(stripTerminalSequences(matchedRow)).toContain("验证");
    expect(matchedRow).toContain("\x1b[1;36m验证\x1b[0m");
  });

  it("keeps @ workspace path completion and slash argument completion working cleanly alongside composer shading", async () => {
    const { editor, submitted } = createEditor({
      color: true,
      env: { TERM: "xterm-256color", COLORTERM: "truecolor" },
      commands: [
        {
          name: "thinking",
          description: "Set thinking level",
          getArgumentCompletions: (prefix) =>
            ["low", "high"]
              .filter((v) => v.startsWith(prefix))
              .map((value) => ({ value, description: `level ${value}` })),
        },
      ],
      workspacePaths: [{ path: "src/composer.ts" }, { path: "src/index.ts" }],
    });

    // Slash command + Tab + argument completion + Enter submit.
    sendChars(editor, "/th");
    await flushMicrotasks();
    editor.handleInput("\t");
    expect(editor.getText()).toBe("/thinking ");
    sendChars(editor, "hi");
    editor.handleInput("\t");
    await flushMicrotasks();
    expect(editor.getText()).toBe("/thinking high");
    editor.handleInput("\r");
    expect(submitted).toEqual(["/thinking high"]);

    // `@` workspace file completion works and stays unshaded below the shaded composer.
    sendChars(editor, "inspect @comp");
    editor.handleInput("\t");
    await flushMicrotasks();
    expect(editor.getText()).toBe("inspect @src/composer.ts ");
  });
});
