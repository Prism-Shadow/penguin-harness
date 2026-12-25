/**
 * Regression tests for nested command-key safety in partial extraction and TUI projection.
 */
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { partialToolCall, toolCall } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { extractPartialCommandArgs } from "@prismshadow/penguin-cli-runtime/tool-render";
import { Transcript, type ToolCallEntry } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { formatToolHeader } from "../src/screen/tool-summary.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ToolTranscriptItem } from "../src/screen/types.js";

function makeView(): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(false),
    copy: getScreenCopy("en"),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 200,
    maxStoredToolLines: 1000,
  });
}

describe("nested command keys in partial extraction and TUI projection", () => {
  it("withholds partial command preview when { or [ precedes target key, while keeping braces inside normal cmd", () => {
    expect(
      extractPartialCommandArgs('{"meta":{"cmd":"echo nested-fake"},"cmd":"echo real"'),
    ).toEqual({});
    expect(
      extractPartialCommandArgs('{"items":[{"cmd":"echo nested-fake"}],"cmd":"echo real"'),
    ).toEqual({});
    expect(extractPartialCommandArgs('{"cmd":"echo {a,b} [1]"')).toEqual({
      command: "echo {a,b} [1]",
    });
    expect(
      extractPartialCommandArgs('{"description":"Run awk","cmd":"awk \'{print $1}\' file"'),
    ).toEqual({
      command: "awk '{print $1}' file",
      description: "Run awk",
    });
  });

  it("never renders nested partial cmd as $ and upgrades once complete JSON arrives", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");
    const view = makeView();

    tr.handle(
      partialToolCall({
        eventType: "start",
        toolCallId: "tc-nested-partial",
        name: "exec_command",
        arguments: '{"meta":{"cmd":"echo nested-fake"},"cmd":"echo real"',
      }),
    );

    const stage1Items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const stage1 = stage1Items[0] as ToolTranscriptItem;
    expect(stage1.command).toBe("");
    expect(stage1.description).toBeUndefined();
    expect(formatToolHeader(stage1, "en")).toEqual({ primary: "Run command" });

    view.setItems(stage1Items);
    const stage1Text = stripTerminalSequences(view.render(96).join("\n"));
    expect(stage1Text).not.toContain("nested-fake");
    expect(stage1Text).not.toContain("$ ");

    tr.handle(
      partialToolCall({
        eventType: "delta",
        toolCallId: "tc-nested-partial",
        name: "exec_command",
        arguments: "}",
      }),
    );

    const stage2Items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const stage2 = stage2Items[0] as ToolTranscriptItem;
    expect(stage2.command).toBe("echo real");
    expect(formatToolHeader(stage2, "en")).toEqual({
      primary: "echo real",
      command: "echo real",
    });

    view.setItems(stage2Items);
    const stage2Text = stripTerminalSequences(view.render(96).join("\n"));
    expect(stage2Text).toContain("$ echo real");
    expect(stage2Text).not.toContain("nested-fake");
  });

  it("disables summary $ fallback for complete command args without top-level cmd or description", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    tr.handle(
      toolCall({
        toolCallId: "tc-nested-complete",
        name: "exec_command",
        arguments: '{"meta":{"cmd":"echo nested-fake"}}',
      }),
    );

    const items = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const item = items[0] as ToolTranscriptItem;
    expect(item.command).toBe("");
    expect(item.description).toBeUndefined();
    expect(formatToolHeader(item, "en")).toEqual({ primary: "Run command" });

    const view = makeView();
    view.setItems(items);
    const rendered = stripTerminalSequences(view.render(96).join("\n"));
    expect(rendered).not.toContain("nested-fake");
    expect(rendered).not.toContain("$ ");
  });

  it("does not inject command:'' for non-command tools or summary-only command entries without raw args", () => {
    const tr = new Transcript();
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    tr.handle(
      toolCall({
        toolCallId: "tc-read",
        name: "read_file",
        arguments: '{"file_path":"/tmp/demo.ts"}',
      }),
    );
    const readItems = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    expect((readItems[0] as ToolTranscriptItem).command).toBeUndefined();

    const summaryOnly: ToolCallEntry = {
      id: 99,
      kind: "tool_call",
      toolCallId: "tc-legacy",
      tag: "tc-legacy",
      name: "exec_command",
      argumentsText: "",
      preview: "exec_command <- $ echo legacy",
      callStreaming: false,
      callComplete: true,
      approvalPending: false,
      output: "",
      outputTruncated: false,
      imageCount: 0,
      isDiffOutput: false,
      outputStreaming: false,
      outputComplete: true,
    };
    const legacyItems = projectTranscriptItems([summaryOnly], [], t, copy);
    const legacy = legacyItems[0] as ToolTranscriptItem;
    expect(legacy.command).toBeUndefined();
    expect(formatToolHeader(legacy, "en")).toEqual({
      primary: "echo legacy",
      command: "echo legacy",
    });
  });
});
