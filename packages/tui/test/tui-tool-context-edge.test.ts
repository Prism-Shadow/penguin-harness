/**
 * Behavior regression tests for edge cases in right-aligned tool context estimates.
 *
 * Scenarios:
 * - Given an aborted tool call with positive `estimatedOutputTokens`, when rendered with
 *   `renderToolStats` or `renderToolStatsWithHint`, then aborted status and timing render without
 *   any `ctx` token estimate.
 * - Given a completed tool call whose only stats field is a context estimate, when rendered at
 *   narrow widths (3–13 columns) where the full estimate cannot fit, then `renderToolStats` returns
 *   `""` instead of a truncated `ctx …` fragment, and renders the full right-aligned estimate once
 *   the width can hold it intact.
 */
import { stripTerminalSequences as strip, visibleWidth } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import { createScreenTheme } from "../src/screen/theme.js";
import { renderToolStats, renderToolStatsWithHint } from "../src/screen/tool-stats.js";

const color = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
const plain = createScreenTheme(false);

const BASE = {
  key: "m:edge",
  toolCallId: "c-edge",
  entryId: 1,
  name: "exec_command",
  category: "command",
  phase: "completed",
  isLive: false,
  fromReplay: false,
  elapsedMs: null,
  outputState: "never",
  hasOutput: false,
  lastOutputAgeMs: null,
  rateBytesPerSec: null,
  receivedOutputBytes: 0,
  approvalPending: false,
} satisfies ToolCallMetrics;

describe("renderToolStats context estimate edge cases", () => {
  it("omits the context estimate for aborted tool calls across plain, color, and hint rows", () => {
    const aborted: ToolCallMetrics = {
      ...BASE,
      phase: "aborted",
      elapsedMs: 1_500,
      command: { background: false, rawOutputBytes: 4_096 },
      estimatedOutputTokens: 1_200,
    };

    const en = renderToolStats(aborted, 80, color, "en");
    expect(strip(en)).toBe("  aborted  1.5s | 4 KiB");
    expect(strip(en)).not.toContain("ctx");
    expect(strip(en)).not.toContain("tok");

    const zh = renderToolStats(aborted, 80, plain, "zh");
    expect(zh).toBe("  已中断  1.5s | 4 KiB");
    expect(zh).not.toContain("ctx");

    const withHint = renderToolStatsWithHint(aborted, "ctrl+o to expand", 80, plain, "en");
    expect(withHint).toBe("  aborted  1.5s | 4 KiB | ctrl+o to expand");
    expect(withHint).not.toContain("ctx");
  });

  it("omits a solo context estimate rather than truncating it when narrow widths cannot fit it", () => {
    const soloContext: ToolCallMetrics = {
      ...BASE,
      phase: "completed",
      estimatedOutputTokens: 420,
    };

    for (let width = 3; width <= 13; width += 1) {
      expect(renderToolStats(soloContext, width, plain, "en")).toBe("");
      expect(renderToolStats(soloContext, width, color, "en")).toBe("");
    }

    const exactFit = renderToolStats(soloContext, 14, plain, "en");
    expect(exactFit).toBe("  ctx ~420 tok");
    expect(visibleWidth(exactFit)).toBe(14);

    const wider = renderToolStats(soloContext, 18, color, "en");
    expect(strip(wider)).toBe("      ctx ~420 tok");
    expect(visibleWidth(wider)).toBe(18);
  });
});
