/**
 * Themed TUI Markdown rendering across color depths, dark/light appearances,
 * nested inline spans, and wrapped multi-line blocks.
 *
 * Scenarios:
 * - Given a dense mixed Chinese/English Markdown document containing H1/H2/H3 headings,
 *   plain body prose, strong emphasis, inline code, links, unordered and ordered lists,
 *   a blockquote, wide and narrow stacked tables, a horizontal rule, and a fenced code block,
 *   when rendered in truecolor dark and truecolor light themes, then each semantic role gets
 *   distinct calibrated RGB colors (with dark bright on navy and light dark on white), H1/H2/H3
 *   differ by color and weight, bold is distinct rose/pink + bold, table headers and stacked
 *   narrow labels are pale gold + bold, comments and quotes remain legible without dim SGR,
 *   body prose stays plain, and plain-text geometry matches across appearances.
 * - Given the same dense Markdown document across 256-color dark/light, basic 16-color, and
 *   NO_COLOR (including `env.NO_COLOR` with terminal hyperlinks enabled), when rendered, then
 *   256-color uses xterm-256 indices distinct per appearance, basic 16 uses standard SGR only,
 *   and NO_COLOR emits zero escape sequences while preserving link targets and line widths.
 * - Given nested inline spans (code/link inside bold, bold/code inside link, bold+code inside
 *   blockquote, code inside headings, code inside table headers and narrow labels) wrapped at
 *   narrow widths, when rendered, then trailing text after inner spans restores the exact outer
 *   style and no rendered line leaves any SGR attribute open at end of line.
 * - Given truecolor with OSC 8 hyperlinks enabled, when rendering a link inside bold inside a
 *   blockquote (`> **A [test](https://a.cc) B** C`) across 12/22/70 columns and links inside
 *   H1/H2/H3 headings (`# A [test](https://a.cc) B`), then trailing bold text after the link
 *   retains the outer strong style while post-bold text returns to quote style, and heading link
 *   text uses link blue + underline while surrounding heading text keeps its heading style.
 */
