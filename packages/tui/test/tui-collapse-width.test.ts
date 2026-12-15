import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolTranscriptItem, TranscriptItem } from "../src/screen/types.js";

function makeView(
  toolsExpanded = true,
  hooks?: ConstructorParameters<typeof TranscriptView>[2],
): TranscriptView {
  return new TranscriptView(
    null,
    {
      theme: createScreenTheme(false, { colorDepth: "none", appearance: "dark" }),
      copy: getScreenCopy("en"),
      toolsExpanded,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 5,
      maxExpandedToolLines: 200,
      maxStoredToolLines: 1000,
    },
    hooks,
  );
}

function cmdTool(
  id: string,
  command: string,
  extra: Partial<ToolTranscriptItem> = {},
): ToolTranscriptItem {
  return {
    kind: "tool",
    id,
    name: "exec_command",
    summary: command,
    status: "done",
    ...extra,
  };
}

function readTool(
  id: string,
  path: string,
  extra: Partial<ToolTranscriptItem> = {},
): ToolTranscriptItem {
  return {
    kind: "tool",
    id,
    name: "read_file",
    summary: path,
    status: "done",
    ...extra,
  };
}

function countCollapseHints(lines: readonly string[]): number {
  return lines.filter((line) => stripTerminalSequences(line).includes("Ctrl+O to collapse")).length;
}

describe("expanded tool collapse hint width awareness", () => {
  it("shows collapse hint for a 65-char command at width 24 and drops it on resize to width 100", () => {
    const view = makeView(true);
    const cmd65 = "a".repeat(65);
    view.setItems([cmdTool("t1", cmd65)]);

    expect(countCollapseHints(view.render(24))).toBe(1);
    expect(countCollapseHints(view.render(100))).toBe(0);
    expect(countCollapseHints(view.render(24))).toBe(1);
  });

  it("omits collapse hint for a 120-char command at width 100 and shows it when resized narrower", () => {
    const view = makeView(true);
    const cmd120 = "b".repeat(120);
    view.setItems([cmdTool("t1", cmd120)]);

    expect(countCollapseHints(view.render(100))).toBe(0);
    expect(countCollapseHints(view.render(40))).toBe(1);
    expect(countCollapseHints(view.render(100))).toBe(0);
  });

  it("evaluates single-line output overflow against actual width instead of a fixed 100-char cutoff", () => {
    const view = makeView(true);
    view.setItems([cmdTool("t1", "echo ok", { lines: ["x".repeat(120)] })]);

    expect(countCollapseHints(view.render(100))).toBe(0);
    expect(countCollapseHints(view.render(24))).toBe(1);
    expect(countCollapseHints(view.render(100))).toBe(0);
  });

  it("re-evaluates collapse hints on upsertItem changes at the same width and deduplicates per run", () => {
    const view = makeView(true);
    const items: TranscriptItem[] = [cmdTool("t1", "a".repeat(65)), cmdTool("t2", "echo short")];
    view.setItems(items);

    const firstLines = view.render(24).map((l) => stripTerminalSequences(l));
    expect(countCollapseHints(firstLines)).toBe(1);
    const firstHintIdx = firstLines.findIndex((l) => l.includes("Ctrl+O to collapse"));
    const t2Idx = firstLines.findIndex((l) => l.includes("echo short"));
    expect(firstHintIdx).toBeGreaterThan(-1);
    expect(firstHintIdx).toBeLessThan(t2Idx);

    // Updating t2 to wrap past collapsed limit moves the single deduplicated hint to t2.
    view.upsertItem(cmdTool("t2", "b".repeat(65)));
    const updatedLines = view.render(24).map((l) => stripTerminalSequences(l));
    expect(countCollapseHints(updatedLines)).toBe(1);
    const movedHintIdx = updatedLines.findIndex((l) => l.includes("Ctrl+O to collapse"));
    const t2NewIdx = updatedLines.findIndex((l) => l.includes("b".repeat(20)));
    expect(movedHintIdx).toBeGreaterThan(t2NewIdx);

    // Shrinking t2 back moves the collapse hint back to t1.
    view.upsertItem(cmdTool("t2", "echo short"));
    const revertedLines = view.render(24).map((l) => stripTerminalSequences(l));
    expect(countCollapseHints(revertedLines)).toBe(1);
    expect(revertedLines.findIndex((l) => l.includes("Ctrl+O to collapse"))).toBeLessThan(
      revertedLines.findIndex((l) => l.includes("echo short")),
    );
  });

  it("deduplicates one collapse hint per contiguous run across multiple runs", () => {
    const view = makeView(true);
    view.setItems([
      cmdTool("t1", "a".repeat(65)),
      cmdTool("t2", "b".repeat(65)),
      { kind: "assistant", id: "a1", text: "Done." },
      cmdTool("t3", "c".repeat(65)),
      cmdTool("t4", "d".repeat(65)),
    ]);

    expect(countCollapseHints(view.render(24))).toBe(2);
    expect(countCollapseHints(view.render(100))).toBe(0);
  });

  it("preserves collapse hint for grouped read-only tools even at wide width with empty output", () => {
    const view = makeView(true);
    view.setItems([readTool("r1", "a.ts"), readTool("r2", "b.ts")]);

    expect(countCollapseHints(view.render(100))).toBe(1);
    expect(countCollapseHints(view.render(24))).toBe(1);
  });

  it("re-evaluates collapse hints when toggling between collapsed and expanded modes", () => {
    const view = makeView(false);
    view.setItems([cmdTool("t1", "a".repeat(65))]);

    expect(countCollapseHints(view.render(24))).toBe(0);
    view.updateRenderOptions({ toolsExpanded: true });
    expect(countCollapseHints(view.render(24))).toBe(1);
    expect(countCollapseHints(view.render(100))).toBe(0);
    view.updateRenderOptions({ toolsExpanded: false });
    expect(countCollapseHints(view.render(24))).toBe(0);
  });
});
