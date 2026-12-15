import { stripTerminalSequences, type Component } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createHighlightBudget, type HighlightBudget } from "../src/screen/markdown/highlight.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView, type TranscriptViewHooks } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";

// Match foreground syntax ANSI codes while ignoring full-width tool-surface background tints (48;...).
const FG_ANSI_RE = /\x1b\[(?:1;)?(?:3[0-7]|9[0-7]|38;[0-9;]+)m/;
const BG_ANSI_RE = /\x1b\[48;[0-9;]+m/;

function createView(
  toolsExpanded: boolean,
  hooks?: TranscriptViewHooks,
  maxExpandedToolLines = 400,
): TranscriptView {
  return new TranscriptView(
    null,
    {
      theme: createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" }),
      copy: getScreenCopy("en"),
      toolsExpanded,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines,
      maxStoredToolLines: 2000,
    },
    hooks,
  );
}

/** Deterministic per-frame budget that expires after `allowedChecks` clock reads. */
function makeStepBudget(allowedChecks: number): HighlightBudget {
  let checks = 0;
  return createHighlightBudget(allowedChecks, () => {
    const current = checks;
    checks += 1;
    return current;
  });
}

describe("TranscriptView highlight budget fallback retry", () => {
  it("retries cold budget-degraded collapsed tool output on next render without resize", () => {
    let budgetCalls = 0;
    let renderRequests = 0;
    const view = createView(false, {
      requestRender: () => {
        renderRequests += 1;
      },
      createFrameBudget: () => {
        budgetCalls += 1;
        // Frame 1 simulates cold 2ms timeout; frame 2 succeeds cleanly.
        return budgetCalls === 1 ? createHighlightBudget(0) : createHighlightBudget(1_000);
      },
    });

    const coldLine = "ERROR failed: 0 pass on file /tmp/test.ts:24";
    view.setItems([
      {
        id: "t-cold",
        kind: "tool",
        name: "exec_command",
        summary: "npm test",
        status: "error",
        output: coldLine,
      },
    ]);

    const first = view.render(90);
    const firstRow = first.find((line) => stripTerminalSequences(line).includes("ERROR failed:"))!;
    expect(firstRow).toBeDefined();
    expect(FG_ANSI_RE.test(firstRow)).toBe(false);
    expect(BG_ANSI_RE.test(firstRow)).toBe(true);
    expect(budgetCalls).toBe(1);
    expect(renderRequests).toBe(1);

    const second = view.render(90);
    const secondRow = second.find((line) =>
      stripTerminalSequences(line).includes("ERROR failed:"),
    )!;
    expect(FG_ANSI_RE.test(secondRow)).toBe(true);
    expect(stripTerminalSequences(secondRow)).toContain(coldLine);
    expect(budgetCalls).toBe(2);
    expect(renderRequests).toBe(1);

    // Settled snapshot is reused verbatim on the 3rd render without allocating a new budget.
    const third = view.render(90);
    expect(third).toBe(second);
    expect(budgetCalls).toBe(2);
    expect(renderRequests).toBe(1);
  });

  it("progressively upgrades a 400-line expanded output across frames reusing cached lines without recomputing history", () => {
    let budgetCalls = 0;
    let renderRequests = 0;
    const view = createView(true, {
      requestRender: () => {
        renderRequests += 1;
      },
      createFrameBudget: () => {
        budgetCalls += 1;
        // Allows ~140-200 lines to be highlighted per frame before degrading.
        return makeStepBudget(260);
      },
    });

    const historyItems: TranscriptItem[] = [];
    for (let i = 0; i < 30; i += 1) {
      historyItems.push({ id: `u-${i}`, kind: "user", text: `turn ${i}` });
      historyItems.push({ id: `a-${i}`, kind: "assistant", text: `reply ${i}` });
    }
    const outputLines = Array.from(
      { length: 400 },
      (_, i) => `ERROR line ${i + 1}: failed at /tmp/file-${i + 1}.ts:${i + 10}`,
    );
    historyItems.push({
      id: "t-400",
      kind: "tool",
      name: "exec_command",
      summary: "vitest run",
      status: "error",
      lines: outputLines,
      totalLines: outputLines.length,
    });
    view.setItems(historyItems);

    let historyChildRenders = 0;
    const settledHistoryProbe: Component = {
      render: () => {
        historyChildRenders += 1;
        return ["probe"];
      },
      invalidate: () => {},
    };
    view.addChild(settledHistoryProbe);

    const countColoredRows = (lines: readonly string[]): number =>
      lines.filter(
        (line) => stripTerminalSequences(line).includes("ERROR line ") && FG_ANSI_RE.test(line),
      ).length;

    const frame1 = view.render(100);
    const colored1 = countColoredRows(frame1);
    expect(colored1).toBeGreaterThan(0);
    expect(colored1).toBeLessThan(400);
    expect(budgetCalls).toBe(1);
    expect(renderRequests).toBe(1);
    expect(historyChildRenders).toBe(1);

    let latest = frame1;
    let prevColored = colored1;
    let frames = 1;
    while (prevColored < 400 && frames < 8) {
      latest = view.render(100);
      frames += 1;
      const coloredNow = countColoredRows(latest);
      expect(coloredNow).toBeGreaterThan(prevColored);
      prevColored = coloredNow;
    }

    expect(prevColored).toBe(400);
    expect(budgetCalls).toBe(frames);
    // Settled history probe must never be re-rendered during degraded tool retries.
    expect(historyChildRenders).toBe(1);

    const settledRequests = renderRequests;
    const settledBudgets = budgetCalls;
    expect(view.render(100)).toBe(latest);
    expect(renderRequests).toBe(settledRequests);
    expect(budgetCalls).toBe(settledBudgets);
  });

  it("never restarts the 2ms frame budget twice when sticky layout and render share one frame", () => {
    let budgetCalls = 0;
    let renderRequests = 0;
    const view = createView(false, {
      requestRender: () => {
        renderRequests += 1;
      },
      createFrameBudget: () => {
        budgetCalls += 1;
        return budgetCalls === 1 ? createHighlightBudget(0) : createHighlightBudget(1_000);
      },
    });

    view.setItems([
      { id: "u-1", kind: "user", text: "run tests" },
      {
        id: "t-1",
        kind: "tool",
        name: "exec_command",
        summary: "vitest",
        status: "error",
        output: "ERROR failed: 0 pass on file /tmp/test.ts:24",
      },
    ]);

    // Frame 1: FullscreenLayout calls getStickyPromptLayout before render in the same frame.
    view.getStickyPromptLayout(90);
    expect(budgetCalls).toBe(1);
    expect(renderRequests).toBe(0);

    const frame1 = view.render(90);
    expect(budgetCalls).toBe(1);
    expect(renderRequests).toBe(1);
    const row1 = frame1.find((line) => stripTerminalSequences(line).includes("ERROR failed:"))!;
    expect(FG_ANSI_RE.test(row1)).toBe(false);
    expect(BG_ANSI_RE.test(row1)).toBe(true);

    // Frame 2: getStickyPromptLayout hits cache; render retries once with fresh budget.
    view.getStickyPromptLayout(90);
    expect(budgetCalls).toBe(1);

    const frame2 = view.render(90);
    expect(budgetCalls).toBe(2);
    expect(renderRequests).toBe(1);
    const row2 = frame2.find((line) => stripTerminalSequences(line).includes("ERROR failed:"))!;
    expect(FG_ANSI_RE.test(row2)).toBe(true);
  });

  it("bounds retries and stops redrawing on impossible huge or permanently degraded input", () => {
    // Case 1: Permanently exhausted budget (stalls immediately).
    let stalledBudgets = 0;
    let stalledRequests = 0;
    const stalledView = createView(false, {
      requestRender: () => {
        stalledRequests += 1;
      },
      createFrameBudget: () => {
        stalledBudgets += 1;
        return createHighlightBudget(0);
      },
    });
    stalledView.setItems([
      {
        id: "t-stall",
        kind: "tool",
        name: "exec_command",
        summary: "vitest",
        status: "error",
        output: "ERROR failed: 0 pass on file /tmp/test.ts:24",
      },
    ]);
    for (let i = 0; i < 15; i += 1) {
      stalledView.render(90);
    }
    expect(stalledRequests).toBeLessThanOrEqual(2);
    expect(stalledBudgets).toBeLessThanOrEqual(3);

    // Case 2: Slowly progressing huge input that cannot finish within bounded retries.
    let hugeBudgets = 0;
    let hugeRequests = 0;
    const hugeView = createView(
      true,
      {
        requestRender: () => {
          hugeRequests += 1;
        },
        createFrameBudget: () => {
          hugeBudgets += 1;
          return makeStepBudget(5);
        },
        maxBudgetRetries: 4,
      },
      400,
    );
    hugeView.setItems([
      {
        id: "t-huge",
        kind: "tool",
        name: "exec_command",
        summary: "vitest",
        status: "error",
        lines: Array.from({ length: 400 }, (_, i) => `ERROR row ${i} /tmp/huge.ts:${i}`),
        totalLines: 400,
      },
    ]);
    let settled = hugeView.render(90);
    for (let i = 0; i < 15; i += 1) {
      settled = hugeView.render(90);
    }
    expect(hugeRequests).toBeLessThanOrEqual(4);
    expect(hugeBudgets).toBeLessThanOrEqual(5);

    // Further renders at the same width stay settled and do not burn budgets or request renders.
    const frozenRequests = hugeRequests;
    const frozenBudgets = hugeBudgets;
    expect(hugeView.render(90)).toBe(settled);
    expect(hugeRequests).toBe(frozenRequests);
    expect(hugeBudgets).toBe(frozenBudgets);
  });
});
