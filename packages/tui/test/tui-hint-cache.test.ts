/**
 * Expand-hint invalidation and tail-snapshot cache regression tests for `TranscriptView`.
 */
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import type { HighlightBudget } from "../src/screen/markdown/highlight.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolTranscriptItem, TranscriptItem } from "../src/screen/types.js";

function makeView(
  opts: {
    color?: boolean;
    toolsExpanded?: boolean;
    requestRender?: () => void;
    createFrameBudget?: () => HighlightBudget;
  } = {},
): TranscriptView {
  return new TranscriptView(
    null,
    {
      theme: createScreenTheme(opts.color ?? false),
      copy: getScreenCopy("en"),
      toolsExpanded: opts.toolsExpanded ?? false,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    },
    {
      ...(opts.requestRender ? { requestRender: opts.requestRender } : {}),
      createFrameBudget:
        opts.createFrameBudget ??
        (() => ({
          now: () => 0,
          deadlineMs: Number.POSITIVE_INFINITY,
          exhausted: false,
        })),
    },
  );
}

const plain = (view: TranscriptView, width: number): string =>
  stripTerminalSequences(view.render(width).join("\n"));

describe("TranscriptView expand-hint cache invalidation", () => {
  it("keeps tail-only recomputes (1 full / 4 tail) when running exec_command output grows x..xxxxx at width 80", () => {
    const view = makeView();
    const fullSpy = vi.spyOn(
      view as unknown as { buildFullSnapshot: (...args: unknown[]) => unknown },
      "buildFullSnapshot",
    );
    const tailSpy = vi.spyOn(
      view as unknown as { rebuildTailSnapshot: (...args: unknown[]) => unknown },
      "rebuildTailSnapshot",
    );

    const user: TranscriptItem = { id: "u1", kind: "user", text: "Run command" };
    const outputs = ["x", "xx", "xxx", "xxxx", "xxxxx"];

    let layout0: ReturnType<TranscriptView["getStickyPromptLayout"]> | null = null;
    let prefixSpies: ReturnType<typeof vi.spyOn>[] = [];

    for (let i = 0; i < outputs.length; i += 1) {
      const tool: ToolTranscriptItem = {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "echo stream",
        status: "running",
        output: outputs[i]!,
      };
      view.setItems([{ ...user }, tool]);
      const lines = view.render(80);
      expect(stripTerminalSequences(lines.join("\n"))).toContain(outputs[i]!);
      if (i === 0) {
        layout0 = view.getStickyPromptLayout(80);
        prefixSpies = view.children.slice(0, -1).map((child) => vi.spyOn(child, "render"));
      }
    }

    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(4);
    for (const spy of prefixSpies) expect(spy).not.toHaveBeenCalled();
    expect(view.getStickyPromptLayout(80).blockIndexByKey).toBe(layout0!.blockIndexByKey);

    // Identical re-render reuses cached lines without extra recomputes.
    const cached = view.render(80);
    expect(view.render(80)).toBe(cached);
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(4);
  });

  it("shows and clears Ctrl+O at width 52 without resize when swapping x*160 to wide 中*160 of equal length", () => {
    const view = makeView();
    const user: TranscriptItem = { id: "u1", kind: "user", text: "Check width" };
    const baseTool: Omit<ToolTranscriptItem, "output"> = {
      id: "t1",
      kind: "tool",
      name: "exec_command",
      summary: "echo wide",
      status: "running",
    };

    view.setItems([user, { ...baseTool, output: "x".repeat(160) }]);
    expect(plain(view, 52)).not.toMatch(/ctrl\+o/i);

    // Same string length (160), but wide CJK characters visually overflow 5 rows at width 52.
    view.setItems([{ ...user }, { ...baseTool, output: "中".repeat(160) }]);
    expect(plain(view, 52)).toMatch(/ctrl\+o/i);

    // Swapping back clears the expand hint without requiring a resize.
    view.setItems([{ ...user }, { ...baseTool, output: "x".repeat(160) }]);
    expect(plain(view, 52)).not.toMatch(/ctrl\+o/i);
  });

  it("preserves tail-only live tool refreshes and highlight budget retry recovery", () => {
    let budgetCalls = 0;
    const requestRender = vi.fn();
    const view = makeView({
      color: true,
      requestRender,
      createFrameBudget: () => {
        budgetCalls += 1;
        return budgetCalls === 1
          ? { now: () => 100, deadlineMs: 0, exhausted: true }
          : { now: () => 0, deadlineMs: Number.POSITIVE_INFINITY, exhausted: false };
      },
    });
    const fullSpy = vi.spyOn(
      view as unknown as { buildFullSnapshot: (...args: unknown[]) => unknown },
      "buildFullSnapshot",
    );
    const tailSpy = vi.spyOn(
      view as unknown as { rebuildTailSnapshot: (...args: unknown[]) => unknown },
      "rebuildTailSnapshot",
    );

    let elapsedMs = 1_000;
    const sampleMetrics = (): ToolCallMetrics => ({
      key: "m:live",
      toolCallId: "t1",
      entryId: 1,
      name: "exec_command",
      category: "command",
      phase: "running",
      isLive: true,
      fromReplay: false,
      elapsedMs,
      outputState: "streaming",
      hasOutput: true,
      lastOutputAgeMs: 0,
      rateBytesPerSec: null,
      receivedOutputBytes: 12,
      approvalPending: false,
    });

    view.setItems([
      { id: "u1", kind: "user", text: "Run" },
      {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "echo hi",
        status: "running",
        output: "hi",
        getMetrics: sampleMetrics,
      },
    ]);

    // First frame exhausts highlight budget and schedules a retry; second frame recovers cleanly.
    const degradedLines = view.render(80);
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(0);

    const recoveredLines = view.render(80);
    expect(recoveredLines).not.toEqual(degradedLines);
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(1);

    // Unchanged live frame reuses the cached snapshot without rebuilding.
    expect(view.render(80)).toBe(recoveredLines);
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(1);

    // Live elapsed tick keeps tail-only snapshot update.
    elapsedMs = 2_000;
    const linesAfterTick = view.render(80);
    expect(stripTerminalSequences(linesAfterTick.join("\n"))).toContain("2.0s");
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(tailSpy).toHaveBeenCalledTimes(2);
  });
});
