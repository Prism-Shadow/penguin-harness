/**
 * Thinking zero-width suppression and rendered thinking-body cache tests for `TranscriptView`.
 *
 * Scenarios:
 * - Given assistant items whose thinking consists solely of zero-width invisible Unicode controls
 *   (U+200B, U+200D, and related format marks with optional whitespace or ANSI escapes), when
 *   rendered with `thinkingVisible: true`, then blank Thinking headings are suppressed, standalone
 *   invisible items emit no rows, `Ctrl+T to hide` stays on the prior real thinking block, and
 *   emoji ZWJ compounds (`👩‍💻`, `👨‍👩‍👧‍👦`) render with their `\u200d` joiners intact.
 * - Given a 32 KiB thinking block rendered with `thinkingVisible: true`, when assistant answer
 *   deltas stream and when `Ctrl+T to hide` toggles off and back on, then unchanged thinking body
 *   rows are reused without rewrapping/restyling and match fresh renders exactly; changing width,
 *   replacing thinking text, or hiding thinking drops the prior cached copy cleanly.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme, type ScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";

function makeView(opts: { readonly color?: boolean; readonly onStyleThinking?: () => void } = {}) {
  const baseTheme = createScreenTheme(opts.color ?? true, {
    colorDepth: opts.color === false ? "none" : "truecolor",
    appearance: "dark",
  });
  const theme: ScreenTheme = opts.onStyleThinking
    ? {
        ...baseTheme,
        thinking: (text: string) => {
          opts.onStyleThinking!();
          return baseTheme.thinking(text);
        },
      }
    : baseTheme;
  return new TranscriptView(null, {
    theme,
    copy: getScreenCopy("en"),
    toolsExpanded: false,
    thinkingVisible: true,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
}

const plain = (lines: readonly string[]): string => stripTerminalSequences(lines.join("\n"));

describe("TranscriptView thinking invisible suppression and body cache", () => {
  it("suppresses blank Thinking headings for zero-width controls while keeping emoji ZWJ compounds intact", () => {
    const view = makeView({ color: false });
    const invisibleSamples = [
      "\u200b",
      "\u200d",
      "\u200b\u200d",
      "\ufe0f",
      "\u0301",
      "  \u200b \n\t\u200d\u200c\u2060\ufeff  ",
      "\x1b[31m\u200b\u200d\x1b[0m",
    ];

    // Standalone invisible-only thinking items emit no heading or empty lines.
    for (const sample of invisibleSamples) {
      view.setItems([{ id: "inv", kind: "assistant", thinking: sample, text: "" }]);
      expect(view.render(80)).toEqual([]);
    }

    // Invisible-only thinking paired with an answer omits the blank heading, and does not steal Ctrl+T hint.
    view.setItems([
      { id: "real", kind: "assistant", thinking: "Real thought", text: "First answer" },
      { id: "inv-answer", kind: "assistant", thinking: "\u200b\n\u200d", text: "Answer only" },
    ]);
    const mixedPlain = plain(view.render(80));
    expect(mixedPlain).toContain("Thinking  Ctrl+T to hide");
    expect(mixedPlain).toContain("  Real thought");
    expect(mixedPlain).toContain("Answer only");
    expect(mixedPlain.split("Thinking").length - 1).toBe(1);

    // Emoji ZWJ compounds keep their U+200D joiners intact and still render under Thinking.
    const zwjStandalone = "👩‍💻";
    const zwjCompound = "Check 👩‍💻 and 👨‍👩‍👧‍👦";
    view.setItems([
      { id: "z1", kind: "assistant", thinking: zwjStandalone, text: "" },
      { id: "z2", kind: "assistant", thinking: zwjCompound, text: "Ready" },
    ]);
    const zwjLines = view.render(80);
    const zwjPlain = plain(zwjLines);
    expect(zwjPlain).toContain(`  ${zwjStandalone}`);
    expect(zwjPlain).toContain(`  ${zwjCompound}`);
    expect(zwjPlain).toContain("\u200d");
    expect(zwjPlain).toContain("Ready");
    expect(zwjPlain.split("Thinking").length - 1).toBe(2);
    for (const line of zwjLines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
  });

  it("reuses cached 32 KiB thinking body rows across answer deltas and hint toggles without retaining old copies", () => {
    let styleCalls = 0;
    const view = makeView({
      color: true,
      onStyleThinking: () => {
        styleCalls += 1;
      },
    });
    const largeThinking = Array.from(
      { length: 460 },
      (_, i) => `Step ${i + 1}: keep cached indented thinking rows intact across answer deltas.`,
    ).join("\n");
    expect(largeThinking.length).toBeGreaterThanOrEqual(32_768);

    const baseItem: TranscriptItem = {
      id: "a1",
      kind: "assistant",
      thinking: largeThinking,
      text: "",
      streaming: true,
    };
    view.setItems([baseItem]);
    const initialLines = view.render(80);
    const initialCalls = styleCalls;
    expect(initialCalls).toBeGreaterThanOrEqual(460);
    expect(plain(initialLines)).toContain("Thinking  Ctrl+T to hide");

    // Answer deltas after thinking finishes must not rewrap or restyle the unchanged 32 KiB body.
    styleCalls = 0;
    const deltas = ["Done", "Done.", "Done. Summary", "Done. Summary ready."];
    let afterDeltas: readonly string[] = initialLines;
    for (let i = 0; i < deltas.length; i += 1) {
      view.upsertItem({
        ...baseItem,
        text: deltas[i]!,
        streaming: i < deltas.length - 1,
      });
      afterDeltas = view.render(80);
    }
    expect(styleCalls).toBe(0);
    const fresh = makeView({ color: true });
    fresh.setItems([{ ...baseItem, text: deltas[deltas.length - 1]!, streaming: false }]);
    expect(afterDeltas).toEqual(fresh.render(80));

    // Hint toggle off (appending another thinking item) and back on (removing it) reuses a1's body.
    styleCalls = 0;
    view.upsertItem({
      id: "a2",
      kind: "assistant",
      thinking: "Brief check",
      text: "Follow-up",
    });
    const withSecond = view.render(80);
    expect(styleCalls).toBe(1);
    const secondPlain = plain(withSecond);
    expect(secondPlain.split("Ctrl+T to hide").length - 1).toBe(1);
    expect(secondPlain).toContain("  Brief check");

    styleCalls = 0;
    view.removeItem("a2");
    const restored = view.render(80);
    expect(styleCalls).toBe(0);
    expect(restored).toEqual(afterDeltas);

    // Changing width rewraps to the new width and replaces (does not retain) the prior width cache.
    styleCalls = 0;
    const narrow = view.render(60);
    expect(styleCalls).toBeGreaterThanOrEqual(460);
    for (const line of narrow) expect(visibleWidth(line)).toBeLessThanOrEqual(60);

    styleCalls = 0;
    const wideAgain = view.render(80);
    expect(styleCalls).toBe(initialCalls);
    expect(wideAgain).toEqual(afterDeltas);

    // Hiding thinking drops the cached body rather than retaining rendered rows while hidden.
    styleCalls = 0;
    view.updateRenderOptions({ thinkingVisible: false });
    const hiddenPlain = plain(view.render(80));
    expect(styleCalls).toBe(0);
    expect(hiddenPlain).toContain("Done. Summary ready.");
    expect(hiddenPlain).not.toContain("Thinking");
    expect(hiddenPlain).not.toContain("Step 1:");

    view.updateRenderOptions({ thinkingVisible: true });
    const reshown = view.render(80);
    expect(styleCalls).toBe(initialCalls);
    expect(reshown).toEqual(afterDeltas);

    // Updating thinking text invalidates and replaces the cached body cleanly.
    styleCalls = 0;
    view.upsertItem({
      ...baseItem,
      thinking: "Updated note",
      text: deltas[deltas.length - 1]!,
      streaming: false,
    });
    const updatedPlain = plain(view.render(80));
    expect(styleCalls).toBe(1);
    expect(updatedPlain).toContain("  Updated note");
    expect(updatedPlain).not.toContain("Step 1:");
  });
});