import {
  resetCapabilitiesCache,
  setCapabilityOverrides,
  stripTerminalSequences,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { TranscriptMarkdown } from "../src/tui/screen/markdown/renderer.js";
import { createScreenTheme, type ScreenTheme } from "../src/tui/screen/theme.js";

interface StyleState {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  fg: string | null;
}

const SGR_RE = /\x1b\[([0-9;]*)m/g;
const OSC_RE = /\x1b\][^\x1b\x07]*(?:\x1b\\|\x07)/g;

function applySgr(state: StyleState, params: string): void {
  if (params === "") {
    state.bold = state.dim = state.italic = state.underline = false;
    state.fg = null;
    return;
  }
  const parts = params.split(";");
  for (let i = 0; i < parts.length; i += 1) {
    const code = parts[i] === "" ? 0 : Number.parseInt(parts[i]!, 10);
    if (code === 0) {
      state.bold = state.dim = state.italic = state.underline = false;
      state.fg = null;
    } else if (code === 1) {
      state.bold = true;
    } else if (code === 2) {
      state.dim = true;
    } else if (code === 3) {
      state.italic = true;
    } else if (code === 4) {
      state.underline = true;
    } else if (code === 21) {
      state.bold = false;
    } else if (code === 22) {
      state.bold = false;
      state.dim = false;
    } else if (code === 23) {
      state.italic = false;
    } else if (code === 24) {
      state.underline = false;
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

/** Return the active SGR state on the first character of `needle` inside a rendered line. */
function styleAt(lines: readonly string[], needle: string): StyleState {
  for (const rawLine of lines) {
    const line = rawLine.replace(OSC_RE, "");
    const plain = stripTerminalSequences(line);
    const targetIdx = plain.indexOf(needle);
    if (targetIdx < 0) continue;

    const state: StyleState = {
      bold: false,
      dim: false,
      italic: false,
      underline: false,
      fg: null,
    };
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
  throw new Error(`Text not found in rendered lines: ${needle}`);
}

/** Return the SGR state left open at the end of a single rendered line. */
function endStateOf(line: string): StyleState {
  const clean = line.replace(OSC_RE, "");
  const state: StyleState = { bold: false, dim: false, italic: false, underline: false, fg: null };
  for (const m of clean.matchAll(SGR_RE)) {
    applySgr(state, m[1]!);
  }
  return state;
}

function rgbLuma(fg: string | null): number {
  const m = /^38;2;(\d+);(\d+);(\d+)$/.exec(fg ?? "");
  if (!m) throw new Error(`Expected truecolor fg, got: ${String(fg)}`);
  return 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
}

function assertNoLineBleed(lines: readonly string[], width: number): void {
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    expect(endStateOf(line)).toEqual({
      bold: false,
      dim: false,
      italic: false,
      underline: false,
      fg: null,
    });
  }
}

const DENSE_MIXED_MD = [
  "# 一级标题 Main Title",
  "",
  "## 二级标题 Section",
  "",
  "### 三级标题 Detail",
  "",
  "正文保持普通，包含 **强调重点**、`runTask()` 以及 [企鹅文档](https://penguin.ooo/docs)。",
  "",
  "- 无序项目甲",
  "- 无序项目乙",
  "",
  "1. 编号步骤一",
  "2. 编号步骤二",
  "",
  "> 引用说明：支持中文与 **引用加粗** 和 `inline_var`。",
  "",
  "---",
  "",
  "| 模块名称 | 当前状态 | 接口路径 | 说明备注 |",
  "| --- | --- | --- | --- |",
  "| `server` | **运行中** | `/api/v1/sessions` | 查看 [接口手册](https://penguin.ooo/api) |",
  "| `cli` | 就绪 | `tui` | 终端渲染与交互层 |",
  "",
  "```ts",
  "// 中文注释保持清晰可读",
  "export const retries = 3;",
  'const label = "ready";',
  "```",
].join("\n");

function renderMd(source: string, theme: ScreenTheme, width: number): readonly string[] {
  return new TranscriptMarkdown(source, theme).render(width);
}

describe("TranscriptMarkdown themed palette, depth fallbacks, and nested ANSI safety", () => {
  afterEach(() => {
    resetCapabilitiesCache();
  });

  it("renders distinct truecolor dark and light semantic palettes on dense mixed Chinese Markdown with legible contrast and stable geometry", () => {
    setCapabilityOverrides({ hyperlinks: false });
    const darkTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const lightTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" });

    const darkWide = renderMd(DENSE_MIXED_MD, darkTheme, 92);
    const lightWide = renderMd(DENSE_MIXED_MD, lightTheme, 92);
    const darkNarrow = renderMd(DENSE_MIXED_MD, darkTheme, 34);
    const lightNarrow = renderMd(DENSE_MIXED_MD, lightTheme, 34);

    // Geometry is identical between dark and light appearances.
    expect(darkWide.map(stripTerminalSequences)).toEqual(lightWide.map(stripTerminalSequences));
    expect(darkNarrow.map(stripTerminalSequences)).toEqual(lightNarrow.map(stripTerminalSequences));
    assertNoLineBleed(darkWide, 92);
    assertNoLineBleed(lightWide, 92);
    assertNoLineBleed(darkNarrow, 34);
    assertNoLineBleed(lightNarrow, 34);

    for (const [label, wide, narrow] of [
      ["dark", darkWide, darkNarrow],
      ["light", lightWide, lightNarrow],
    ] as const) {
      const h1 = styleAt(wide, "一级标题");
      const h2 = styleAt(wide, "二级标题");
      const h3 = styleAt(wide, "三级标题");
      const body = styleAt(wide, "正文保持普通");
      const strong = styleAt(wide, "强调重点");
      const code = styleAt(wide, "runTask()");
      const link = styleAt(wide, "企鹅文档");
      const bullet = styleAt(wide, "- 无序项目甲");
      const ordered = styleAt(wide, "1. 编号步骤一");
      const quoteBar = styleAt(wide, "│ 引用说明");
      const quoteText = styleAt(wide, "引用说明");
      const rule = styleAt(wide, "────");
      const tableHeader = styleAt(wide, "模块名称");
      const stackedLabel = styleAt(narrow, "模块名称:");
      const comment = styleAt(wide, "// 中文注释保持清晰可读");
      const keyword = styleAt(wide, "export");
      const num = styleAt(wide, "3;");
      const str = styleAt(wide, '"ready"');

      // H1/H2/H3 differentiated by level color and weight/decoration.
      expect(h1).toMatchObject({ bold: true, underline: true });
      expect(h2).toMatchObject({ bold: true, underline: false });
      expect(h3).toMatchObject({ bold: false, underline: false });
      expect(new Set([h1.fg, h2.fg, h3.fg]).size).toBe(3);

      // Plain body text; rose/pink bold distinct from headings and body; green code; blue underlined link.
      expect(body).toEqual({ bold: false, dim: false, italic: false, underline: false, fg: null });
      expect(strong.bold).toBe(true);
      expect(strong.fg).toMatch(/^38;2;/);
      expect(strong.fg).not.toBe(h1.fg);
      expect(strong.fg).not.toBe(h2.fg);
      expect(code.fg).toMatch(/^38;2;/);
      expect(code.fg).not.toBe(strong.fg);
      expect(link.underline).toBe(true);
      expect(link.fg).toMatch(/^38;2;/);
      expect(link.fg).not.toBe(code.fg);

      // Mint bullets vs lavender numbers; lavender quote bar + legible non-dim quote text.
      expect(bullet.fg).toMatch(/^38;2;/);
      expect(ordered.fg).toMatch(/^38;2;/);
      expect(bullet.fg).not.toBe(ordered.fg);
      expect(quoteBar.fg).toMatch(/^38;2;/);
      expect(quoteText.fg).toMatch(/^38;2;/);
      expect(quoteText.dim).toBe(false);

      // Pale gold + bold table headers in both wide grid and stacked narrow labels; soft non-dim rules.
      expect(tableHeader).toMatchObject({ bold: true, dim: false });
      expect(stackedLabel).toEqual(tableHeader);
      expect(tableHeader.fg).not.toBe(strong.fg);
      expect(rule.fg).toMatch(/^38;2;/);
      expect(rule.dim).toBe(false);

      // Syntax highlighting colors keywords, numbers, strings, and legible non-dim comments.
      expect(comment.dim).toBe(false);
      expect(new Set([keyword.fg, num.fg, str.fg, comment.fg]).size).toBe(4);

      // High contrast calibration: bright foregrounds for dark theme, deep foregrounds for light theme.
      const textSamples = [h1.fg, h2.fg, strong.fg, code.fg, link.fg, tableHeader.fg, comment.fg];
      for (const fg of textSamples) {
        if (label === "dark") expect(rgbLuma(fg)).toBeGreaterThan(135);
        else expect(rgbLuma(fg)).toBeLessThan(125);
      }
    }

    // Dark and light emit genuinely different color values.
    expect(styleAt(darkWide, "强调重点").fg).not.toBe(styleAt(lightWide, "强调重点").fg);
    expect(styleAt(darkWide, "模块名称").fg).not.toBe(styleAt(lightWide, "模块名称").fg);
  });

  it("adapts cleanly across 256-color dark/light, basic 16-color, and NO_COLOR without leaking escapes", () => {
    setCapabilityOverrides({ hyperlinks: true });
    const theme256Dark = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
    const theme256Light = createScreenTheme(true, { colorDepth: "256", appearance: "light" });
    const themeBasic = createScreenTheme(true, { colorDepth: "basic", appearance: "dark" });
    const themeNoColor = createScreenTheme(false);
    const themeEnvNoColor = createScreenTheme(true, {
      env: { NO_COLOR: "1", COLORTERM: "truecolor" },
    });

    const out256Dark = renderMd(DENSE_MIXED_MD, theme256Dark, 84);
    const out256Light = renderMd(DENSE_MIXED_MD, theme256Light, 84);
    const outBasic = renderMd(DENSE_MIXED_MD, themeBasic, 84);
    const outNoColor = renderMd(DENSE_MIXED_MD, themeNoColor, 84);
    const outEnvNoColor = renderMd(DENSE_MIXED_MD, themeEnvNoColor, 84);

    // 256-color uses 38;5; indices only (no 38;2;) and differentiates dark vs light.
    expect(out256Dark.join("\n")).toContain("\x1b[");
    expect(out256Dark.join("\n")).not.toContain("38;2;");
    expect(styleAt(out256Dark, "强调重点").fg).toMatch(/^38;5;/);
    expect(styleAt(out256Light, "强调重点").fg).toMatch(/^38;5;/);
    expect(styleAt(out256Dark, "强调重点").fg).not.toBe(styleAt(out256Light, "强调重点").fg);
    expect(styleAt(out256Dark, "// 中文注释保持清晰可读").dim).toBe(false);
    assertNoLineBleed(out256Dark, 84);
    assertNoLineBleed(out256Light, 84);

    // Basic 16 uses neither 38;2; nor 38;5;, keeps H1/H2/H3, bold, bullets vs numbers, and comments legible.
    const basicJoined = outBasic.join("\n");
    expect(basicJoined).not.toMatch(/38;[25];/);
    expect(styleAt(outBasic, "一级标题")).toMatchObject({ bold: true, underline: true });
    expect(styleAt(outBasic, "二级标题")).toMatchObject({ bold: true, underline: false });
    expect(styleAt(outBasic, "三级标题")).toMatchObject({ bold: false, underline: false });
    expect(styleAt(outBasic, "强调重点").bold).toBe(true);
    expect(styleAt(outBasic, "- 无序项目甲").fg).not.toBe(styleAt(outBasic, "1. 编号步骤一").fg);
    expect(styleAt(outBasic, "// 中文注释保持清晰可读").dim).toBe(false);
    assertNoLineBleed(outBasic, 84);

    // NO_COLOR (both false flag and env.NO_COLOR) emits zero escapes, keeps URLs visible and geometry bounded.
    for (const plainLines of [outNoColor, outEnvNoColor]) {
      const joined = plainLines.join("\n");
      expect(joined).not.toContain("\x1b");
      expect(joined).toContain("企鹅文档 (https://penguin.ooo/docs)");
      expect(joined).toContain("一级标题 Main Title");
      for (const line of plainLines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(84);
      }
    }
    expect(outNoColor).toEqual(outEnvNoColor);
  });

  it("restores enclosing styles across nested spans and prevents color bleed on wrapped multi-line blocks", () => {
    setCapabilityOverrides({ hyperlinks: false });
    const theme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });

    const nestedSource = [
      "## 标题包含 `code_in_h2` 尾段标题",
      "",
      "### 子标题含 `code_in_h3` 尾段子标题",
      "",
      "普通开头 **粗体前段 `code_in_bold` 粗体后段** 恢复正文。",
      "",
      "查看 [链接前段 **链接粗体** 与 `code_in_link` 链接尾段](https://penguin.ooo/nested) 链接后正文。",
      "",
      "> 引用前段 **引用粗体前 `code_in_quote_bold` 引用粗体尾** 引用尾部文字。",
      "",
      "| 列头 `hdr_code` 尾头 | 内容列 |",
      "| --- | --- |",
      "| `val_a` | **长粗体单元格内容用于测试窄表格多行折行不串色** 表格尾文 |",
      "",
      "- **非常长的中文粗体列表条目用于测试多行自动折行后下一行缩进与后续文本绝不串色** 列表尾文",
      "",
      "```ts",
      'const longMessage = "一段很长的字符串用于测试代码块在极窄视口折行时每行都能正确闭合颜色";',
      "```",
    ].join("\n");

    // Wide render verifies exact nested span style restoration.
    const wide = renderMd(nestedSource, theme, 120);
    assertNoLineBleed(wide, 120);

    // Heading with inline code restores heading color and weight on trailing heading text.
    expect(styleAt(wide, "尾段标题")).toEqual(styleAt(wide, "标题包含"));
    expect(styleAt(wide, "code_in_h2").fg).not.toBe(styleAt(wide, "标题包含").fg);
    expect(styleAt(wide, "尾段子标题")).toEqual(styleAt(wide, "子标题含"));

    // Bold with inline code restores rose + bold on trailing bold text, then returns to plain prose.
    expect(styleAt(wide, "粗体后段")).toEqual(styleAt(wide, "粗体前段"));
    expect(styleAt(wide, "code_in_bold").fg).not.toBe(styleAt(wide, "粗体前段").fg);
    expect(styleAt(wide, "恢复正文")).toEqual({
      bold: false,
      dim: false,
      italic: false,
      underline: false,
      fg: null,
    });

    // Link with nested bold + code restores blue underlined link style, then returns to plain prose.
    const linkStart = styleAt(wide, "链接前段");
    expect(styleAt(wide, "链接尾段")).toEqual(linkStart);
    expect(styleAt(wide, "链接粗体").bold).toBe(true);
    expect(styleAt(wide, "链接粗体").fg).not.toBe(linkStart.fg);
    expect(styleAt(wide, "code_in_link").fg).not.toBe(linkStart.fg);
    expect(styleAt(wide, "链接后正文")).toEqual({
      bold: false,
      dim: false,
      italic: false,
      underline: false,
      fg: null,
    });

    // Blockquote with nested bold+code restores bold inside bold, then restores quote style after bold.
    const quoteStart = styleAt(wide, "引用前段");
    const quoteBoldStart = styleAt(wide, "引用粗体前");
    expect(styleAt(wide, "引用粗体尾")).toEqual(quoteBoldStart);
    expect(styleAt(wide, "引用尾部文字")).toEqual(quoteStart);

    // Table header with inline code restores pale gold + bold on trailing header text.
    expect(styleAt(wide, "尾头")).toEqual(styleAt(wide, "列头"));

    // Narrow render forces multi-line wrapping on every block: zero SGR left open at any EOL,
    // and continuation prefixes/quote bars retain their own clean style without bleed.
    const narrow = renderMd(nestedSource, theme, 26);
    expect(narrow.length).toBeGreaterThan(wide.length + 6);
    assertNoLineBleed(narrow, 26);

    const quoteLines = narrow.filter((line) => stripTerminalSequences(line).startsWith("│ "));
    expect(quoteLines.length).toBeGreaterThanOrEqual(2);
    const barStyle = styleAt([quoteLines[0]!], "│ ");
    for (const qLine of quoteLines) {
      expect(styleAt([qLine], "│ ")).toEqual(barStyle);
    }

    // Narrow stacked label with inline code keeps pale gold + bold on trailing header segment.
    expect(styleAt(narrow, "尾头:")).toEqual(styleAt(narrow, "列头"));

    // OSC 8 hyperlinks nested inside bold inside a blockquote still restore bold and quote styles.
    setCapabilityOverrides({ hyperlinks: true });
    const oscQuote = renderMd(
      "> 引言 **粗体含 [外链](https://penguin.ooo/osc) 粗体余文** 引言余文",
      theme,
      90,
    );
    assertNoLineBleed(oscQuote, 90);
    expect(styleAt(oscQuote, "粗体余文")).toEqual(styleAt(oscQuote, "粗体含"));
    expect(styleAt(oscQuote, "引言余文")).toEqual(styleAt(oscQuote, "引言"));
  });

  it("preserves outer strong in blockquotes and link styling in H1/H2/H3 when OSC 8 hyperlinks are active", () => {
    setCapabilityOverrides({ hyperlinks: true });
    const theme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });

    const refLink = styleAt(renderMd("[ref](https://a.cc)", theme, 40), "ref");
    const refQuote = styleAt(renderMd("> ref", theme, 40), "ref");
    const refStrong = styleAt(renderMd("**ref**", theme, 40), "ref");

    // Blockquote: > **A [test](https://a.cc) B** C across wrapped and wide widths (8/12/22/70).
    const quoteSource = "> **A [test](https://a.cc) B** C";
    for (const width of [8, 12, 22, 70]) {
      const lines = renderMd(quoteSource, theme, width);
      assertNoLineBleed(lines, width);
      expect(lines.join("\n")).toContain("\x1b]8;;https://a.cc\x1b\\");

      const a = styleAt(lines, "A");
      const link = styleAt(lines, "test");
      const b = styleAt(lines, "B");
      const c = styleAt(lines, "C");

      expect(a).toEqual({
        bold: true,
        dim: false,
        italic: true,
        underline: false,
        fg: refStrong.fg,
      });
      expect(link).toMatchObject({ underline: true, fg: refLink.fg });
      expect(b).toEqual(a);
      expect(b.fg).not.toBe(refQuote.fg);
      expect(c).toEqual(refQuote);
    }

    // Headings: # / ## / ### A [test](https://a.cc) B keep link blue + underline on link text.
    const headingCases = [
      { prefix: "#", bold: true, underline: true },
      { prefix: "##", bold: true, underline: false },
      { prefix: "###", bold: false, underline: false },
    ] as const;
    for (const { prefix, bold, underline } of headingCases) {
      const lines = renderMd(`${prefix} A [test](https://a.cc) B`, theme, 70);
      assertNoLineBleed(lines, 70);
      expect(lines.join("\n")).toContain("\x1b]8;;https://a.cc\x1b\\");

      const a = styleAt(lines, "A");
      const link = styleAt(lines, "test");
      const b = styleAt(lines, "B");

      expect(a).toMatchObject({ bold, underline });
      expect(a.fg).toMatch(/^38;2;/);
      expect(a.fg).not.toBe(refLink.fg);
      expect(link).toMatchObject({ underline: true, fg: refLink.fg });
      expect(b).toEqual(a);
    }
  });
});
