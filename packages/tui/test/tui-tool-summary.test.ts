import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import {
  boundToolLines,
  formatToolHeader,
  summarizeToolOutput,
  type BoundedToolOutput,
} from "../src/screen/tool-summary.js";

function bounded(lines: readonly string[], declaredTotalLines?: number): BoundedToolOutput {
  return boundToolLines(lines, 2000, 4, declaredTotalLines);
}

function makeMetrics(overrides: Partial<ToolCallMetrics> = {}): ToolCallMetrics {
  return {
    key: "m:1",
    toolCallId: "c1",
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
    ...overrides,
  };
}

describe("formatToolHeader command normalization", () => {
  it("normalizes exec_command, bash, shell, and run_command into sanitized header.command without '$ ' prefix", () => {
    for (const name of ["exec_command", "bash", "shell", "run_command", "BASH", "Run_Command"]) {
      expect(formatToolHeader({ name, summary: "$ git status" }, "en")).toEqual({
        primary: "git status",
        command: "git status",
      });
      expect(formatToolHeader({ name, summary: `${name} <- $   ls -la` }, "en")).toEqual({
        primary: "ls -la",
        command: "ls -la",
      });
      expect(formatToolHeader({ name, summary: "List files ($ ls -la)" }, "en")).toEqual({
        primary: "List files",
        secondary: "ls -la",
        command: "ls -la",
      });
      expect(formatToolHeader({ name, summary: "ls -la ($ ls -la)" }, "en")).toEqual({
        primary: "ls -la",
        command: "ls -la",
      });
    }
  });

  it("preserves shell variables/subshells starting with $ and sanitizes/redacts command text", () => {
    expect(formatToolHeader({ name: "bash", summary: "$HOME/bin/run --flag" }, "en")).toEqual({
      primary: "$HOME/bin/run --flag",
      command: "$HOME/bin/run --flag",
    });
    expect(formatToolHeader({ name: "shell", summary: "$(which node) -v" }, "en")).toEqual({
      primary: "$(which node) -v",
      command: "$(which node) -v",
    });
    const dirty = formatToolHeader(
      { name: "run_command", summary: "$ \u001b[31mecho\u001b[0m hi\nnext" },
      "en",
    );
    expect(dirty).toEqual({
      primary: "echo hi next",
      command: "echo hi next",
    });
  });

  it("never invents header.command from missing, blank, or prompt-only summaries", () => {
    for (const name of ["exec_command", "bash", "shell", "run_command"]) {
      for (const summary of [undefined, "", "   ", name, "$", "$   ", `${name} $ `]) {
        const en = formatToolHeader({ name, ...(summary !== undefined ? { summary } : {}) }, "en");
        expect(en).toEqual({ primary: "Run command" });
        expect(en.command).toBeUndefined();

        const zh = formatToolHeader({ name, ...(summary !== undefined ? { summary } : {}) }, "zh");
        expect(zh).toEqual({ primary: "运行命令" });
        expect(zh.command).toBeUndefined();
      }

      const descOnly = formatToolHeader({ name, summary: "Check build ($ )" }, "en");
      expect(descOnly).toEqual({ primary: "Check build" });
      expect(descOnly.command).toBeUndefined();

      const descClosedEmpty = formatToolHeader({ name, summary: "Check build ($)" }, "en");
      expect(descClosedEmpty).toEqual({ primary: "Check build" });
      expect(descClosedEmpty.command).toBeUndefined();
    }
  });

  it("keeps non-command headers unchanged", () => {
    expect(formatToolHeader({ name: "read_file", summary: "src/index.ts" }, "en")).toEqual({
      primary: "Read src/index.ts",
    });
    expect(formatToolHeader({ name: "input_command", summary: "yes" }, "en")).toEqual({
      primary: "Input yes",
    });
    expect(formatToolHeader({ name: "custom_tool", summary: "arg" }, "en")).toEqual({
      primary: "custom_tool arg",
    });
  });
});

