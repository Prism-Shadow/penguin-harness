import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { createScreenTheme } from "../src/screen/theme.js";
import type { CollapsedToolRow } from "../src/screen/tool-summary.js";
import {
  COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
  appendForcedEllipsis,
  formatCollapsedPreview,
  formatCommandExpandHint,
  formatOmissionLine,
  shadeToolSurfaceBlock,
  toolSurfaceInnerWidth,
  wrapCommandHeader,
} from "../src/screen/tool-surface.js";
import type { ScreenLocale } from "../src/screen/types.js";

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("tool-surface collapsed preview tail & command wrapping", () => {
  describe("formatCollapsedPreview regular output tail preservation", () => {
    it.each([
      {
        label: "12k ASCII",
        text: `${"abcde ".repeat(2000)}SENTINEL_TAIL_ASCII_999`,
        sentinel: "SENTINEL_TAIL_ASCII_999",
        innerWidth: 40,
        maxStyledLen: 2_000,
        wrapAnsi: false,
      },
      {
        label: "12k CJK styled",
        text: `${"汉".repeat(12_000)}终点标记_CJK_OK`,
        sentinel: "终点标记_CJK_OK",
        innerWidth: 41,
        maxStyledLen: 2_000,
        wrapAnsi: true,
      },
      {
        label: "12k emoji",
        text: `${"🚀".repeat(6_000)}🏁END_EMOJI_42`,
        sentinel: "🏁END_EMOJI_42",
        innerWidth: 48,
        maxStyledLen: 3_000,
        wrapAnsi: false,
      },
      {
        label: "12k ZWJ emoji",
        text: `${"👨‍👩‍👧‍👦".repeat(1_200)}🏁END_EMOJI_42`,
        sentinel: "🏁END_EMOJI_42",
        innerWidth: 48,
        maxStyledLen: 3_000,
        wrapAnsi: false,
      },
      {
        label: "12k mixed emoji/CJK/ASCII",
        text: `${"🔥中a".repeat(4_000)}🏁END_EMOJI_42`,
        sentinel: "🏁END_EMOJI_42",
        innerWidth: 48,
        maxStyledLen: 3_000,
        wrapAnsi: false,
      },
    ])(
      "keeps actual end sentinel on $label within 5 rows with bounded styling",
      ({ text, sentinel, innerWidth, maxStyledLen, wrapAnsi }) => {
        expect(text.length).toBeGreaterThan(12_000);
        const styledInputs: string[] = [];
        const result = formatCollapsedPreview(
          [{ text, tone: "plain" }],
          (_row, bounded) => {
            styledInputs.push(bounded);
            return wrapAnsi ? `\x1b[32m${bounded}\x1b[0m` : bounded;
          },
          innerWidth,
          false,
        );

        expect(result.lines.length).toBeGreaterThan(0);
        expect(result.lines.length).toBeLessThanOrEqual(COLLAPSED_PREVIEW_MAX_VISUAL_ROWS);
        const plainLines = result.lines.map((line) => stripTerminalSequences(line));
        expect(plainLines.join("")).toMatch(new RegExp(`${sentinel}$`));
        if (!wrapAnsi) {
          expect(plainLines.at(-1)).toMatch(new RegExp(`${sentinel}$`));
        }
        expect(plainLines.at(-1)).not.toMatch(/…$/);
        expect(styledInputs).toHaveLength(1);
        expect(styledInputs[0]!.length).toBeLessThan(maxStyledLen);
        expect(hasLoneSurrogate(styledInputs[0]!)).toBe(false);
        for (const line of result.lines) {
          expect(visibleWidth(line)).toBeLessThanOrEqual(innerWidth);
          expect(hasLoneSurrogate(line)).toBe(false);
        }
        expect(result.overflow).toBe(true);
      },
    );

    it("skips styling dropped earlier rows and distinguishes overflow from exact fit", () => {
      const makeRows = (n: number): CollapsedToolRow[] =>
        Array.from({ length: n }, (_, i) => ({ text: `line-${i + 1}`, tone: "plain" }));

      const styled: string[] = [];
      const overflowing = formatCollapsedPreview(
        makeRows(8),
        (_row, bounded) => {
          styled.push(bounded);
          return bounded;
        },
        40,
        false,
      );
      expect(overflowing.lines).toEqual(["line-4", "line-5", "line-6", "line-7", "line-8"]);
      expect(styled).toEqual(["line-8", "line-7", "line-6", "line-5", "line-4"]);
      expect(overflowing.overflow).toBe(true);

      const exactFit = formatCollapsedPreview(makeRows(5), (_row, bounded) => bounded, 40, false);
      expect(exactFit.lines).toEqual(["line-1", "line-2", "line-3", "line-4", "line-5"]);
      expect(exactFit.overflow).toBe(false);
    });

    it("keeps actual tail of a long second-to-last row plus final short row", () => {
      const result = formatCollapsedPreview(
        [
          { text: `${"q".repeat(12_000)}LONG_TAIL`, tone: "plain" },
          { text: "FINAL_ROW", tone: "plain" },
        ],
        (_row, bounded) => bounded,
        32,
        false,
      );

      expect(result.lines).toHaveLength(5);
      expect(result.lines[3]).toMatch(/LONG_TAIL$/);
      expect(result.lines[4]).toBe("FINAL_ROW");
      expect(result.overflow).toBe(true);
    });
  });

  describe("formatCollapsedPreview failure output diagnostic start", () => {
    it("keeps diagnostic start on 12k-char failure lines with emoji/CJK and bounds styling", () => {
      const headline = "TypeError: failed to parse 🚀中文";
      const longErr = `${headline} ${"🚀汉".repeat(5_000)} TAIL_IGNORED`;
      const styledInputs: string[] = [];
      const innerWidth = 44;

      const result = formatCollapsedPreview(
        [{ text: longErr, tone: "danger" }],
        (_row, bounded) => {
          styledInputs.push(bounded);
          return bounded;
        },
        innerWidth,
        true,
      );

      expect(result.lines).toHaveLength(COLLAPSED_PREVIEW_MAX_VISUAL_ROWS);
      expect(result.lines[0]).toContain("TypeError: failed to parse");
      expect(result.lines.at(-1)).toMatch(/…$/);
      expect(result.lines.join("")).not.toContain("TAIL_IGNORED");
      expect(styledInputs[0]!.length).toBeLessThan(2_000);
      expect(hasLoneSurrogate(styledInputs[0]!)).toBe(false);
      for (const line of result.lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(innerWidth);
        expect(hasLoneSurrogate(line)).toBe(false);
      }
      expect(result.overflow).toBe(true);

      const shortErr = formatCollapsedPreview(
        [{ text: "Error: bad input", tone: "danger" }],
        (_row, bounded) => bounded,
        innerWidth,
        true,
      );
      expect(shortErr.lines).toEqual(["Error: bad input"]);
      expect(shortErr.overflow).toBe(false);
    });
  });

  describe("formatOmissionLine folded and exact-count variants", () => {
    const theme = createScreenTheme(true, { colorDepth: "truecolor" });

    it.each<[number | null, boolean, ScreenLocale, number, string]>([
      [null, true, "en", 80, "... (output folded, Ctrl+O to expand)"],
      [null, true, "zh", 80, "…（部分输出已折叠，Ctrl+O 展开）"],
      [null, false, "en", 80, "... (output folded)"],
      [null, false, "zh", 80, "…（部分输出已折叠）"],
      [null, true, "en", 24, "... (folded, Ctrl+O)"],
      [null, true, "zh", 24, "…（输出已折叠，Ctrl+O）"],
      [0, true, "en", 80, "... (output folded, Ctrl+O to expand)"],
      [3, true, "en", 80, "... (3 earlier lines, Ctrl+O to expand)"],
      [1, true, "en", 80, "... (1 earlier line, Ctrl+O to expand)"],
      [3, false, "en", 80, "... (3 earlier lines)"],
      [3, true, "zh", 80, "……（前 3 行已省略，Ctrl+O 展开）"],
      [3, false, "zh", 80, "……（前 3 行已省略）"],
      [3, true, "en", 24, "... (3 lines, Ctrl+O)"],
      [3, true, "zh", 24, "……（前 3 行，Ctrl+O）"],
    ])(
      "formats count=%s hint=%s locale=%s width=%d",
      (hiddenCount, showHint, locale, width, expected) => {
        const line = formatOmissionLine(hiddenCount, showHint, locale, width, theme);
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(stripTerminalSequences(line)).toBe(expected);
      },
    );
  });

  describe("wrapCommandHeader bounds and expanded capacity", () => {
    it("never indexes out-of-bounds when preTruncated yields fewer wrapped rows than maxRows", () => {
      const cmd = `echo ${" ".repeat(700)}tail`;
      const result = wrapCommandHeader(cmd, "$ ", 24, true, 3);

      expect(result.truncated).toBe(true);
      expect(result.lines.length).toBeGreaterThan(0);
      expect(result.lines.length).toBeLessThan(3);
      for (const line of result.lines) {
        expect(typeof line).toBe("string");
        expect(visibleWidth(line)).toBeLessThanOrEqual(24);
      }
      expect(result.lines.at(-1)).toMatch(/…$/);
    });

    it("does not impose an arbitrary 64-row cap on expanded commands", () => {
      const sentinel = "CMD_END_8192";
      const cmd = `${"a".repeat(7_900)}${sentinel}`;
      const innerWidth = 42;
      const result = wrapCommandHeader(cmd, "$ ", innerWidth, false);

      expect(result.truncated).toBe(false);
      expect(result.lines.length).toBeGreaterThan(150);
      expect(result.lines.at(-1)).toContain(sentinel);
      for (const line of result.lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(innerWidth);
      }
    });
  });

  describe("NO_COLOR zero ANSI leakage", () => {
    it("emits zero ANSI escape codes across preview, omission, header, and shaded tool rows", () => {
      const noColorTheme = createScreenTheme(false, { env: { NO_COLOR: "1" } });
      const width = 36;
      const innerWidth = toolSurfaceInnerWidth(width);

      const cmdHeader = wrapCommandHeader(
        `npm run build -- --flag=${"value".repeat(200)}`,
        "$ ",
        innerWidth,
        true,
      );
      const preview = formatCollapsedPreview(
        [{ text: `${"中文🚀abc ".repeat(1_600)}END_OK`, tone: "plain" }],
        (_row, bounded) => bounded,
        innerWidth,
        false,
      );
      const failedPreview = formatCollapsedPreview(
        [{ text: `Error: ${"💥".repeat(6_000)}`, tone: "danger" }],
        (_row, bounded) => bounded,
        innerWidth,
        true,
      );
      expect(preview.overflow).toBe(true);
      expect(failedPreview.overflow).toBe(true);

      const rawRows = [
        ...cmdHeader.lines,
        formatOmissionLine(null, true, "en", innerWidth, noColorTheme),
        formatOmissionLine(42, true, "en", 10, noColorTheme),
        formatCommandExpandHint("en", 4, noColorTheme),
        appendForcedEllipsis("abcdefghijklmno", 8),
        ...preview.lines,
        ...failedPreview.lines,
      ];
      for (const row of rawRows) {
        expect(row).not.toContain("\x1b");
      }

      const painted = shadeToolSurfaceBlock(rawRows, width, "ok", noColorTheme);
      expect(painted.length).toBe(rawRows.length);
      for (const row of painted) {
        expect(row).not.toContain("\x1b");
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
      }
    });
  });
});
