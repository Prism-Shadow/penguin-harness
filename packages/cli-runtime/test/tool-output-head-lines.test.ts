/**
 * Retained head-line split tracking for truncated tool outputs (streaming and settled).
 *
 * - Given streaming tool output exceeding `maxToolOutputChars` with >4 head lines, records the
 *   exact `outputHeadLines` split once on truncation and preserves it across subsequent tail chunks.
 * - Given settled truncated `tool_call_output` with >4 head lines, propagates exact `outputHeadLines`
 *   matching the head/tail boundary, and clears it when replaced by a non-truncated output.
 */
import { describe, expect, it } from "vitest";
import { partialToolCallOutput, toolCall, toolCallOutput } from "@prismshadow/penguin-core";

import { Transcript } from "../src/transcript/index.js";

function makeNumberedLines(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `L${String(i + 1).padStart(2, "0")}`);
}

function splitNonEmptyTrailing(text: string): string[] {
  const lines = text.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

describe("tool output retained head-line split", () => {
  it("tracks exact >4 head lines across streaming truncation and settled output", () => {
    const cap = 160; // headBudget = 40 (fits 10 x "Lxx\n"), tailBudget = 119
    const allLines = makeNumberedLines(60);
    const tr = new Transcript({ maxToolOutputChars: cap });

    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"seq 60"}', toolCallId: "c1" }));
    tr.handle(
      partialToolCallOutput({
        eventType: "start",
        output: `${allLines.slice(0, 12).join("\n")}\n`,
        toolCallId: "c1",
      }),
    );
    const entry = tr.findToolCall("c1")!;
    expect(entry.outputTruncated).toBe(false);
    expect(entry.outputHeadLines).toBeUndefined();

    // Cross the cap into truncated head + rolling tail.
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: `${allLines.slice(12, 45).join("\n")}\n`,
        toolCallId: "c1",
      }),
    );
    expect(entry.outputTruncated).toBe(true);
    expect(entry.outputHeadLines).toBe(10);
    expect(entry.outputHeadLines!).toBeGreaterThan(4);

    // Further tail chunks preserve the cached head-line count and exact head/tail split.
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: `${allLines.slice(45).join("\n")}\n`,
        toolCallId: "c1",
      }),
    );
    expect(entry.outputHeadLines).toBe(10);
    expect(entry.outputTotalLines).toBe(60);
    const streamedLines = splitNonEmptyTrailing(entry.output);
    expect(streamedLines.slice(0, entry.outputHeadLines)).toEqual(allLines.slice(0, 10));
    expect(streamedLines[entry.outputHeadLines!]).not.toBe("L11");
    expect(streamedLines.at(-1)).toBe("L60");

    // Settled complete output preserves the exact >4 head-line split.
    tr.handle(
      toolCallOutput({
        output: `${allLines.join("\n")}\n`,
        toolCallId: "c1",
        status: "completed",
      }),
    );
    expect(entry.outputTruncated).toBe(true);
    expect(entry.outputHeadLines).toBe(10);
    expect(entry.outputTotalLines).toBe(60);
    const settledLines = splitNonEmptyTrailing(entry.output);
    expect(settledLines.slice(0, entry.outputHeadLines)).toEqual(allLines.slice(0, 10));
    expect(settledLines[entry.outputHeadLines!]).not.toBe("L11");
    expect(settledLines.at(-1)).toBe("L60");

    // Non-truncated settled output clears outputHeadLines.
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"echo ok"}', toolCallId: "c2" }));
    tr.handle(
      partialToolCallOutput({
        eventType: "start",
        output: `${allLines.join("\n")}\n`,
        toolCallId: "c2",
      }),
    );
    const entry2 = tr.findToolCall("c2")!;
    expect(entry2.outputHeadLines).toBe(10);
    tr.handle(toolCallOutput({ output: "ok\n", toolCallId: "c2", status: "completed" }));
    expect(entry2.outputTruncated).toBe(false);
    expect(entry2.outputHeadLines).toBeUndefined();
  });
});