describe("summarizeToolOutput Pi command preview", () => {
  it("returns up to 5 contiguous most recent lines in order for running and done command tools", () => {
    const lines = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"];
    for (const name of ["exec_command", "bash", "shell", "run_command"]) {
      for (const status of ["running", "done"] as const) {
        const res = summarizeToolOutput(
          { name, summary: "echo test", status },
          bounded(lines),
          "en",
        );
        expect(res.failed).toBe(false);
        expect(res.diffMode).toBe(false);
        expect(res.rows).toEqual([
          { text: "L4", tone: "dim" },
          { text: "L5", tone: "dim" },
          { text: "L6", tone: "dim" },
          { text: "L7", tone: "dim" },
          { text: "L8", tone: "dim" },
        ]);
        expect(res.hiddenLines).toBe(3);
      }
    }
  });

  it("trims only leading and trailing blank padding, preserves interior blanks, and excludes unshown padding from hiddenLines", () => {
    // <= 5 lines after trimming padding: interior blank preserved, hiddenLines is 0.
    const shortPadded = ["", "  ", "first", "", "third", "  \t ", ""];
    const resShort = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      bounded(shortPadded),
      "en",
    );
    expect(resShort.rows.map((r) => r.text)).toEqual(["first", "", "third"]);
    expect(resShort.hiddenLines).toBe(0);

    // > 5 lines with interior blank inside the 5-line tail and outer padding on both ends.
    const longPadded = ["", "", "L1", "L2", "L3", "", "L5", "L6", "", ""];
    const resLong = summarizeToolOutput(
      { name: "exec_command", summary: "cmd", status: "done" },
      bounded(longPadded),
      "en",
    );
    expect(resLong.rows.map((r) => r.text)).toEqual(["L2", "L3", "", "L5", "L6"]);
    expect(resLong.hiddenLines).toBe(1);

    // Leading blank at top edge of 5-line tail window is trimmed so preview never starts blank.
    const edgeBlank = ["L1", "", "L3", "L4", "L5", "L6"];
    const resEdge = summarizeToolOutput(
      { name: "shell", summary: "cmd", status: "running" },
      bounded(edgeBlank),
      "en",
    );
    expect(resEdge.rows.map((r) => r.text)).toEqual(["L3", "L4", "L5", "L6"]);
    expect(resEdge.hiddenLines).toBe(2);

    // All blank output produces no rows and zero hiddenLines.
    const allBlank = ["", "   ", "\t", ""];
    const resBlank = summarizeToolOutput(
      { name: "run_command", summary: "cmd", status: "done" },
      bounded(allBlank),
      "en",
    );
    expect(resBlank.rows).toEqual([]);
    expect(resBlank.hiddenLines).toBe(0);
  });

  it("stays contiguous within bounded tail and accurately counts hiddenLines when middle lines were dropped", () => {
    const raw = ["", ...Array.from({ length: 18 }, (_, i) => `L${i + 1}`), "", ""];
    const b = boundToolLines(raw, 10, 4);
    const res = summarizeToolOutput(
      { name: "exec_command", summary: "cmd", status: "done" },
      b,
      "en",
    );
    expect(res.rows.map((r) => r.text)).toEqual(["L14", "L15", "L16", "L17", "L18"]);
    expect(res.hiddenLines).toBe(13);

    // Small tail (< 5 lines) with droppedMiddle must not bridge across dropped middle into head.
    const tinyTail = boundToolLines(
      Array.from({ length: 20 }, (_, i) => `L${i + 1}`),
      6,
      4,
    );
    const resTiny = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "done" },
      tinyTail,
      "en",
    );
    expect(resTiny.rows.map((r) => r.text)).toEqual(["L19", "L20"]);
    expect(resTiny.hiddenLines).toBe(18);

    // Tail-only upstream truncation (headCount = 0).
    const tailOnly: BoundedToolOutput = {
      lines: ["", "L18", "", "L20", ""],
      totalLines: 20,
      droppedMiddle: 15,
      headCount: 0,
    };
    const resTailOnly = summarizeToolOutput(
      { name: "bash", summary: "cmd", status: "running" },
      tailOnly,
      "en",
    );
    expect(resTailOnly.rows.map((r) => r.text)).toEqual(["L18", "", "L20"]);
    expect(resTailOnly.hiddenLines).toBe(16);
  });

  it("does not filter test or search command output and keeps neutral empty-search suppression", () => {
    const testLines = [
      "RUN v3.0.0",
      " ✓ test/a.test.ts (2)",
      " ✓ test/b.test.ts (3)",
      " Test Files  2 passed (2)",
      "      Tests  5 passed (5)",
      "   Duration  1.20s",
    ];
    const testRes = summarizeToolOutput(
      { name: "exec_command", summary: "pnpm vitest run", status: "done" },
      bounded(testLines),
      "en",
      "pnpm vitest run",
    );
    expect(testRes.rows).toEqual(testLines.slice(-5).map((text) => ({ text, tone: "dim" })));
    expect(testRes.hiddenLines).toBe(1);

    const rgLines = ["src/a.ts:1:foo", "src/a.ts:2:foo", "src/b.ts:5:foo", "src/b.ts:8:foo"];
    const rgWithMetrics = summarizeToolOutput(
      {
        name: "exec_command",
        summary: "rg foo src/",
        status: "done",
        metrics: makeMetrics({
          command: { exitCode: 0, signal: null, background: false },
          result: { kind: "search", unit: "matches", count: 4, fileCount: 2 },
        }),
      },
      bounded(rgLines),
      "en",
      "rg foo src/",
    );
    expect(rgWithMetrics.rows.map((r) => r.text)).toEqual(rgLines);
    expect(rgWithMetrics.hiddenLines).toBe(0);

    const rgLegacy = summarizeToolOutput(
      { name: "bash", summary: "rg foo src/", status: "done" },
      bounded(rgLines),
      "en",
      "rg foo src/",
    );
    expect(rgLegacy.rows.map((r) => r.text)).toEqual(rgLines);
    expect(rgLegacy.hiddenLines).toBe(0);

    // Structured neutral empty-search with [no output] + [exit code: 1] stays suppressed.
    const rgEmpty = summarizeToolOutput(
      {
        name: "exec_command",
        summary: "rg needle src/",
        status: "done",
        metrics: makeMetrics({
          command: { exitCode: 1, signal: null, background: false },
          result: { kind: "search", unit: "matches", count: 0 },
        }),
      },
      bounded(["[no output]", "[exit code: 1]"]),
      "en",
    );
    expect(rgEmpty).toEqual({ failed: false, diffMode: false, rows: [], hiddenLines: 0 });
  });

  it("excludes stripped trailing exit markers from hiddenLines on neutral exit 1 with output", () => {
    const res = summarizeToolOutput(
      {
        name: "exec_command",
        summary: "rg needle src/",
        status: "done",
        metrics: makeMetrics({
          command: { exitCode: 1, signal: null, background: false },
          result: { kind: "search", unit: "matches", count: 0 },
        }),
      },
      bounded(["", "note 1", "note 2", "", "[exit code: 1]", ""]),
      "en",
    );
    expect(res.failed).toBe(false);
    expect(res.rows.map((r) => r.text)).toEqual(["note 1", "note 2"]);
    expect(res.hiddenLines).toBe(0);
  });
});

