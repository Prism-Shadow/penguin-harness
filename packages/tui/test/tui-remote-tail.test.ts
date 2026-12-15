import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { boundToolOutputText } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import {
  boundToolLines,
  summarizeToolOutput,
  type BoundedToolOutput,
} from "../src/screen/tool-summary.js";
import { TranscriptView } from "../src/screen/transcript.js";

function makeTranscriptView(toolsExpanded: boolean): TranscriptView {
  return new TranscriptView(
    null,
    {
      theme: createScreenTheme(false),
      copy: getScreenCopy("en"),
      toolsExpanded,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    },
    {
      createFrameBudget: () => ({
        now: () => 0,
        deadlineMs: Number.POSITIVE_INFINITY,
        exhausted: false,
      }),
    },
  );
}

describe("upstream-truncated tool output tail retention", () => {
  it("preserves retained tail and truthful headCount/hiddenLines for cli-runtime 64KiB truncation", () => {
    const raw = ["first", ...Array(6).fill("x".repeat(30000)), "last", "done"].join("\n");
    const upstream = boundToolOutputText(raw);
    expect(upstream.truncated).toBe(true);
    expect(upstream.totalLines).toBe(9);

    const bounded = boundToolLines([upstream.text], 2000, 4, upstream.totalLines);
    expect(bounded.totalLines).toBe(9);
    expect(bounded.lines).toHaveLength(4);
    expect(bounded.lines[0]).toBe("first");
    expect(bounded.lines[1]?.startsWith("xxx")).toBe(true);
    expect(bounded.lines[2]).toBe("last");
    expect(bounded.lines[3]).toBe("done");
    expect(bounded.droppedMiddle).toBe(5);
    expect(bounded.headCount).toBe(1);

    for (const status of ["running", "done"] as const) {
      const summary = summarizeToolOutput(
        { name: "exec_command", summary: "run job", status },
        bounded,
        "en",
      );
      expect(summary.failed).toBe(false);
      expect(summary.rows.map((r) => r.text)).toEqual([bounded.lines[1], "last", "done"]);
      expect(summary.hiddenLines).toBe(6);
    }
  });

  it("renders collapsed tail preview and expanded head/gap/tail split in TranscriptView", () => {
    const raw = ["first", ...Array(6).fill("x".repeat(30000)), "last", "done"].join("\n");
    const upstream = boundToolOutputText(raw);
    const item = {
      id: "t-remote",
      kind: "tool" as const,
      name: "exec_command",
      summary: "run job",
      status: "done" as const,
      output: upstream.text,
      totalLines: upstream.totalLines,
    };

    const collapsedView = makeTranscriptView(false);
    collapsedView.setItems([item]);
    const collapsedText = stripTerminalSequences(collapsedView.render(100).join("\n"));
    expect(collapsedText).toContain("last");
    expect(collapsedText).toContain("done");

    const expandedView = makeTranscriptView(true);
    expandedView.setItems([item]);
    const expandedText = stripTerminalSequences(expandedView.render(100).join("\n"));
    const gapMarker = getScreenCopy("en").toolOutputTruncated(5);
    const headIdx = expandedText.indexOf("first");
    const gapIdx = expandedText.indexOf(gapMarker);
    const lastIdx = expandedText.indexOf("last");
    const doneIdx = expandedText.indexOf("done");
    expect(headIdx).toBeGreaterThanOrEqual(0);
    expect(gapIdx).toBeGreaterThan(headIdx);
    expect(lastIdx).toBeGreaterThan(gapIdx);
    expect(doneIdx).toBeGreaterThan(lastIdx);
  });

  it("uses actual upstream split when provided and handles tail-only, head-only, and local-split bounds", () => {
    const lines = ["h1", "h2", "t1", "t2", "t3"];
    const split2 = boundToolLines(lines, 2000, 4, 20, undefined, 2);
    expect(split2.headCount).toBe(2);
    expect(split2.droppedMiddle).toBe(15);
    const sum2 = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      split2,
      "en",
    );
    expect(sum2.rows.map((r) => r.text)).toEqual(["t1", "t2", "t3"]);
    expect(sum2.hiddenLines).toBe(17);

    const tailOnly = boundToolLines(lines, 2000, 4, 20, undefined, 0);
    expect(tailOnly.headCount).toBe(0);
    const sumTailOnly = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      tailOnly,
      "en",
    );
    expect(sumTailOnly.rows.map((r) => r.text)).toEqual(lines);
    expect(sumTailOnly.hiddenLines).toBe(15);

    const headOnly = boundToolLines(["h1", "h2", "h3", "h4"], 2000, 4, 9, undefined, 4);
    expect(headOnly.headCount).toBe(4);
    expect(headOnly.droppedMiddle).toBe(5);
    const sumHeadOnly = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      headOnly,
      "en",
    );
    expect(sumHeadOnly.rows.map((r) => r.text)).toEqual(["h1", "h2", "h3", "h4"]);
    expect(sumHeadOnly.hiddenLines).toBe(5);

    // Local split respects smaller upstream split instead of pulling upstream tail into head.
    const bothTruncated = boundToolLines(
      Array.from({ length: 12 }, (_, i) => `L${i + 1}`),
      8,
      4,
      30,
      undefined,
      1,
    );
    expect(bothTruncated.headCount).toBe(1);
    expect(bothTruncated.lines).toEqual(["L1", "L6", "L7", "L8", "L9", "L10", "L11", "L12"]);
    expect(bothTruncated.droppedMiddle).toBe(22);
  });

  it("prioritizes retained tail on 1-2 line outputs and never blanks preview when tail is empty or blank", () => {
    const single = boundToolLines(["done"], 2000, 4, 9);
    expect(single.headCount).toBe(0);
    const sumSingle = summarizeToolOutput(
      { name: "exec_command", summary: "cmd", status: "done" },
      single,
      "en",
    );
    expect(sumSingle.rows.map((r) => r.text)).toEqual(["done"]);
    expect(sumSingle.hiddenLines).toBe(8);

    const twoLines = boundToolLines(["first", "done"], 2000, 4, 9);
    expect(twoLines.headCount).toBe(1);
    const sumTwo = summarizeToolOutput(
      { name: "exec_command", summary: "cmd", status: "done" },
      twoLines,
      "en",
    );
    expect(sumTwo.rows.map((r) => r.text)).toEqual(["done"]);
    expect(sumTwo.hiddenLines).toBe(8);

    const zeroHead = boundToolLines(["first", "last", "done"], 2000, 0, 9);
    expect(zeroHead.headCount).toBe(0);
    const sumZeroHead = summarizeToolOutput(
      { name: "exec_command", summary: "cmd", status: "done" },
      zeroHead,
      "en",
    );
    expect(sumZeroHead.rows.map((r) => r.text)).toEqual(["first", "last", "done"]);
    expect(sumZeroHead.hiddenLines).toBe(6);

    // Blank tail falls back to head rather than blanking preview; trailing blank padding excluded.
    const blankTail = boundToolLines(["first", "   ", ""], 2000, 4, 9);
    expect(blankTail.headCount).toBe(1);
    const sumBlankTail = summarizeToolOutput(
      { name: "shell", summary: "cmd", status: "done" },
      blankTail,
      "en",
    );
    expect(sumBlankTail.rows.map((r) => r.text)).toEqual(["first"]);
    expect(sumBlankTail.hiddenLines).toBe(7);

    // Leading blank padding is excluded from hiddenLines on upstream-truncated output.
    const leadingBlank = boundToolLines(["", "first", "mid", "last", "done"], 2000, 4, 10);
    expect(leadingBlank.headCount).toBe(1);
    const sumLeadingBlank = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      leadingBlank,
      "en",
    );
    expect(sumLeadingBlank.rows.map((r) => r.text)).toEqual(["first", "mid", "last", "done"]);
    expect(sumLeadingBlank.hiddenLines).toBe(5);

    // Direct BoundedToolOutput with headCount === lines.length still produces non-blank preview.
    const manualAllHead: BoundedToolOutput = {
      lines: ["", "h1", "h2", "h3", "h4", "h5", "h6"],
      totalLines: 15,
      droppedMiddle: 8,
      headCount: 7,
    };
    const sumManual = summarizeToolOutput(
      { name: "run_command", summary: "cmd", status: "done" },
      manualAllHead,
      "en",
    );
    expect(sumManual.rows.map((r) => r.text)).toEqual(["h2", "h3", "h4", "h5", "h6"]);
    expect(sumManual.hiddenLines).toBe(9);
  });
});
