/**
 * Codex-inspired TUI transcript typography, adaptive surface shading, semantic Markdown
 * roles, syntax highlighting, row-aware list spacing, borderless/fallback tables, and
 * streaming/resize table stability.
 *
 * Scenarios:
 * - Given regular, multi-line, timestamped, and EN/ZH steering user messages across truecolor
 *   dark/light, 256-color dark/light, basic 16-color, and NO_COLOR themes, user text stays
 *   regular weight (never whole-bold) with a subtle full-row background and horizontal gutter
 *   on 256/truecolor, omits background codes on basic terminals, and emits zero escapes under
 *   NO_COLOR while preserving steering and timestamps.
 * - Given composer lines containing inner ANSI resets and `CURSOR_MARKER`, `shadeSurfaceLine`
 *   and `shadeSurfaceLines` pad to width, re-apply subtle dark/light backgrounds across resets,
 *   degrade cleanly on basic terminals, and keep `CURSOR_MARKER` intact under NO_COLOR; env
 *   detectors classify depth and appearance without querying the terminal.
 * - Given Markdown headings, inline code, links, list bullets/numbers, and emphasis across dark,
 *   light, and basic themes, rendered output applies distinct theme-aware role colors; under
 *   NO_COLOR (even with OSC 8 hyperlink capabilities enabled), zero escape sequences leak and
 *   link URLs remain visible.
 * - Given fenced TS/JS, Python, shell, diff/patch, and unknown code blocks across dark, light,
 *   and basic themes, syntax coloring highlights language tokens cleanly without miscoloring
 *   property access or string contents, retains diff coloring (including native basic ANSI codes),
 *   leaves unknown languages plain, and emits zero ANSI under NO_COLOR.
 * - Given tight lists whose items fit on one row at wide widths and wrap across multiple actual
 *   rows at narrower widths (including nested lists and CJK prose), compact single-row items
 *   stay unspaced while multi-row items gain breathing room without double blank gaps.
 * - Given Markdown tables with inline styles, links, alignment, `<br>`, and CJK content, wide
 *   renders use natural widths, bold headers, low-contrast horizontal rules, and zero outer box
 *   chrome; narrow fragmented grids fall back to labeled records preserving links, inline
 *   styles, column budgets, and NO_COLOR cleanliness.
 * - Given a streaming assistant message with a growing Markdown table (partial header/delimiter,
 *   widening columns, trailing bare pipe, then settling followed by prose), settled prefix and
 *   settled table blocks reuse exact cached line references while the mutable tail table
 *   recomputes cleanly, and resizing wide <-> narrow mid-stream or after completion leaves zero
 *   stale or duplicate rows.
 */