describe("summarizeToolOutput failures, authority, diff, read, and non-command", () => {
  it("shows useful errors even outside the 5-line tail and never duplicates structured exit markers", () => {
    const lines = [
      "starting build",
      "TypeError: cannot read property 'id' of undefined",
      "    at render (src/app.ts:10:4)",
      "    at run (src/index.ts:22:2)",
      "cleanup step 1",
      "cleanup step 2",
      "cleanup step 3",
      "cleanup step 4",
      "cleanup step 5",
      "[exit code: 2]",
      "",
    ];

    for (const item of [
      {
        name: "exec_command",
        summary: "pnpm build",
        status: "done" as const,
        metrics: makeMetrics({ command: { exitCode: 2, signal: null, background: false } }),
      },
      {
        name: "bash",
        summary: "pnpm build",
        status: "error" as const,
        metrics: makeMetrics({
          phase: "failed",
          command: { exitCode: 2, signal: null, background: false },
        }),
      },
      {
        name: "run_command",
        summary: "pnpm build",
        status: "done" as const,
        metrics: makeMetrics({
          phase: "failed",
          command: { exitCode: 2, signal: null, background: false },
        }),
      },
    ]) {
      const res = summarizeToolOutput(item, bounded(lines), "en");
      expect(res.failed).toBe(true);
      expect(res.rows).toEqual([
        { text: "TypeError: cannot read property 'id' of undefined", tone: "danger" },
      ]);
      expect(res.rows.some((r) => r.text.includes("[exit code: 2]"))).toBe(false);
      // 9 real output lines (marker + trailing blank stripped), 1 shown -> 8 hidden.
      expect(res.hiddenLines).toBe(8);
    }

    // Marker-only structured failure produces zero rows and zero hiddenLines.
    const markerOnly = summarizeToolOutput(
      {
        name: "bash",
        summary: "false",
        status: "done",
        metrics: makeMetrics({ command: { exitCode: 1, signal: null, background: false } }),
      },
      bounded(["[exit code: 1]"]),
      "en",
    );
    expect(markerOnly).toEqual({ failed: true, diffMode: false, rows: [], hiddenLines: 0 });

    // Signal failure avoids duplicating [terminated by signal SIGTERM].
    const signaled = summarizeToolOutput(
      {
        name: "shell",
        summary: "sleep 99",
        status: "done",
        metrics: makeMetrics({ command: { exitCode: null, signal: "SIGTERM", background: false } }),
      },
      bounded(["killed", "[terminated by signal SIGTERM]"]),
      "en",
    );
    expect(signaled).toEqual({
      failed: true,
      diffMode: false,
      rows: [{ text: "killed", tone: "danger" }],
      hiddenLines: 0,
    });
  });

  it("preserves authoritative exit semantics and legacy fallback exit marker detection", () => {
    // Spoofed stdout marker under authoritative exit 0 stays non-failing and visible.
    const spoofed = summarizeToolOutput(
      {
        name: "bash",
        summary: 'echo "[exit code: 2]"',
        status: "done",
        metrics: makeMetrics({ command: { exitCode: 0, signal: null, background: false } }),
      },
      bounded(["[exit code: 2]"]),
      "en",
    );
    expect(spoofed).toEqual({
      failed: false,
      diffMode: false,
      rows: [{ text: "[exit code: 2]", tone: "dim" }],
      hiddenLines: 0,
    });

    // Legacy done bash command without metrics detects trailing exit marker.
    const legacyFail = summarizeToolOutput(
      { name: "bash", summary: "tsc", status: "done" },
      bounded(["error TS2322: bad", "[exit code: 2]"]),
      "en",
    );
    expect(legacyFail.failed).toBe(true);
    expect(legacyFail.rows).toEqual([
      { text: "error TS2322: bad", tone: "danger" },
      { text: "[exit code: 2]", tone: "danger" },
    ]);
    expect(legacyFail.hiddenLines).toBe(0);
  });

  it("preserves diff summary, read_file suppression, and non-command summarization", () => {
    const diffLines = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1,2 +1,2 @@",
      "-const a = 1;",
      "+const a = 2;",
      " export { a };",
    ];
    const cmdDiff = summarizeToolOutput(
      { name: "bash", summary: "git diff", status: "done" },
      bounded(diffLines),
      "en",
    );
    expect(cmdDiff).toEqual({
      failed: false,
      diffMode: true,
      rows: [
        { text: "-const a = 1;", tone: "diff" },
        { text: "+const a = 2;", tone: "diff" },
      ],
      hiddenLines: 5,
    });

    const readDone = summarizeToolOutput(
      { name: "read_file", summary: "src/a.ts", status: "done" },
      bounded(["1\ta", "2\tb", "3\tc"]),
      "en",
    );
    expect(readDone).toEqual({ failed: false, diffMode: false, rows: [], hiddenLines: 3 });

    const nonCmdDone = summarizeToolOutput(
      { name: "custom_tool", summary: "fetch", status: "done" },
      bounded(["> noise", "first line", "middle 1", "middle 2", "last line"]),
      "en",
    );
    expect(nonCmdDone).toEqual({
      failed: false,
      diffMode: false,
      rows: [
        { text: "first line", tone: "dim" },
        { text: "last line", tone: "dim" },
      ],
      hiddenLines: 3,
    });

    const nonCmdRunning = summarizeToolOutput(
      { name: "custom_tool", summary: "fetch", status: "running" },
      bounded(["a", "b", "c", "d"]),
      "en",
    );
    expect(nonCmdRunning).toEqual({
      failed: false,
      diffMode: false,
      rows: [
        { text: "c", tone: "dim" },
        { text: "d", tone: "dim" },
      ],
      hiddenLines: 2,
    });
  });
});
