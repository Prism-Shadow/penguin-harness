import { afterEach, describe, expect, it } from "vitest";
import {
  resetCapabilitiesCache,
  setCapabilityOverrides,
  stripTerminalSequences,
} from "@earendil-works/pi-tui";
import { TranscriptMarkdown } from "../src/tui/screen/markdown/renderer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";

function plainLines(lines: readonly string[]): string[] {
  return lines.map((line) => stripTerminalSequences(line));
}

describe("TranscriptMarkdown Pi compatibility", () => {
  afterEach(() => {
    resetCapabilitiesCache();
  });

  describe("GFM task lists", () => {
    it("renders tight, loose, ordered, and nested task lists without duplicate checkboxes or newlines", () => {
      const theme = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });

      expect(
        plainLines(new TranscriptMarkdown("- [x] done\n- [ ] todo", theme).render(80)),
      ).toEqual(["- [x] done", "- [ ] todo"]);

      expect(
        plainLines(new TranscriptMarkdown("- [x] done\n\n- [ ] todo", theme).render(80)),
      ).toEqual(["- [x] done", "", "- [ ] todo"]);

      expect(
        plainLines(new TranscriptMarkdown("1. [x] first\n2. [ ] second", theme).render(80)),
      ).toEqual(["1. [x] first", "2. [ ] second"]);

      expect(
        plainLines(new TranscriptMarkdown("1. [x] first\n\n2. [ ] second", theme).render(80)),
      ).toEqual(["1. [x] first", "", "2. [ ] second"]);

      const nestedLoose = [
        "- [x] parent",
        "",
        "  - [ ] child",
        "  1. [X] ordered child",
        "",
        "- [ ] sibling",
      ].join("\n");
      expect(plainLines(new TranscriptMarkdown(nestedLoose, theme).render(80))).toEqual([
        "- [x] parent",
        "  - [ ] child",
        "  1. [x] ordered child",
        "",
        "- [ ] sibling",
      ]);

      const noColorLines = new TranscriptMarkdown(
        "- [x] done\n\n- [ ] todo",
        createScreenTheme(false),
      ).render(80);
      expect(noColorLines).toEqual(["- [x] done", "", "- [ ] todo"]);
      expect(noColorLines.join("\n")).not.toContain("\x1b");
    });
  });

  describe("reference definitions, display math, and cache switching", () => {
    it("does not leak link reference definitions into unclosed code blocks", () => {
      setCapabilityOverrides({ hyperlinks: false });
      const theme = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
      const source = [
        "[a]: https://example.com",
        "",
        "See [docs][a].",
        "",
        "- item",
        "",
        "```ts",
        "const x = 1;",
      ].join("\n");

      const lines = plainLines(new TranscriptMarkdown(source, theme, true).render(80));
      const codeStart = lines.findIndex((line) => line.startsWith("```ts"));
      expect(codeStart).toBeGreaterThan(-1);
      const codeSection = lines.slice(codeStart).join("\n");
      expect(codeSection).toContain("const x = 1;");
      expect(codeSection).not.toContain("[a]:");
      expect(codeSection).not.toContain("https://example.com");
      expect(lines.slice(0, codeStart).join("\n")).toContain("docs (https://example.com)");
    });

    it("clears custom caches when switching between reference-definition mode and normal mode", () => {
      setCapabilityOverrides({ hyperlinks: true });
      const theme = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
      const md = new TranscriptMarkdown("[docs][a]\n\n- item", theme);

      const initial = md.render(80).join("\n");
      expect(stripTerminalSequences(initial)).toContain("[docs][a]");
      expect(initial).not.toContain("https://example.com");

      md.setText("[docs][a]\n\n- item\n\n[a]: https://example.com");
      const withDef = md.render(80).join("\n");
      expect(withDef).toContain("https://example.com");

      md.setText("[docs][a]\n\n- item");
      const afterRemove = md.render(80).join("\n");
      expect(stripTerminalSequences(afterRemove)).toContain("[docs][a]");
      expect(afterRemove).not.toContain("https://example.com");
    });

    it("delegates multi-paragraph display math to Pi cleanly alongside lists and tables", () => {
      const theme = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
      const source = ["$$", "x^2 + y^2", "", "= z^2", "$$", "", "- item"].join("\n");
      const out = plainLines(new TranscriptMarkdown(source, theme).render(80)).join("\n");
      expect(out).toContain("x² + y² = z²");
      expect(out).not.toContain("$$");
      expect(out).toContain("- item");
    });

    it("uses whole-Pi fast path for non-list/table documents and strips OSC 8 under NO_COLOR", () => {
      setCapabilityOverrides({ hyperlinks: true });
      const source = "Visit [Docs](https://example.com) and $x^2$.";
      const out = new TranscriptMarkdown(source, createScreenTheme(false)).render(80).join("\n");
      expect(out).not.toContain("\x1b");
      expect(out).toBe("Visit Docs (https://example.com) and x².");
    });
  });

  describe("table inline Pi rendering", () => {
    it("stops bare URLs before CJK punctuation and renders inline math in borderless tables", () => {
      setCapabilityOverrides({ hyperlinks: true });
      const theme = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
      const source = [
        "| Link | Math | Extra |",
        "| --- | --- | --- |",
        "| https://example.com。中文 | $x^2$ | a<br>`<br>` |",
        "| # not heading | $$y^2$$ | > not quote |",
      ].join("\n");

      const rawLines = new TranscriptMarkdown(source, theme).render(100);
      const raw = rawLines.join("\n");
      const plain = plainLines(rawLines).join("\n");

      // Preserves borderless horizontal-rule table style (no box-drawing borders).
      expect(plain).toContain("─");
      expect(plain).not.toContain("┌");
      expect(plain).not.toContain("│");

      // OSC 8 URL must NOT include Chinese punctuation or trailing text.
      expect(raw).toContain("\x1b]8;;https://example.com\x1b\\");
      expect(raw).not.toContain("\x1b]8;;https://example.com。");
      expect(raw).toMatch(/\x1b\]8;;\x1b\\。中文/);

      // Inline math renders via Pi while preserving literal block-like cell text and `<br>`.
      expect(plain).toContain("x²");
      expect(plain).toContain("y²");
      expect(plain).not.toContain("$x^2$");
      expect(plain).toContain("# not heading");
      expect(plain).toContain("> not quote");
      expect(plain).toContain("<br>");

      // NO_COLOR strips all escape sequences while preserving link text and math.
      const noColorLines = new TranscriptMarkdown(
        "| Link | Math |\n| --- | --- |\n| https://example.com。中文 | $x^2$ |\n| [Docs](https://example.org) | $\\alpha$ |",
        createScreenTheme(false),
      ).render(100);
      const noColorText = noColorLines.join("\n");
      expect(noColorText).not.toContain("\x1b");
      expect(noColorText).toContain("https://example.com。中文");
      expect(noColorText).not.toContain("(https://example.com)");
      expect(noColorText).toContain("Docs (https://example.org)");
      expect(noColorText).toContain("x²");
      expect(noColorText).toContain("α");
    });
  });
});