import {
  CURSOR_MARKER,
  getCapabilities,
  setCapabilities,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { TranscriptMarkdown } from "../src/tui/screen/markdown/renderer.js";
import {
  createScreenTheme,
  detectColorDepth,
  detectTerminalAppearance,
  shadeSurfaceLine,
  shadeSurfaceLines,
  type ScreenTheme,
} from "../src/tui/screen/theme.js";
import { TranscriptView } from "../src/tui/screen/transcript.js";
import type { ScreenLocale, TranscriptItem } from "../src/tui/screen/types.js";

const BOX_CHROME_RE = /[┌┐└┘│├┤┬┴┼]/;

function makeTranscript(theme: ScreenTheme, locale: ScreenLocale = "en"): TranscriptView {
  return new TranscriptView(null, {
    theme,
    copy: getScreenCopy(locale),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
}

const savedCapabilities = { ...getCapabilities() };

afterEach(() => {
  setCapabilities({ ...savedCapabilities });
});

describe("TUI transcript typography, shading, Markdown semantics, syntax, lists, and tables", () => {
  it("renders regular-weight user prompts with adaptive full-row shading, gutter, steering, timestamps, and clean basic/NO_COLOR fallbacks", () => {
    const items: TranscriptItem[] = [
      {
        id: "u1",
        kind: "user",
        text: "Explain caching.\n\nKeep it brief.\n\n",
        timestamp: "14:05",
      },
      { id: "u2", kind: "user", text: "focus on invalidation", steering: true },
    ];

    const darkTrue = createScreenTheme(true, {
      env: { COLORTERM: "truecolor", COLORFGBG: "15;0" },
    });
    const darkView = makeTranscript(darkTrue);
    darkView.setItems(items);
    const darkLines = darkView.render(72);

    // Three shaded rows for u1 (line 1, internal blank line, line 3), unshaded gap, shaded u2, unshaded gap.
    expect(darkLines).toHaveLength(6);
    for (const idx of [0, 1, 2, 4]) {
      expect(darkLines[idx]).toContain("\x1b[48;2;48;52;60m");
      expect(visibleWidth(darkLines[idx]!)).toBe(72);
    }
    expect(darkLines[3]).toBe("");
    expect(darkLines[5]).toBe("");

    // User body text is regular weight (no \x1b[1m around user prose), while marker keeps bold cyan.
    expect(darkLines[0]).toContain("\x1b[1;36m›\x1b[0m\x1b[48;2;48;52;60m Explain caching.");
    expect(darkLines[0]).not.toContain("\x1b[1mExplain caching.");
    expect(darkLines[0]).toContain("\x1b[2m14:05\x1b[0m\x1b[48;2;48;52;60m \x1b[0m");
    expect(stripTerminalSequences(darkLines[0]!)).toMatch(/^ › Explain caching\.\s+14:05 $/);
    expect(stripTerminalSequences(darkLines[2]!)).toMatch(/^   Keep it brief\.\s+$/);
    expect(stripTerminalSequences(darkLines[4]!)).toMatch(/^ » Steer: focus on invalidation\s+$/);

    // Light truecolor terminal uses a distinct light surface tint.
    const lightTrue = createScreenTheme(true, {
      env: { COLORTERM: "truecolor", COLORFGBG: "0;15" },
    });
    const lightView = makeTranscript(lightTrue);
    lightView.setItems(items);
    const lightRendered = lightView.render(72);
    expect(lightRendered[0]).toContain("\x1b[48;2;236;238;242m");
    expect(lightRendered[0]).not.toContain("\x1b[48;2;48;52;60m");
    expect(visibleWidth(lightRendered[0]!)).toBe(72);

    // 256-color dark & light use calibrated xterm-256 surface indices.
    const dark256 = createScreenTheme(true, {
      env: { TERM: "xterm-256color", TERM_PROGRAM: "Apple_Terminal" },
    });
    const dark256View = makeTranscript(dark256);
    dark256View.setItems([items[0]!]);
    expect(dark256View.render(60)[0]).toContain("\x1b[48;5;236m");

    const light256 = createScreenTheme(true, {
      env: { TERM: "xterm-256color", COLORFGBG: "0;7" },
    });
    const light256View = makeTranscript(light256);
    light256View.setItems([items[0]!]);
    expect(light256View.render(60)[0]).toContain("\x1b[48;5;254m");

    // Basic 16-color terminal preserves foreground accent/dim without harsh background codes.
    const basicTheme = createScreenTheme(true, { env: { TERM: "xterm" } });
    const basicView = makeTranscript(basicTheme);
    basicView.setItems(items);
    const basicLines = basicView.render(72);
    expect(basicLines[0]).toContain("\x1b[1;36m›\x1b[0m Explain caching.");
    expect(basicLines[0]).toContain("\x1b[2m14:05\x1b[0m");
    expect(basicLines.join("\n")).not.toMatch(/\x1b\[(?:4[0-8]|10[0-7])(?:;|m)/);
    expect(basicLines[1]).toBe("");

    // NO_COLOR emits zero escape sequences and preserves Chinese steering + timestamp + CJK width bounds.
    const noColorView = makeTranscript(createScreenTheme(false), "zh");
    noColorView.setItems([
      {
        id: "zh1",
        kind: "user",
        text: "检查缓存失效策略与中文宽字符对齐",
        steering: true,
        timestamp: "09:30",
      },
    ]);
    const zhLines = noColorView.render(56);
    expect(zhLines.join("\n")).not.toContain("\x1b");
    expect(zhLines.join("\n")).toContain("» 插话:");
    expect(zhLines.join("\n")).toContain("09:30");
    for (const line of zhLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(56);
    }
    const zhNarrowLines = noColorView.render(28);
    expect(zhNarrowLines.join("\n")).not.toContain("\x1b");
    for (const line of zhNarrowLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(28);
    }

    // Ultra-narrow width collapses horizontal gutter without overflowing.
    for (const line of darkView.render(4)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(4);
    }
  });

  it("exports adaptive surface shading helpers preserving CURSOR_MARKER and detects color depth/appearance from env alone", () => {
    expect(detectColorDepth(false, { COLORTERM: "truecolor" })).toBe("none");
    expect(detectColorDepth(true, { COLORTERM: "truecolor" })).toBe("truecolor");
    expect(detectColorDepth(true, { TERM: "screen-256color", COLORTERM: "truecolor" })).toBe("256");
    expect(detectColorDepth(true, { TERM: "screen-direct" })).toBe("truecolor");
    expect(detectColorDepth(true, { TERM: "xterm-256color", TERM_PROGRAM: "Apple_Terminal" })).toBe(
      "256",
    );
    expect(detectColorDepth(true, { TERM: "vt100" })).toBe("basic");
    expect(detectColorDepth(true, { TERM: "xterm" })).toBe("basic");
    expect(detectColorDepth(true, { FORCE_COLOR: "3", TERM: "xterm" })).toBe("truecolor");
    expect(detectColorDepth(true, { FORCE_COLOR: "2", TERM: "xterm" })).toBe("256");

    expect(detectTerminalAppearance({})).toBe("dark");
    expect(detectTerminalAppearance({ COLORFGBG: "15;0" })).toBe("dark");
    expect(detectTerminalAppearance({ COLORFGBG: "0;15" })).toBe("light");
    expect(detectTerminalAppearance({ COLORFGBG: "0;default;7" })).toBe("light");
    expect(detectTerminalAppearance({ COLORFGBG: "15;235" })).toBe("dark");
    expect(detectTerminalAppearance({ COLORFGBG: "0;253" })).toBe("light");

    const darkTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const composerRow = ` ${darkTheme.accentBold("›")} ${CURSOR_MARKER}${darkTheme.placeholder("Ask Penguin")}`;
    const shaded = shadeSurfaceLine(composerRow, 40, darkTheme);
    expect(visibleWidth(shaded)).toBe(40);
    expect(shaded).toContain(CURSOR_MARKER);
    expect(shaded).toContain("\x1b[48;2;48;52;60m");
    // Background re-applies right after inner SGR resets so shading stays continuous across the row.
    expect(shaded).toContain("\x1b[0m\x1b[48;2;48;52;60m");

    const block = shadeSurfaceLines(["", composerRow, ""], 40, darkTheme);
    expect(block).toHaveLength(3);
    for (const row of block) {
      expect(visibleWidth(row)).toBe(40);
      expect(row).toContain("\x1b[48;2;48;52;60m");
    }

    // Basic terminal skips background shading while retaining foreground accents and CURSOR_MARKER.
    const basicTheme = createScreenTheme(true, { colorDepth: "basic" });
    const basicRow = shadeSurfaceLine(composerRow, 40, basicTheme);
    expect(basicRow).toContain(CURSOR_MARKER);
    expect(basicRow).not.toMatch(/\x1b\[48;/);

    // NO_COLOR strips SGR escapes while still keeping CURSOR_MARKER for hardware IME placement.
    const noColorTheme = createScreenTheme(false);
    const noColorRow = shadeSurfaceLine(
      ` \x1b[36m›\x1b[0m ${CURSOR_MARKER}你好世界`,
      12,
      noColorTheme,
    );
    expect(noColorRow).toContain(CURSOR_MARKER);
    expect(noColorRow.replace(CURSOR_MARKER, "")).not.toContain("\x1b");
    expect(visibleWidth(noColorRow)).toBeLessThanOrEqual(12);
  });

  it("applies theme-aware semantic Markdown colors across dark, light, and basic themes and leaks zero escapes under NO_COLOR", () => {
    setCapabilities({ images: null, trueColor: true, hyperlinks: false });
    const darkTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const sample = [
      "# Main Heading",
      "",
      "## Section Heading",
      "",
      "Use `createScreenTheme`, **bold emphasis**, and [Penguin Docs](https://penguin.ooo/docs).",
      "",
      "- First bullet",
      "1. First numbered",
    ].join("\n");

    const rendered = new TranscriptMarkdown(sample, darkTheme).render(90).join("\n");

    // Distinct dark truecolor headings (H1 bold+underline, H2 bold), inline code, rose bold,
    // blue underlined link + muted URL, and distinct unordered/ordered list markers.
    expect(rendered).toContain("\x1b[1;38;2;255;158;100m\x1b[4mMain Heading\x1b[24m\x1b[22;39m");
    expect(rendered).toContain("\x1b[1;38;2;245;194;142mSection Heading\x1b[22;39m");
    expect(rendered).toContain("\x1b[38;2;134;228;146mcreateScreenTheme\x1b[39m");
    expect(rendered).toContain("\x1b[1;38;2;245;142;182mbold emphasis\x1b[22;39m");
    expect(rendered).toContain("\x1b[38;2;122;186;255m\x1b[4mPenguin Docs\x1b[24m\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;146;166;202m (https://penguin.ooo/docs)\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;118;224;196m- \x1b[39mFirst bullet");
    expect(rendered).toContain("\x1b[38;2;194;168;248m1. \x1b[39mFirst numbered");

    // Light truecolor theme uses calibrated high-contrast light-background role colors.
    const lightTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" });
    const lightOut = new TranscriptMarkdown(sample, lightTheme).render(90).join("\n");
    expect(lightOut).toContain("\x1b[1;38;2;176;58;0m\x1b[4mMain Heading\x1b[24m\x1b[22;39m");
    expect(lightOut).toContain("\x1b[1;38;2;194;88;12mSection Heading\x1b[22;39m");
    expect(lightOut).toContain("\x1b[38;2;22;124;54mcreateScreenTheme\x1b[39m");
    expect(lightOut).toContain("\x1b[1;38;2;184;34;100mbold emphasis\x1b[22;39m");
    expect(lightOut).toContain("\x1b[38;2;12;96;212m\x1b[4mPenguin Docs\x1b[24m\x1b[39m");
    expect(lightOut).toContain("\x1b[38;2;12;128;106m- \x1b[39mFirst bullet");
    expect(lightOut).toContain("\x1b[38;2;106;64;194m1. \x1b[39mFirst numbered");

    // Basic 16-color terminal falls back to native SGR foreground colors.
    const basicTheme = createScreenTheme(true, { colorDepth: "basic" });
    const basicOut = new TranscriptMarkdown(sample, basicTheme).render(90).join("\n");
    expect(basicOut).toContain("\x1b[1;33m\x1b[4mMain Heading\x1b[24m\x1b[22;39m");
    expect(basicOut).toContain("\x1b[1;33mSection Heading\x1b[22;39m");
    expect(basicOut).toContain("\x1b[32mcreateScreenTheme\x1b[39m");
    expect(basicOut).toContain("\x1b[1;35mbold emphasis\x1b[22;39m");
    expect(basicOut).toContain("\x1b[34m\x1b[4mPenguin Docs\x1b[24m\x1b[39m");
    expect(basicOut).toContain("\x1b[36m- \x1b[39mFirst bullet");
    expect(basicOut).toContain("\x1b[35m1. \x1b[39mFirst numbered");

    // Under NO_COLOR, even when terminal capabilities advertise OSC 8 hyperlinks, emit zero escapes
    // and keep the link target visible in plain text.
    setCapabilities({ images: null, trueColor: true, hyperlinks: true });
    const noColorMd = new TranscriptMarkdown(sample, createScreenTheme(false));
    const plainOut = noColorMd.render(90).join("\n");
    expect(plainOut).not.toContain("\x1b");
    expect(plainOut).toContain("Penguin Docs (https://penguin.ooo/docs)");
    expect(plainOut).toContain("createScreenTheme");
  });

  it("highlights TS/JS, Python, shell, and diff fenced blocks across dark, light, and basic themes, ignores unknown languages, and respects NO_COLOR", () => {
    const darkTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const sample = [
      "```ts",
      "// 中文注释",
      "export async function load(port: number = 4123): Promise<string> {",
      "  const ok = true && obj.default;",
      "  /* multi-line",
      "     block comment */",
      "  return `ready // ${port}`;",
      "}",
      "```",
      "",
      "```python",
      "@dataclass",
      "def greet(name: str) -> str:",
      '    """多行说明',
      '    第二行"""',
      '    return f"hi {name}"  # note',
      "```",
      "",
      "```bash",
      'export API_URL="https://example.com/$ENV_NAME"',
      'if curl --silent -f "$API_URL"; then echo foo#bar; fi # done',
      "```",
      "",
      "```diff",
      "diff --git a/a.ts b/a.ts",
      "@@ -1,2 +1,2 @@",
      "-old()",
      "+new()",
      " context",
      "```",
      "",
      "```plain",
      "const untouched = 1;",
      "```",
    ].join("\n");

    const rendered = new TranscriptMarkdown(sample, darkTheme).render(90).join("\n");

    // TS/JS (dark truecolor): comment, keyword, type/symbol, number/bool, string; property .default stays plain.
    expect(rendered).toContain("\x1b[38;2;147;153;178m// 中文注释\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;203;166;247mexport\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;137;220;235mnumber\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;250;179;135m4123\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;250;179;135mtrue\x1b[39m");
    expect(rendered).toContain("obj.default");
    expect(rendered).not.toMatch(/obj\.\x1b\[[^m]*mdefault/);
    expect(rendered).toContain("\x1b[38;2;147;153;178m     block comment */\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;166;227;161m`ready // ${port}`\x1b[39m");

    // Python: decorator, keyword, builtin type, triple string, comment.
    expect(rendered).toContain("\x1b[38;2;137;220;235m@dataclass\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;203;166;247mdef\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;137;220;235mstr\x1b[39m");
    expect(rendered).toContain('\x1b[38;2;166;227;161m    第二行"""\x1b[39m');
    expect(rendered).toContain("\x1b[38;2;147;153;178m# note\x1b[39m");

    // Shell: keyword, env var / $VAR / flags, foo#bar not treated as comment, trailing comment.
    expect(rendered).toContain(
      "\x1b[38;2;203;166;247mexport\x1b[39m \x1b[38;2;137;220;235mAPI_URL\x1b[39m=",
    );
    expect(rendered).toContain("\x1b[38;2;137;220;235m$ENV_NAME\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;137;220;235m--silent\x1b[39m");
    expect(rendered).toContain("foo#bar;");
    expect(rendered).toContain("\x1b[38;2;147;153;178m# done\x1b[39m");

    // Diff (dark truecolor): bold header + themed hunk, remove, add, and muted context.
    expect(rendered).toContain("\x1b[1mdiff --git a/a.ts b/a.ts\x1b[0m");
    expect(rendered).toContain("\x1b[38;2;137;220;235m@@ -1,2 +1,2 @@\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;243;139;168m-old()\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;166;227;161m+new()\x1b[39m");
    expect(rendered).toContain("\x1b[38;2;147;153;178m context\x1b[39m");

    // Unknown language stays unhighlighted.
    expect(rendered).toContain("  const untouched = 1;");

    // Light truecolor uses light-calibrated syntax and diff colors.
    const lightRendered = new TranscriptMarkdown(
      sample,
      createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" }),
    )
      .render(90)
      .join("\n");
    expect(lightRendered).toContain("\x1b[38;2;136;57;239mexport\x1b[39m");
    expect(lightRendered).toContain("\x1b[38;2;18;126;134m@@ -1,2 +1,2 @@\x1b[39m");
    expect(lightRendered).toContain("\x1b[38;2;207;34;46m-old()\x1b[39m");
    expect(lightRendered).toContain("\x1b[38;2;26;127;55m+new()\x1b[39m");

    // Basic 16-color uses native ANSI syntax and diff codes.
    const basicRendered = new TranscriptMarkdown(
      sample,
      createScreenTheme(true, { colorDepth: "basic" }),
    )
      .render(90)
      .join("\n");
    expect(basicRendered).toContain("\x1b[35mexport\x1b[39m");
    expect(basicRendered).toContain("\x1b[90m// 中文注释\x1b[39m");
    expect(basicRendered).toContain("\x1b[1mdiff --git a/a.ts b/a.ts\x1b[0m");
    expect(basicRendered).toContain("\x1b[36m@@ -1,2 +1,2 @@\x1b[39m");
    expect(basicRendered).toContain("\x1b[31m-old()\x1b[39m");
    expect(basicRendered).toContain("\x1b[32m+new()\x1b[39m");

    // NO_COLOR produces zero ANSI across every language.
    const noColorOut = new TranscriptMarkdown(sample, createScreenTheme(false))
      .render(90)
      .join("\n");
    expect(noColorOut).not.toContain("\x1b");
  });

  it("refines tight list spacing from actual rendered rows per item across widths, nested lists, and CJK text", () => {
    const theme = createScreenTheme(false);
    const listMd = [
      "- First item explains how terminal width controls wrapping",
      "- Second item describes borderless table rendering cleanly",
      "- Third item checks compact rhythm",
    ].join("\n");

    const md = new TranscriptMarkdown(listMd, theme);

    // Wide width: every item fits on 1 actual row -> tight with zero blank lines.
    const wide = md.render(90);
    expect(wide).toEqual([
      "- First item explains how terminal width controls wrapping",
      "- Second item describes borderless table rendering cleanly",
      "- Third item checks compact rhythm",
    ]);

    // Narrower width: first two items wrap to >= 2 actual rows -> blank lines inserted cleanly, no triple newlines.
    const narrow = md.render(34);
    const narrowText = narrow.join("\n");
    expect(narrowText).toContain("\n\n- Second item");
    expect(narrowText).toContain("\n\n- Third item");
    expect(narrowText).not.toContain("\n\n\n");
    for (const line of narrow) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }

    // Nested list: short sub-items remain compact while multi-row parent groups separate cleanly.
    const nested = new TranscriptMarkdown(
      ["- 中文分组一", "  - 子项甲", "  - 子项乙", "- 中文分组二", "  - 子项丙"].join("\n"),
      theme,
    ).render(40);
    expect(nested).toEqual([
      "- 中文分组一",
      "  - 子项甲",
      "  - 子项乙",
      "",
      "- 中文分组二",
      "  - 子项丙",
    ]);
    for (const line of nested) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(40);
    }
  });

  it("renders borderless natural-width Markdown tables with low-contrast rules, preserves inline styles/links, and falls back to labeled records on narrow fragmented grids", () => {
    setCapabilities({ images: null, trueColor: true, hyperlinks: false });
    const theme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });

    const compactTable = [
      "| Service | Port | Docs |",
      "| :--- | ---: | :--- |",
      "| `api` | **4123** | [Guide](https://penguin.ooo/guide) |",
      "| `worker` | 9000 | _ready_<br>ok |",
    ].join("\n");

    const md = new TranscriptMarkdown(compactTable, theme);
    const wideLines = md.render(100);
    const wideRaw = wideLines.join("\n");
    const widePlain = stripTerminalSequences(wideRaw);

    // Zero outer box characters anywhere.
    expect(widePlain).not.toMatch(BOX_CHROME_RE);
    // Natural width (significantly narrower than 100-col viewport) with themed low-contrast horizontal rule.
    const ruleLine = wideLines[1]!;
    expect(ruleLine).toContain("\x1b[38;2;112;124;154m─");
    expect(visibleWidth(ruleLine)).toBeLessThan(70);
    // Themed bold headers, green inline code, rose bold emphasis, italic, blue underlined link + URL.
    expect(wideLines[0]).toContain("\x1b[1;38;2;246;216;132mService");
    expect(wideRaw).toContain("\x1b[38;2;134;228;146mapi\x1b[39m");
    expect(wideRaw).toContain("\x1b[1;38;2;245;142;182m4123\x1b[22;39m");
    expect(wideRaw).toContain("\x1b[38;2;122;186;255m\x1b[4mGuide\x1b[24m\x1b[39m");
    expect(wideRaw).toContain("https://penguin.ooo/guide");
    expect(wideRaw).toContain("\x1b[3mready\x1b[23m");
    // Multi-line row (<br>) triggers a low-contrast divider between data rows.
    const ruleCount = wideLines.filter((line) => /^─+$/.test(stripTerminalSequences(line))).length;
    expect(ruleCount).toBe(2);

    // Light truecolor table uses light-calibrated header and rule colors.
    const lightTableLines = new TranscriptMarkdown(
      compactTable,
      createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" }),
    ).render(100);
    expect(lightTableLines[0]).toContain("\x1b[1;38;2;142;96;0mService");
    expect(lightTableLines[1]).toContain("\x1b[38;2;142;150;168m─");

    // Single-line compact table keeps body rows tight with only the header horizontal rule.
    const singleLineTable = [
      "| Key | Value |",
      "| --- | --- |",
      "| mode | local |",
      "| port | 4123 |",
    ].join("\n");
    const singleLines = new TranscriptMarkdown(singleLineTable, theme).render(80);
    expect(singleLines).toHaveLength(4);
    expect(singleLines.filter((line) => /^─+$/.test(stripTerminalSequences(line)))).toHaveLength(1);
    expect(stripTerminalSequences(singleLines.join("\n"))).not.toMatch(BOX_CHROME_RE);

    // Narrow fragmented 4-column CJK + link grid falls back to labeled records preserving inline styles & links.
    const wideGridSource = [
      "| 组件 | 状态 | 接口 | 文档说明 |",
      "| --- | --- | --- | --- |",
      "| `server` | **运行中** | `/api/sessions` | 查看 [接口文档](https://penguin.ooo/api) 获取详情 |",
      "| `cli` | 就绪 | `tui` | 主屏终端交互与渲染 |",
    ].join("\n");

    const narrowMd = new TranscriptMarkdown(wideGridSource, theme);
    const narrowLines = narrowMd.render(34);
    const narrowRaw = narrowLines.join("\n");
    const narrowPlain = stripTerminalSequences(narrowRaw);

    expect(narrowPlain).not.toMatch(BOX_CHROME_RE);
    expect(narrowPlain).toContain("组件: server");
    expect(narrowPlain).toContain("状态: 运行中");
    expect(narrowPlain).toContain("接口: /api/sessions");
    expect(narrowPlain).toContain("文档说明:");
    expect(narrowPlain).toContain("接口文档");
    expect(narrowPlain).toContain("组件: cli");
    // Themed record header, inline code, bold emphasis, and underlined link preserved inside fallback records.
    expect(narrowRaw).toContain("\x1b[1;38;2;246;216;132m组件:\x1b[22;39m");
    expect(narrowRaw).toContain("\x1b[38;2;134;228;146mserver\x1b[39m");
    expect(narrowRaw).toContain("\x1b[1;38;2;245;142;182m运行中\x1b[22;39m");
    expect(narrowRaw).toContain("\x1b[38;2;122;186;255m\x1b[4m接口文档\x1b[24m\x1b[39m");
    // Low-contrast divider separates record 1 and record 2.
    expect(narrowLines.some((line) => line.includes("\x1b[38;2;112;124;154m─"))).toBe(true);
    for (const line of narrowLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }

    // NO_COLOR narrow fallback emits zero escapes.
    const narrowNoColor = new TranscriptMarkdown(wideGridSource, createScreenTheme(false)).render(
      34,
    );
    expect(narrowNoColor.join("\n")).not.toContain("\x1b");
    for (const line of narrowNoColor) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }
  });

  it("retains a streaming table as mutable until stable and avoids stale or duplicate rows across resizes", () => {
    const theme = createScreenTheme(false);
    const view = makeTranscript(theme);

    // Tick 1: settled intro paragraph + partial table header/delimiter (not yet a GFM table).
    view.setItems([
      {
        id: "a1",
        kind: "assistant",
        streaming: true,
        text: "Report summary:\n\n| Service | Region | Latency | Endpoint |\n| ---",
      },
    ]);
    const tick1 = view.render(84);
    expect(tick1[0]).toBe("Report summary:");

    // Tick 2: real table emerges with 1 row + trailing bare pipe mid-stream (ghost row suppressed).
    view.upsertItem({
      id: "a1",
      kind: "assistant",
      streaming: true,
      text: [
        "Report summary:",
        "",
        "| Service | Region | Latency | Endpoint |",
        "| --- | --- | --- | --- |",
        "| api | us-east | 12ms | https://api.penguin.ooo/v1 |",
        "|",
      ].join("\n"),
    });
    const tick2 = view.render(84);
    // Settled intro paragraph keeps exact string identity; header appears exactly once; no ghost pipe row.
    expect(tick2[0]).toBe(tick1[0]);
    const tick2Plain = tick2.join("\n");
    expect(tick2Plain.match(/Service/g)).toHaveLength(1);
    expect(tick2Plain).not.toMatch(BOX_CHROME_RE);

    // Tick 3: second row widens columns -> table recomputes cleanly in place with zero stale narrow rows.
    const withTwoRows = [
      "Report summary:",
      "",
      "| Service | Region | Latency | Endpoint |",
      "| --- | --- | --- | --- |",
      "| api | us-east | 12ms | https://api.penguin.ooo/v1 |",
      "| realtime-gateway | ap-southeast | 28ms | https://stream.penguin.ooo/events |",
    ].join("\n");
    view.upsertItem({ id: "a1", kind: "assistant", streaming: true, text: withTwoRows });
    const tick3Wide = view.render(84);
    expect(tick3Wide[0]).toBe(tick1[0]);
    expect(tick3Wide.join("\n").match(/https:\/\/api\.penguin\.ooo\/v1/g)).toHaveLength(1);
    expect(tick3Wide.join("\n").match(/realtime-gateway/g)).toHaveLength(1);

    // Mid-stream resize wide -> narrow (labeled records) -> wide (grid): zero stale or duplicate rows.
    const tick3Narrow = view.render(34);
    const tick3NarrowText = tick3Narrow.join("\n");
    expect(tick3NarrowText).toContain("Service: api");
    expect(tick3NarrowText).toContain("Service: realtime-gateway");
    expect(tick3NarrowText.match(/realtime-gateway/g)).toHaveLength(1);
    for (const line of tick3Narrow) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }

    const tick3BackWide = view.render(84);
    expect(tick3BackWide).toEqual(tick3Wide);

    // Tick 4: concluding paragraph arrives -> table stabilizes and settles into cache.
    const withOutro = `${withTwoRows}\n\nNext step: verify`;
    view.upsertItem({ id: "a1", kind: "assistant", streaming: true, text: withOutro });
    const tick4 = view.render(84);

    // Tick 5: trailing paragraph streams more text -> settled table rows keep exact string identity.
    view.upsertItem({
      id: "a1",
      kind: "assistant",
      streaming: true,
      text: `${withOutro} all checks.`,
    });
    const tick5 = view.render(84);
    const tableRowIdx = tick4.findIndex((line) => line.includes("realtime-gateway"));
    expect(tableRowIdx).toBeGreaterThan(0);
    expect(tick5[tableRowIdx]).toBe(tick4[tableRowIdx]);

    // Tick 6: streaming completes and terminal resizes narrow -> wide -> narrow cleanly.
    view.upsertItem({
      id: "a1",
      kind: "assistant",
      streaming: false,
      text: `${withOutro} all checks.`,
    });
    const settledWide = view.render(84);
    const settledNarrow = view.render(34);
    const settledWideAgain = view.render(84);
    expect(settledWideAgain).toEqual(settledWide);
    expect(settledNarrow.join("\n").match(/Service: api/g)).toHaveLength(1);
    expect(settledWideAgain.join("\n").match(/Service/g)).toHaveLength(1);
    for (const line of settledNarrow) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(34);
    }
  });
});
