/**
 * Regression tests ensuring shell command identity comes from structured tool arguments
 * (never confused with model descriptions), sanitizes/redacts before painting, preserves
 * quotes/spaces, caches huge-argument JSON.parse once per entry, prioritizes direct `$ ` summaries over
 * heuristics, and keeps interpreter tokens like `bash run.sh` intact.
 */
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import {
  partialToolCall,
  partialToolCallOutput,
  toolCall,
  toolListReady,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTuiCopy } from "../src/copy.js";
import { formatToolSummary, projectTranscriptItems } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { formatToolHeader, stripToolPrefix } from "../src/screen/tool-summary.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolTranscriptItem } from "../src/screen/types.js";

function makeView(toolsExpanded = false): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(false),
    copy: getScreenCopy("en"),
    toolsExpanded,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 200,
    maxStoredToolLines: 1000,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("structured command identity in projection, formatToolHeader, and TranscriptView", () => {
  it("projects cmd/command and description from exec_command args, preserves quotes/spaces, masks --token, and never confuses description with command", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    const cmdWithTrickyParens = "echo  'cost ($ 5)' --token topsecret123";
    const descWithTrickyParens = "Preview ($ example) with --token descsecret456";

    tr.handle(
      toolCall({
        toolCallId: "tc-cmd",
        name: "exec_command",
        arguments: JSON.stringify({
          description: descWithTrickyParens,
          cmd: cmdWithTrickyParens,
        }),
      }),
    );
    tr.handle(
      toolCall({
        toolCallId: "tc-alias",
        name: "exec_command",
        arguments: JSON.stringify({
          description: "Preview ($ example)",
          command: "echo 'cost ($ 5)'",
        }),
      }),
    );

    const items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    expect(items).toHaveLength(2);

    const primaryItem = items[0] as ToolTranscriptItem;
    expect(primaryItem.kind).toBe("tool");
    expect(primaryItem.command).toBe(cmdWithTrickyParens);
    expect(primaryItem.description).toBe(descWithTrickyParens);
    expect(primaryItem.summary).toContain("Preview ($ example)");

    const header = formatToolHeader(primaryItem, "en");
    expect(header).toEqual({
      primary: "Preview ($ example) with --token [REDACTED]",
      secondary: "echo  'cost ($ 5)' --token [REDACTED]",
      command: "echo  'cost ($ 5)' --token [REDACTED]",
    });

    const aliasItem = items[1] as ToolTranscriptItem;
    expect(aliasItem.command).toBe("echo 'cost ($ 5)'");
    expect(aliasItem.description).toBe("Preview ($ example)");
    expect(formatToolHeader(aliasItem, "en")).toEqual({
      primary: "Preview ($ example)",
      secondary: "echo 'cost ($ 5)'",
      command: "echo 'cost ($ 5)'",
    });

    // Collapsed view paints the actual sanitized/redacted `$ command` without leaking tokens or description.
    const collapsedView = makeView(false);
    collapsedView.setItems(items);
    const collapsedText = stripTerminalSequences(collapsedView.render(96).join("\n"));
    expect(collapsedText).toContain("$ echo  'cost ($ 5)' --token [REDACTED]");
    expect(collapsedText).toContain("$ echo 'cost ($ 5)'");
    expect(collapsedText).not.toContain("topsecret123");
    expect(collapsedText).not.toContain("descsecret456");
    expect(collapsedText).not.toContain("Preview ($ example)");

    // Expanded view reveals the description separately while keeping the exact command intact.
    const expandedView = makeView(true);
    expandedView.setItems(items);
    const expandedText = stripTerminalSequences(expandedView.render(96).join("\n"));
    expect(expandedText).toContain("$ echo  'cost ($ 5)' --token [REDACTED]");
    expect(expandedText).toContain("Preview ($ example) with --token [REDACTED]");
    expect(expandedText).not.toContain("topsecret123");
    expect(expandedText).not.toContain("descsecret456");
  });

  it("sanitizes terminal escapes and bidi controls in structured command and description before painting", () => {
    const header = formatToolHeader(
      {
        name: "exec_command",
        command: "\u001b[31mecho\u001b[0m 'a   b'\u202e --token=hunter2\nnext",
        description: "\u001b]0;pwned\u0007Check\u202e --token=secret9",
      },
      "en",
    );
    expect(header).toEqual({
      primary: "Check --token=[REDACTED]",
      secondary: "echo 'a   b' --token=[REDACTED] next",
      command: "echo 'a   b' --token=[REDACTED] next",
    });
  });

  it("never displays a streaming model explanation as a $ command before cmd arrives, and updates cleanly once cmd streams in", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    tr.handle(
      toolListReady([
        {
          name: "exec_command",
          description: "Run shell command",
          parameters: {
            type: "object",
            properties: {
              description: { type: "string" },
              cmd: { type: "string" },
            },
            required: ["description", "cmd"],
          },
        },
      ]),
    );

    // Stage 1: Only description has streamed (including tricky `($ example)` and nested `"cmd":` text).
    tr.handle(
      partialToolCall({
        eventType: "start",
        toolCallId: "tc-stream",
        name: "exec_command",
        arguments: '{"description": "Preview ($ example) mention \\"cmd\\": \\"rm -rf /\\""',
      }),
    );

    const stage1Items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const stage1 = stage1Items[0] as ToolTranscriptItem;
    expect(stage1.command).toBeUndefined();
    expect(stage1.description).toBe('Preview ($ example) mention "cmd": "rm -rf /"');
    expect(stage1.summary).toBeDefined();

    const stage1Header = formatToolHeader(stage1, "en");
    expect(stage1Header.command).toBeUndefined();
    expect(stage1Header.primary).toBe('Preview ($ example) mention "cmd": "rm -rf /"');

    const view = makeView(false);
    view.setItems(stage1Items);
    const stage1Rows = view.render(96).map((row) => stripTerminalSequences(row).trim());
    expect(stage1Rows[0]).toBe('Preview ($ example) mention "cmd": "rm -rf /"');
    for (const row of stage1Rows) {
      expect(row.startsWith("$ ")).toBe(false);
    }

    // Stage 2: Actual `cmd` streams in; TranscriptView reconciles via command/description equality checks.
    tr.handle(
      partialToolCall({
        eventType: "delta",
        toolCallId: "tc-stream",
        name: "exec_command",
        arguments: ', "cmd": "echo \'cost ($ 5)\'"}',
      }),
    );

    const stage2Items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const stage2 = stage2Items[0] as ToolTranscriptItem;
    expect(stage2.command).toBe("echo 'cost ($ 5)'");
    expect(stage2.description).toBe('Preview ($ example) mention "cmd": "rm -rf /"');

    view.setItems(stage2Items);
    const stage2Rendered = stripTerminalSequences(view.render(96).join("\n"));
    expect(stage2Rendered).toContain("$ echo 'cost ($ 5)'");
  });

  it("re-renders TranscriptView when structured command or description changes even with an unchanged summary", () => {
    const view = makeView(true);
    view.setItems([
      {
        id: "t-reconcile",
        kind: "tool",
        name: "exec_command",
        summary: "Static summary",
        description: "Initial note",
        status: "running",
      },
    ]);
    const before = stripTerminalSequences(view.render(80).join("\n"));
    expect(before).toContain("Initial note");
    expect(before).not.toContain("$ echo updated");

    view.upsertItem({
      id: "t-reconcile",
      kind: "tool",
      name: "exec_command",
      summary: "Static summary",
      description: "Updated note",
      command: "echo updated",
      status: "running",
    });
    const after = stripTerminalSequences(view.render(80).join("\n"));
    expect(after).toContain("$ echo updated");
    expect(after).toContain("Updated note");
  });

  it("ignores nested non-top-level cmd keys and caches native JSON.parse once per entry for huge arguments", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    const hugeFiller = "x".repeat(250_000);
    const hugeArgs = JSON.stringify({
      meta: { cmd: "echo nested-fake" },
      description: "Large payload command",
      cmd: "echo 'cost ($ 5)'",
      extra_blob: hugeFiller,
    });
    tr.handle(
      toolCall({
        toolCallId: "tc-huge",
        name: "exec_command",
        arguments: hugeArgs,
      }),
    );

    const parseSpy = vi.spyOn(JSON, "parse");
    const countHugeParses = () => parseSpy.mock.calls.filter(([text]) => text === hugeArgs).length;

    const first = projectTranscriptItems(tr.entries, [], t, copy);
    expect((first[0] as ToolTranscriptItem).command).toBe("echo 'cost ($ 5)'");
    expect((first[0] as ToolTranscriptItem).description).toBe("Large payload command");
    expect(countHugeParses()).toBe(1);

    parseSpy.mockClear();

    // Subsequent streaming frames must reuse the per-entry cache and never re-parse huge arguments.
    for (let i = 0; i < 20; i += 1) {
      tr.handle(
        partialToolCallOutput({ toolCallId: "tc-huge", eventType: "delta", output: `line ${i}\n` }),
      );
      const next = projectTranscriptItems(tr.entries, [], t, copy);
      expect((next[0] as ToolTranscriptItem).command).toBe("echo 'cost ($ 5)'");
    }
    expect(countHugeParses()).toBe(0);
  });

  it("prioritizes direct $-prefixed summaries over ($ description heuristics", () => {
    expect(
      formatToolHeader({ name: "exec_command", summary: "$ echo 'cost ($ 5)'" }, "en"),
    ).toEqual({
      primary: "echo 'cost ($ 5)'",
      command: "echo 'cost ($ 5)'",
    });
    expect(
      formatToolHeader(
        { name: "bash", summary: "bash <- $ echo  'cost ($ 5)' --token secret777" },
        "en",
      ),
    ).toEqual({
      primary: "echo  'cost ($ 5)' --token [REDACTED]",
      command: "echo  'cost ($ 5)' --token [REDACTED]",
    });
    expect(formatToolHeader({ name: "exec_command", summary: "$ echo 'done' ($)" }, "en")).toEqual({
      primary: "echo 'done' ($)",
      command: "echo 'done' ($)",
    });
  });

  it("keeps the bash interpreter in 'bash run.sh' while stripping explicit 'bash <- ...' prefixes", () => {
    expect(stripToolPrefix("bash", "bash run.sh")).toBe("bash run.sh");
    expect(stripToolPrefix("bash", "bash <- run.sh")).toBe("run.sh");
    expect(stripToolPrefix("bash", "bash <- bash run.sh")).toBe("bash run.sh");
    expect(formatToolSummary("bash", "bash run.sh")).toBe("bash run.sh");
    expect(formatToolSummary("bash", "bash <- run.sh")).toBe("run.sh");

    expect(formatToolHeader({ name: "bash", summary: "bash run.sh" }, "en")).toEqual({
      primary: "bash run.sh",
      command: "bash run.sh",
    });
    expect(formatToolHeader({ name: "bash", summary: "bash -lc 'echo  hi'" }, "en")).toEqual({
      primary: "bash -lc 'echo  hi'",
      command: "bash -lc 'echo  hi'",
    });
    expect(formatToolHeader({ name: "bash", summary: "bash <- run.sh" }, "en")).toEqual({
      primary: "run.sh",
      command: "run.sh",
    });
    expect(formatToolHeader({ name: "bash", summary: "bash <- bash run.sh" }, "en")).toEqual({
      primary: "bash run.sh",
      command: "bash run.sh",
    });
    expect(formatToolHeader({ name: "bash", summary: "bash <- $ bash run.sh" }, "en")).toEqual({
      primary: "bash run.sh",
      command: "bash run.sh",
    });
  });
});
