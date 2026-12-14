/**
 * NO_COLOR OSC 8 hyperlink wrapping in TUI Markdown rendering.
 *
 * Scenarios:
 * - Given real `NO_COLOR` with terminal `hyperlinks: true` and a 22-column blockquote whose link
 *   label wraps across lines, when rendered, then `(url)` follows the final label fragment rather
 *   than splitting the label, every line stays within 22 columns, and zero ANSI escapes remain.
 * - Given multiple links (including wrapped links and repeated URLs) at narrow width under
 *   `NO_COLOR` with `hyperlinks: true`, when rendered, then each link's URL follows its own final
 *   label fragment without clipping or ANSI escapes.
 * - Given a long raw URL wrapped across multiple lines under `NO_COLOR` with `hyperlinks: true`,
 *   when rendered, then the URL is not duplicated in parentheses and every line stays within width.
 */
import {
  resetCapabilitiesCache,
  setCapabilityOverrides,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { TranscriptMarkdown } from "../src/tui/screen/markdown/renderer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";

function renderNoColor(source: string, width: number): readonly string[] {
  setCapabilityOverrides({ hyperlinks: true });
  const theme = createScreenTheme(true, { env: { NO_COLOR: "1", COLORTERM: "truecolor" } });
  return new TranscriptMarkdown(source, theme).render(width);
}

function assertCleanWithinWidth(lines: readonly string[], width: number): void {
  expect(lines.join("\n")).not.toContain("\x1b");
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  }
}

describe("NO_COLOR wrapped OSC 8 hyperlinks", () => {
  afterEach(() => {
    resetCapabilitiesCache();
  });

  it("places the URL after the last wrapped label fragment in a 22-column blockquote", () => {
    const lines = renderNoColor("> **标题 `code` 与 [详细链接](https://a.cc) 返回** 正文", 22);
    assertCleanWithinWidth(lines, 22);

    const compact = lines.map((line) => line.replace(/^│ /, "")).join("");
    expect(compact).toBe("标题 code 与 详细链接 (https://a.cc) 返回 正文");
    expect(compact).not.toMatch(/详细链.*https:\/\/a\.cc.*接/);
    expect(lines.every((line) => line.startsWith("│ "))).toBe(true);
  });

  it("preserves multiple links including wrapped and repeated URLs without clipping", () => {
    const lines = renderNoColor(
      "查看 [第一详细链](https://a.cc) 与 [第二详细链](https://b.cc) 及 [重访](https://a.cc) 尾文",
      22,
    );
    assertCleanWithinWidth(lines, 22);

    const joined = lines.join("\n");
    const compact = lines.join("");
    expect(compact).toMatch(/第一详细链 ?\(https:\/\/a\.cc\)/);
    expect(compact).toMatch(/第二详细链 ?\(https:\/\/b\.cc\)/);
    expect(compact).toMatch(/重访 ?\(https:\/\/a\.cc\)/);
    expect(joined.match(/https:\/\/a\.cc/g)).toHaveLength(2);
    expect(joined.match(/https:\/\/b\.cc/g)).toHaveLength(1);
  });

  it("does not duplicate a long raw URL wrapped across multiple lines", () => {
    const url = "https://example.com/very/long/path/segment/here";
    const lines = renderNoColor(`> 参考 ${url} 结束`, 22);
    assertCleanWithinWidth(lines, 22);

    const joined = lines.join("\n");
    const compact = lines.map((line) => line.replace(/^│ /, "")).join("");
    expect(compact).toContain(url);
    expect(joined).not.toContain(`(${url})`);
    expect(joined).not.toContain("(https://");
  });
});
