/**
 * Focused regression tests for full origin-chain grouping, width-aware Ctrl+O hints, and
 * expanded collapse hints for grouped tools with one-line results.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { describe, expect, it } from "vitest";
import type { ToolCallEntry } from "@prismshadow/penguin-cli-runtime/transcript";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolRunStatus, ToolTranscriptItem, TranscriptItem } from "../src/screen/types.js";

function makeToolEntry(
  id: number,
  name: string,
  opts: {
    preview?: string;
    origin?: readonly string[];
    output?: string;
  } = {},
): ToolCallEntry {
  return {
    kind: "tool_call",
    id,
    toolCallId: `call-${id}`,
    tag: `tool-${id}`,
    ...(opts.origin !== undefined ? { origin: opts.origin } : {}),
    name,
    argumentsText: "",
    preview: opts.preview ?? null,
    callStreaming: false,
    callComplete: true,
    output: opts.output ?? "line 1\nline 2",
    outputTruncated: false,
    imageCount: 0,
    outputStreaming: false,
    outputComplete: true,
    isDiffOutput: false,
    approvalPending: false,
  };
}

function makeToolItem(
  id: string,
  name: string,
  opts: {
    summary?: string;
    origin?: string;
    originKey?: string;
    status?: ToolRunStatus;
    output?: string;
  } = {},
): ToolTranscriptItem {
  return {
    id,
    kind: "tool",
    name,
    status: opts.status ?? "done",
    ...(opts.summary !== undefined ? { summary: opts.summary } : {}),
    ...(opts.origin !== undefined ? { origin: opts.origin } : {}),
    ...(opts.originKey !== undefined ? { originKey: opts.originKey } : {}),
    ...(opts.output !== undefined ? { output: opts.output } : {}),
  };
}

function makeTranscript(toolsExpanded = false): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(false),
    copy: getScreenCopy("en"),
    toolsExpanded,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
}

const renderLines = (view: TranscriptView, width = 80): string[] =>
  view.render(width).map((line) => stripTerminalSequences(line));

const countOccurrences = (haystack: string, needle: string): number =>
  haystack.split(needle).length - 1;

describe("TUI originKey grouping, narrow Ctrl+O placement, and one-line group collapse hints", () => {
  it("projects originKey from JSON.stringify(entry.origin) and separates colliding shortIds while keeping short display origin", () => {
    const entries: ToolCallEntry[] = [
      makeToolEntry(1, "read_file", { preview: "read_file a.ts", origin: ["agent123"] }),
      makeToolEntry(2, "read_file", { preview: "read_file b.ts", origin: ["other123"] }),
      makeToolEntry(3, "read_file", {
        preview: "read_file c.ts",
        origin: ["parentA", "leaf123"],
      }),
      makeToolEntry(4, "read_file", {
        preview: "read_file d.ts",
        origin: ["parentB", "leaf123"],
      }),
      makeToolEntry(5, "read_file", { preview: "read_file e.ts", origin: [] }),
      makeToolEntry(6, "read_file", { preview: "read_file f.ts" }),
    ];

    const projected = projectTranscriptItems(
      entries,
      [],
      getMessages("en"),
      getTuiCopy("en"),
    ) as ToolTranscriptItem[];

    expect(projected[0]).toMatchObject({ origin: "agent-123", originKey: '["agent123"]' });
    expect(projected[1]).toMatchObject({ origin: "agent-123", originKey: '["other123"]' });
    expect(projected[2]).toMatchObject({
      origin: "agent-123",
      originKey: '["parentA","leaf123"]',
    });
    expect(projected[3]).toMatchObject({
      origin: "agent-123",
      originKey: '["parentB","leaf123"]',
    });
    expect(projected[4]?.origin).toBeUndefined();
    expect(projected[4]?.originKey).toBeUndefined();
    expect(projected[5]?.origin).toBeUndefined();
    expect(projected[5]?.originKey).toBeUndefined();

    // Colliding display origins ("agent-123") with different full origin chains must not merge.
    const collidingView = makeTranscript();
    collidingView.setItems(projected.slice(0, 4));
    const collidingLines = renderLines(collidingView, 90).filter((l) => l.length > 0);
    expect(collidingLines).toHaveLength(4);
    expect(collidingLines[0]).toContain("[agent-123]");
    expect(collidingLines[0]).toContain("a.ts");
    expect(collidingLines[1]).toContain("[agent-123]");
    expect(collidingLines[1]).toContain("b.ts");
    expect(collidingLines[2]).toContain("[agent-123]");
    expect(collidingLines[2]).toContain("c.ts");
    expect(collidingLines[3]).toContain("[agent-123]");
    expect(collidingLines[3]).toContain("d.ts");
    // Short origin is retained for display (raw chain ids are never rendered).
    const collidingPlain = collidingLines.join("\n");
    expect(collidingPlain).not.toContain("agent123");
    expect(collidingPlain).not.toContain("other123");
    expect(collidingPlain).not.toContain("parentA");

    // Same full origin chain DOES merge and keeps short [agent-123] display prefix.
    const sameOriginEntries = [
      makeToolEntry(10, "read_file", { preview: "read_file a.ts", origin: ["agent123"] }),
      makeToolEntry(11, "read_file", { preview: "read_file b.ts", origin: ["agent123"] }),
    ];
    const sameOriginItems = projectTranscriptItems(
      sameOriginEntries,
      [],
      getMessages("en"),
      getTuiCopy("en"),
    );
    const sameView = makeTranscript();
    sameView.setItems(sameOriginItems);
    const sameLines = renderLines(sameView, 90).filter((l) => l.length > 0);
    expect(sameLines).toHaveLength(1);
    expect(sameLines[0]).toContain("[agent-123]");
    expect(sameLines[0]).toContain("a.ts");
    expect(sameLines[0]).toContain("b.ts");
  });

  it("reconciles originKey changes during live upsertItem updates", () => {
    const view = makeTranscript();
    view.setItems([
      makeToolItem("t1", "read_file", {
        summary: "a.ts",
        origin: "agent-123",
        originKey: '["agent123"]',
        output: "one",
      }),
      makeToolItem("t2", "read_file", {
        summary: "b.ts",
        origin: "agent-123",
        originKey: '["agent123"]',
        output: "two",
      }),
    ]);
    expect(renderLines(view, 90).filter((l) => l.length > 0)).toHaveLength(1);

    // Changing only originKey splits the group even though display origin stays identical.
    view.upsertItem(
      makeToolItem("t2", "read_file", {
        summary: "b.ts",
        origin: "agent-123",
        originKey: '["other123"]',
        output: "two",
      }),
    );
    const splitLines = renderLines(view, 90).filter((l) => l.length > 0);
    expect(splitLines).toHaveLength(2);
    expect(splitLines[0]).toContain("[agent-123]");
    expect(splitLines[1]).toContain("[agent-123]");

    // Restoring matching originKey re-merges the group cleanly.
    view.upsertItem(
      makeToolItem("t2", "read_file", {
        summary: "b.ts",
        origin: "agent-123",
        originKey: '["agent123"]',
        output: "two",
      }),
    );
    expect(renderLines(view, 90).filter((l) => l.length > 0)).toHaveLength(1);
  });

  it("shows Ctrl+O once per run on the first expandable tool at 40 columns and transfers on live upsert", () => {
    const view = makeTranscript();
    const longOutput = "line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7";
    const items: TranscriptItem[] = [
      makeToolItem("c1", "exec_command", {
        summary: "npm run very-long-integration-test-command --verbose",
        output: longOutput,
      }),
      makeToolItem("r1", "read_file", { summary: "a.ts", output: "1\n2\n3" }),
      makeToolItem("r2", "exec_command", { summary: "ls", output: longOutput }),
      { id: "a1", kind: "assistant", text: "Separator between runs." },
      makeToolItem("c2", "exec_command", {
        summary: "cargo test --workspace --all-targets --nocapture",
        output: longOutput,
      }),
      makeToolItem("r3", "read_file", { summary: "b.ts", output: "1\n2" }),
    ];
    view.setItems(items);

    const lines40 = renderLines(view, 40);
    for (const line of lines40) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
    const plain40 = lines40.join("\n");
    // One Ctrl+O omission hint per contiguous tool run (c1 in run 1, c2 in run 2); r2 suppresses it.
    expect(countOccurrences(plain40, "Ctrl+O")).toBe(2);
    const r2Idx40 = lines40.findIndex((l) => l.includes("$ ls"));
    const sepIdx40 = lines40.findIndex((l) => l.includes("Separator between runs."));
    expect(lines40.slice(0, r2Idx40).join("\n")).toContain("Ctrl+O");
    expect(lines40.slice(r2Idx40, sepIdx40).join("\n")).not.toContain("Ctrl+O");
    expect(lines40.slice(sepIdx40).join("\n")).toContain("Ctrl+O");

    // At 80 cols, the first expandable tool in each run keeps Ctrl+O and later tools suppress it.
    const lines80 = renderLines(view, 80);
    const plain80 = lines80.join("\n");
    expect(countOccurrences(plain80, "Ctrl+O")).toBe(2);
    const r2Idx80 = lines80.findIndex((l) => l.includes("$ ls"));
    const sepIdx80 = lines80.findIndex((l) => l.includes("Separator between runs."));
    expect(lines80.slice(0, r2Idx80).join("\n")).toContain("Ctrl+O");
    expect(lines80.slice(r2Idx80, sepIdx80).join("\n")).not.toContain("Ctrl+O");
    expect(lines80.slice(sepIdx80).join("\n")).toContain("Ctrl+O");

    // Shrinking back to 40 cols preserves per-run placement within width bounds.
    const lines40Again = renderLines(view, 40);
    expect(countOccurrences(lines40Again.join("\n"), "Ctrl+O")).toBe(2);

    // Live upsert shortening c1 so it has no omitted output moves Ctrl+O from c1 to r2.
    view.upsertItem(makeToolItem("c1", "exec_command", { summary: "echo ok", output: "ok" }));
    const lines40Updated = renderLines(view, 40);
    expect(countOccurrences(lines40Updated.join("\n"), "Ctrl+O")).toBe(2);
    const r2IdxUpd = lines40Updated.findIndex((l) => l.includes("$ ls"));
    const sepIdxUpd = lines40Updated.findIndex((l) => l.includes("Separator between runs."));
    expect(lines40Updated.slice(0, r2IdxUpd).join("\n")).not.toContain("Ctrl+O");
    expect(lines40Updated.slice(r2IdxUpd, sepIdxUpd).join("\n")).toContain("Ctrl+O");
  });

  it("falls through to a later fitting tool when a leading tool-group cannot fit Ctrl+O at 40 columns", () => {
    const view = makeTranscript();
    const longOutput = "line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7";
    view.setItems([
      makeToolItem("g1", "read_file", {
        summary: "packages/cli/src/tui/screen/transcript.ts",
        origin: "agent-very-long-origin",
        originKey: '["agent-very-long-origin"]',
        output: "1\n2",
      }),
      makeToolItem("g2", "read_file", {
        summary: "packages/cli/src/tui/projection.ts",
        origin: "agent-very-long-origin",
        originKey: '["agent-very-long-origin"]',
        output: "1\n2",
      }),
      makeToolItem("c1", "exec_command", {
        summary: "echo fallthrough",
        output: longOutput,
      }),
    ]);

    const lines40 = renderLines(view, 40);
    for (const line of lines40) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
    expect(countOccurrences(lines40.join("\n"), "Ctrl+O")).toBe(1);
    expect(lines40.find((l) => l.includes("[agent-very-long-origin]"))).not.toContain("Ctrl+O");
    const c1Idx40 = lines40.findIndex((l) => l.includes("$ echo fallthrough"));
    expect(lines40.slice(c1Idx40).join("\n")).toContain("Ctrl+O");

    // At 90 columns the group itself fits Ctrl+O and the trailing command suppresses it.
    const lines90 = renderLines(view, 90);
    expect(countOccurrences(lines90.join("\n"), "Ctrl+O")).toBe(1);
    expect(lines90.find((l) => l.includes("[agent-very-long-origin]"))).toContain("Ctrl+O");
    const c1Idx90 = lines90.findIndex((l) => l.includes("$ echo fallthrough"));
    expect(lines90.slice(c1Idx90).join("\n")).not.toContain("Ctrl+O");
  });

  it("shows collapse hint when expanding grouped tools whose individual calls have one-line or empty results", () => {
    const view = makeTranscript(false);
    view.setItems([
      makeToolItem("l1", "list_dir", { summary: "src/a", output: "index.ts" }),
      makeToolItem("g1", "grep", { summary: "needle in src/a", output: "src/a/index.ts:1:needle" }),
    ]);

    // Collapsed: grouped into one compact block with Ctrl+O expand hint.
    const collapsed = renderLines(view, 80).join("\n");
    expect(countOccurrences(collapsed, "Ctrl+O")).toBe(1);
    expect(collapsed).not.toContain("Ctrl+O to collapse");

    // Expanded: both one-line results render verbatim with one collapse hint.
    view.updateRenderOptions({ toolsExpanded: true });
    const expanded = renderLines(view, 80).join("\n");
    expect(expanded).toContain("index.ts");
    expect(expanded).toContain("src/a/index.ts:1:needle");
    expect(countOccurrences(expanded, "Ctrl+O to collapse")).toBe(1);

    // Collapsing back removes the collapse hint cleanly.
    view.updateRenderOptions({ toolsExpanded: false });
    expect(renderLines(view, 80).join("\n")).not.toContain("Ctrl+O to collapse");

    // Also applies when grouped calls have empty output.
    const emptyGroupView = makeTranscript(true);
    emptyGroupView.setItems([
      makeToolItem("e1", "list_dir", { summary: "empty-a", output: "" }),
      makeToolItem("e2", "list_dir", { summary: "empty-b", output: "" }),
    ]);
    expect(countOccurrences(renderLines(emptyGroupView, 80).join("\n"), "Ctrl+O to collapse")).toBe(
      1,
    );

    // Control: non-grouped one-line tools (e.g. colliding display origins with distinct originKey)
    // do not show a spurious collapse hint when expanded.
    const ungroupedView = makeTranscript(true);
    ungroupedView.setItems([
      makeToolItem("u1", "list_dir", {
        summary: "src/a",
        origin: "agent-123",
        originKey: '["agent123"]',
        output: "a.ts",
      }),
      makeToolItem("u2", "list_dir", {
        summary: "src/b",
        origin: "agent-123",
        originKey: '["other123"]',
        output: "b.ts",
      }),
    ]);
    expect(renderLines(ungroupedView, 80).join("\n")).not.toContain("Ctrl+O to collapse");
  });
});
