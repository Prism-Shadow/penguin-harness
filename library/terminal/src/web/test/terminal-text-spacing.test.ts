/**
 * Round d6 W1-04: fullwidth punctuation (。：、) at two cells. xterm measures a glyph from a run
 * of that glyph, and Chrome's default `text-spacing-trim: normal` halved the run, so each drawn
 * mark took three cells. The screen sets `space-all` on the element xterm opens into, before
 * `open`, and keeps the wide face (57b6cfd9c: ideographs at exactly two cells, enlarged by 1.2).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  TERMINAL_TEXT_SPACING_TRIM,
  applyTerminalTextSpacing,
  terminalFontFamily,
} from "../terminal-appearance";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("terminal text spacing", () => {
  it("keeps every wide character at its full advance", () => {
    expect(TERMINAL_TEXT_SPACING_TRIM).toBe("space-all");
    const set: [string, string][] = [];
    const element = { style: { setProperty: (k: string, v: string) => set.push([k, v]) } };
    applyTerminalTextSpacing(element as unknown as HTMLElement);
    expect(set).toEqual([["text-spacing-trim", "space-all"]]);
  });

  it("is applied before xterm opens (its width cache measures inside the container)", () => {
    const view = source("../terminal-view.tsx");
    const apply = view.indexOf("applyTerminalTextSpacing(container)");
    const open = view.indexOf("term.open(container)");
    expect(apply).toBeGreaterThan(0);
    expect(apply).toBeLessThan(open);
  });

  it("keeps the wide face after the code faces (57b6cfd9c)", () => {
    const appearance = source("../terminal-appearance.ts");
    expect(appearance).toContain('sizeAdjust: "120%"');
    expect(terminalFontFamily(true)).toMatch(/Consolas, "Penguin Terminal Wide", monospace$/);
  });
});
