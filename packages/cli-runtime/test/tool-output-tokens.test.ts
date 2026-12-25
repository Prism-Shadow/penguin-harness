/**
 * Estimated tool output token metrics (`ToolCallMetrics.estimatedOutputTokens`).
 *
 * - Given an active tool call streaming ASCII, whitespace-leading, CJK, and split-surrogate
 *   deltas before settling, tracks `estimatedOutputTokens` incrementally to match core's
 *   `approximateTokens`, excludes tool args and preview before output arrives, and replaces
 *   the streaming count with the exact settled estimate without stale or duplicate totals.
 * - Given tool output exceeding `maxToolOutputChars` or server-truncated with larger
 *   `command.raw_output_bytes`, computes `estimatedOutputTokens` from pre-clipping `rawOutput`
 *   text rather than clipped view text or `rawOutputBytes`, while excluding attached images.
 * - Given empty, whitespace-only, `[no output]`, `[image]`, or engine exit-code/signal
 *   trailers when command metadata indicates zero output bytes, omits `estimatedOutputTokens`,
 *   while preserving counts for real stdout matching those strings or non-empty command errors.
 * - Given denied, forbidden, explicitly aborted, or incomplete cut-off tool calls, clears any
 *   prior streaming estimate and omits `estimatedOutputTokens`.
 * - Given `loadHistory`, `handleReplay`, reconnect continuation, duplicate terminal outputs,
 *   nested subagent origins, and legacy `tool_call_id` reuse, produces exact non-duplicated
 *   estimates per entry.
 */
import { describe, expect, it } from "vitest";
import {
  approvalDecision,
  partialToolCall,
  partialToolCallOutput,
  toolCall,
  toolCallOutput,
  withOrigin,
} from "@prismshadow/penguin-core";
import { approximateTokens } from "@prismshadow/penguin-core/context-limits";

import { Transcript } from "../src/transcript/index.js";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

describe("tool-metrics — estimatedOutputTokens active streaming and settlement", () => {
  it("omits before output despite large args/preview, streams incrementally O(chunk), and replaces on settle without duplication", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });
    const hugeArgs = JSON.stringify({ file_path: "big.ts", content: "A".repeat(8_000) });

    // Given a tool call streaming large arguments and waiting for approval before any output arrives
    tr.handle(
      partialToolCall({
        eventType: "start",
        name: "write_file",
        arguments: hugeArgs.slice(0, 200),
        toolCallId: "t_stream",
      }),
    );
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBeUndefined();

    const tc = toolCall({ name: "write_file", arguments: hugeArgs, toolCallId: "t_stream" });
    tr.handle(tc);
    tr.onApprovalRequest({ type: "approval_request", toolCall: tc });
    expect(tr.findToolCall("t_stream")?.preview).toBeTruthy();
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBeUndefined();

    tr.handle(approvalDecision("allow", "t_stream"));
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "t_stream" }));
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBeUndefined();

    // When whitespace-only deltas arrive first, followed by 1-char ASCII deltas
    tr.handle(
      partialToolCallOutput({ eventType: "delta", output: "  \n", toolCallId: "t_stream" }),
    );
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBeUndefined();

    // 3 leading whitespace chars + 5 single-char deltas = 8 ASCII chars -> ceil(8 / 4) = 2 (not 5 * ceil(1/4))
    let streamed = "  \n";
    for (const ch of ["a", "b", "c", "d", "e"]) {
      mono += 50;
      streamed += ch;
      tr.handle(partialToolCallOutput({ eventType: "delta", output: ch, toolCallId: "t_stream" }));
      expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBe(
        approximateTokens(streamed),
      );
    }
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBe(2);

    // Then when tool_call_output settles with a different final text, it replaces (never adds to) the streaming total
    const finalOutput = 'Created "big.ts" (100 lines, 8000 bytes).';
    tr.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "t_stream" }));
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBe(2);

    tr.handle(toolCallOutput({ output: finalOutput, toolCallId: "t_stream", status: "completed" }));
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBe(
      approximateTokens(finalOutput),
    );

    // Late partials and duplicate terminal tool_call_output never alter or double-count the settled estimate
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "Z".repeat(4_000),
        toolCallId: "t_stream",
      }),
    );
    tr.handle(
      toolCallOutput({
        output: "Y".repeat(4_000),
        toolCallId: "t_stream",
        status: "completed",
      }),
    );
    expect(tr.getToolMetrics("t_stream")?.estimatedOutputTokens).toBe(
      approximateTokens(finalOutput),
    );
  });

  it("matches core approximateTokens for CJK, mixed text, and surrogate pairs split across partial chunks", () => {
    const tr = new Transcript();
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"cat zh.txt"}', toolCallId: "u1" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "u1" }));

    // Given CJK, ASCII, and an astral emoji ("🚀" = \ud83d\ude80) split across two deltas
    const rocket = "🚀";
    const chunks = [
      "你好", // 2 wide -> 2
      "abc", // 2 wide + 3 ascii -> 3
      "d", // 2 wide + 4 ascii -> 3
      "e", // 2 wide + 5 ascii -> 4
      rocket[0]!, // leading high surrogate -> +1 wide -> 5
      "", // empty delta preserves pending high surrogate
      rocket[1]!, // trailing low surrogate completes the pair -> still 5 (not 6)
      "世界\n", // +2 wide, +1 ascii (6 ascii total -> ceil(6/4)=2, 5 wide -> 7)
    ];

    let acc = "";
    for (const chunk of chunks) {
      acc += chunk;
      tr.handle(partialToolCallOutput({ eventType: "delta", output: chunk, toolCallId: "u1" }));
      expect(tr.getToolMetrics("u1")?.estimatedOutputTokens).toBe(approximateTokens(acc));
    }
    // 6 ASCII + 5 wide code points = ceil(6/4) + 5 = 7 (distinct from byte-based ceil(22/4) = 6)
    const utf8Bytes = Buffer.byteLength(acc, "utf8");
    expect(utf8Bytes).toBe(22);
    expect(Math.ceil(utf8Bytes / 4)).not.toBe(7);
    expect(tr.getToolMetrics("u1")?.estimatedOutputTokens).toBe(7);

    // When settled with the same CJK+emoji text, final estimate matches exactly
    tr.handle(
      toolCallOutput({
        output: acc,
        toolCallId: "u1",
        status: "completed",
        command: {
          exit_code: 0,
          signal: null,
          background: false,
          raw_output_bytes: Buffer.byteLength(acc, "utf8"),
        },
      }),
    );
    expect(tr.getToolMetrics("u1")?.estimatedOutputTokens).toBe(approximateTokens(acc));
    expect(tr.getToolMetrics("u1")?.estimatedOutputTokens).toBe(7);

    // Given an unpaired high surrogate followed by ASCII across chunks, both code points count accurately
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"raw"}', toolCallId: "u2" }));
    tr.handle(partialToolCallOutput({ eventType: "start", output: "\ud83d", toolCallId: "u2" }));
    tr.handle(partialToolCallOutput({ eventType: "delta", output: "ab", toolCallId: "u2" }));
    expect(tr.getToolMetrics("u2")?.estimatedOutputTokens).toBe(approximateTokens("\ud83dab"));
  });
});

describe("tool-metrics — estimatedOutputTokens truncation, rawOutputBytes independence, and images", () => {
  it("measures pre-clipping rawOutput rather than clipped view output or command.rawOutputBytes", () => {
    // Given a tiny client-side view retention cap so both streaming and settled output are clipped
    const tr = new Transcript({ maxToolOutputChars: 120 });

    const lines120 = Array.from(
      { length: 120 },
      (_, i) => `${String(i + 1).padStart(6)}\tline-${i + 1}`,
    ).join("\n");
    tr.handle(
      toolCall({ name: "read_file", arguments: '{"file_path":"long.ts"}', toolCallId: "r1" }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "start",
        output: lines120.slice(0, 600),
        toolCallId: "r1",
      }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: lines120.slice(600),
        toolCallId: "r1",
      }),
    );
    expect(tr.findToolCall("r1")?.outputTruncated).toBe(true);
    expect(tr.getToolMetrics("r1")?.estimatedOutputTokens).toBe(approximateTokens(lines120));

    // When settled, view output stays clipped <=120 chars while estimatedOutputTokens uses full rawOutput
    tr.handle(toolCallOutput({ output: lines120, toolCallId: "r1", status: "completed" }));
    const entry = tr.findToolCall("r1")!;
    expect(entry.outputTruncated).toBe(true);
    expect(entry.output.length).toBeLessThanOrEqual(120);
    expect(tr.getToolMetrics("r1")?.estimatedOutputTokens).toBe(approximateTokens(lines120));
    expect(tr.getToolMetrics("r1")?.estimatedOutputTokens).toBeGreaterThan(
      approximateTokens(entry.output),
    );

    // Given a server-truncated command whose rawOutputBytes (50_000) far exceeds tool_call_output.output
    const serverTruncated =
      "head\n[output truncated: kept first 4 and last 4 of 50000 chars]\ntail";
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"cat huge"}', toolCallId: "c_trunc" }),
    );
    tr.handle(
      toolCallOutput({
        output: serverTruncated,
        toolCallId: "c_trunc",
        status: "completed",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 50_000 },
      }),
    );
    expect(tr.getToolMetrics("c_trunc")?.estimatedOutputTokens).toBe(
      approximateTokens(serverTruncated),
    );
  });

  it("never counts or encodes attached image payloads and omits image-only placeholder outputs", () => {
    const tr = new Transcript();
    const hugeBase64Image = `data:image/png;base64,${"A".repeat(120_000)}`;

    // Given read_file returning an image plus a brief text descriptor
    tr.handle(
      toolCall({ name: "read_file", arguments: '{"file_path":"pic.png"}', toolCallId: "img_desc" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "img_desc" }));
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "image/png, 12.3 kB",
        images: [hugeBase64Image],
        toolCallId: "img_desc",
      }),
    );
    expect(tr.getToolMetrics("img_desc")?.estimatedOutputTokens).toBe(
      approximateTokens("image/png, 12.3 kB"),
    );

    tr.handle(
      toolCallOutput({
        output: "image/png, 12.3 kB",
        images: [hugeBase64Image],
        toolCallId: "img_desc",
        status: "completed",
      }),
    );
    expect(tr.getToolMetrics("img_desc")?.estimatedOutputTokens).toBe(
      approximateTokens("image/png, 12.3 kB"),
    );

    // Given image-only tool outputs with empty, [no output], or [image] placeholder text
    for (const [id, output] of [
      ["img_empty", ""],
      ["img_no_out", "[no output]"],
      ["img_placeholder", "[image]"],
      ["img_multi_placeholder", "[image]\n[image]"],
    ] as const) {
      tr.handle(toolCall({ name: "mcp__browser__screenshot", arguments: "{}", toolCallId: id }));
      tr.handle(
        partialToolCallOutput({
          eventType: "delta",
          output: "",
          images: [hugeBase64Image],
          toolCallId: id,
        }),
      );
      expect(tr.getToolMetrics(id)?.estimatedOutputTokens).toBeUndefined();

      tr.handle(
        toolCallOutput({
          output,
          images: [hugeBase64Image],
          toolCallId: id,
          status: "completed",
        }),
      );
      expect(tr.getToolMetrics(id)?.estimatedOutputTokens).toBeUndefined();
    }
  });
});

describe("tool-metrics — estimatedOutputTokens empty, sentinel, trailer, denied, and aborted omissions", () => {
  it("omits empty outputs, [no output] sentinels, and empty command exit/signal trailers while keeping genuine stdout", () => {
    const tr = new Transcript();

    // 1. Empty & whitespace-only outputs -> omitted
    for (const [id, output] of [
      ["e_empty", ""],
      ["e_ws", "   \n\t  "],
      ["e_mcp_sentinel", "[no output]"],
    ] as const) {
      tr.handle(toolCall({ name: "mcp__svc__ping", arguments: "{}", toolCallId: id }));
      tr.handle(toolCallOutput({ output, toolCallId: id, status: "completed" }));
      expect(tr.getToolMetrics(id)?.estimatedOutputTokens).toBeUndefined();
    }

    // 2. Command with raw_output_bytes: 0 and [no output] / [exit code: N] / [terminated by signal ...] -> omitted
    // Even if streaming saw the engine's finalization note delta right before settlement.
    const emptyCommands = [
      {
        id: "cmd_true",
        output: "[no output]",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 0 },
      },
      {
        id: "cmd_false",
        output: "[exit code: 1]",
        command: { exit_code: 1, signal: null, background: false, raw_output_bytes: 0 },
      },
      {
        id: "cmd_unknown_code",
        output: "[exit code: unknown]",
        command: { exit_code: null, signal: null, background: false, raw_output_bytes: 0 },
      },
      {
        id: "cmd_sigterm",
        output: "[terminated by signal SIGTERM]",
        command: { exit_code: null, signal: "SIGTERM", background: false, raw_output_bytes: 0 },
      },
    ] as const;

    for (const item of emptyCommands) {
      tr.handle(
        toolCall({ name: "exec_command", arguments: '{"cmd":"noop"}', toolCallId: item.id }),
      );
      tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: item.id }));
      tr.handle(
        partialToolCallOutput({ eventType: "delta", output: item.output, toolCallId: item.id }),
      );
      tr.handle(partialToolCallOutput({ eventType: "stop", toolCallId: item.id }));
      tr.handle(
        toolCallOutput({
          output: item.output,
          toolCallId: item.id,
          status: "completed",
          command: item.command,
        }),
      );
      expect(tr.getToolMetrics(item.id)?.estimatedOutputTokens).toBeUndefined();
    }

    // 3. Genuine subprocess stdout that happens to look like a sentinel or trailer (raw_output_bytes > 0) -> counted
    tr.handle(
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"echo \\"[exit code: 1]\\""}',
        toolCallId: "cmd_spoof_exit",
      }),
    );
    tr.handle(
      toolCallOutput({
        output: "[exit code: 1]",
        toolCallId: "cmd_spoof_exit",
        status: "completed",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 14 },
      }),
    );
    expect(tr.getToolMetrics("cmd_spoof_exit")?.estimatedOutputTokens).toBe(
      approximateTokens("[exit code: 1]"),
    );

    tr.handle(
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"echo \\"[no output]\\""}',
        toolCallId: "cmd_spoof_no_out",
      }),
    );
    tr.handle(
      toolCallOutput({
        output: "[no output]",
        toolCallId: "cmd_spoof_no_out",
        status: "completed",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 11 },
      }),
    );
    expect(tr.getToolMetrics("cmd_spoof_no_out")?.estimatedOutputTokens).toBe(
      approximateTokens("[no output]"),
    );

    // 4. Non-zero exit with actual output text -> counted
    const errOut = "error: boom\n[exit code: 1]";
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"fail"}', toolCallId: "cmd_err" }),
    );
    tr.handle(
      toolCallOutput({
        output: errOut,
        toolCallId: "cmd_err",
        status: "completed",
        command: { exit_code: 1, signal: null, background: false, raw_output_bytes: 12 },
      }),
    );
    expect(tr.getToolMetrics("cmd_err")?.estimatedOutputTokens).toBe(approximateTokens(errOut));

    // 5. Legacy trace without command metadata -> does not assume [exit code: 1] is empty
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"legacy"}', toolCallId: "cmd_leg" }),
    );
    tr.handle(
      toolCallOutput({ output: "[exit code: 1]", toolCallId: "cmd_leg", status: "completed" }),
    );
    expect(tr.getToolMetrics("cmd_leg")?.estimatedOutputTokens).toBe(
      approximateTokens("[exit code: 1]"),
    );

    // 6. Fatal tool error with explanatory text -> counted; fatal with empty text -> omitted
    const fatalMsg = "[tool error] permission denied";
    tr.handle(toolCall({ name: "read_file", arguments: '{"file_path":"x"}', toolCallId: "f_msg" }));
    tr.handle(toolCallOutput({ output: fatalMsg, toolCallId: "f_msg", status: "fatal" }));
    expect(tr.getToolMetrics("f_msg")?.estimatedOutputTokens).toBe(approximateTokens(fatalMsg));

    tr.handle(
      toolCall({ name: "read_file", arguments: '{"file_path":"y"}', toolCallId: "f_empty" }),
    );
    tr.handle(toolCallOutput({ output: "", toolCallId: "f_empty", status: "fatal" }));
    expect(tr.getToolMetrics("f_empty")?.estimatedOutputTokens).toBeUndefined();
  });

  it("omits estimatedOutputTokens for denied, forbidden, explicitly aborted, and incomplete cut-off calls", () => {
    const tr = new Transcript();

    // Denied and forbidden calls omit even after synthetic tool_call_output arrives
    for (const [id, decision, text] of [
      ["c_deny", "deny", "Tool call denied by user."],
      ["c_forb", "forbidden", "Tool call denied by policy."],
    ] as const) {
      const tc = toolCall({
        name: "exec_command",
        arguments: '{"cmd":"rm -rf /"}',
        toolCallId: id,
      });
      tr.onApprovalRequest({ type: "approval_request", toolCall: tc });
      tr.handle(tc);
      tr.handle(approvalDecision(decision, id));
      tr.handle(toolCallOutput({ output: text, toolCallId: id, status: "aborted" }));
      expect(tr.getToolMetrics(id)?.estimatedOutputTokens).toBeUndefined();
    }

    // Explicitly aborted call clears any streaming estimate it accumulated before interruption
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 30"}', toolCallId: "c_abort" }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "start",
        output: "partial output\n",
        toolCallId: "c_abort",
      }),
    );
    expect(tr.getToolMetrics("c_abort")?.estimatedOutputTokens).toBe(
      approximateTokens("partial output\n"),
    );
    tr.handle(
      toolCallOutput({
        output: "partial output\n[interrupted: tool aborted by user]",
        toolCallId: "c_abort",
        status: "aborted",
        command: { exit_code: null, signal: "SIGTERM", background: false, raw_output_bytes: 15 },
      }),
    );
    expect(tr.getToolMetrics("c_abort")?.phase).toBe("aborted");
    expect(tr.getToolMetrics("c_abort")?.estimatedOutputTokens).toBeUndefined();

    // Incomplete cut-off tool call closed via endTask clears streaming estimate and omits on aborted phase
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"tail -f"}', toolCallId: "c_cut" }),
    );
    tr.handle(
      partialToolCallOutput({ eventType: "start", output: "streamed chunk", toolCallId: "c_cut" }),
    );
    expect(tr.getToolMetrics("c_cut")?.estimatedOutputTokens).toBe(
      approximateTokens("streamed chunk"),
    );
    tr.endTask();
    expect(tr.getToolMetrics("c_cut")?.phase).toBe("aborted");
    expect(tr.getToolMetrics("c_cut")?.estimatedOutputTokens).toBeUndefined();
  });
});

describe("tool-metrics — estimatedOutputTokens replay, dedup, subagents, and legacy id reuse", () => {
  it("computes settled estimates on loadHistory, streams across handleReplay + live deltas, and isolates origins/reused ids", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono, maxToolOutputChars: 100 });
    const longHistoryOutput = "历史记录line\n".repeat(40);

    // 1. loadHistory: settled truncated CJK call gets pre-clipping estimate; empty/aborted omit
    tr.loadHistory(
      [
        at(
          "2026-12-16T00:00:00.000Z",
          toolCall({ name: "read_file", arguments: '{"file_path":"zh.log"}', toolCallId: "h_ok" }),
        ),
        at(
          "2026-12-16T00:00:01.000Z",
          toolCallOutput({ output: longHistoryOutput, toolCallId: "h_ok", status: "completed" }),
        ),
        at(
          "2026-12-16T00:00:02.000Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"false"}', toolCallId: "h_empty" }),
        ),
        at(
          "2026-12-16T00:00:03.000Z",
          toolCallOutput({
            output: "[exit code: 1]",
            toolCallId: "h_empty",
            status: "completed",
            command: { exit_code: 1, signal: null, background: false, raw_output_bytes: 0 },
          }),
        ),
        at(
          "2026-12-16T00:00:04.000Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 9"}', toolCallId: "h_cut" }),
        ),
        at(
          "2026-12-16T00:00:04.200Z",
          partialToolCallOutput({ eventType: "start", output: "partial", toolCallId: "h_cut" }),
        ),
      ],
      { activeRun: false },
    );

    expect(tr.findToolCall("h_ok")?.outputTruncated).toBe(true);
    expect(tr.getToolMetrics("h_ok")).toMatchObject({
      fromReplay: true,
      estimatedOutputTokens: approximateTokens(longHistoryOutput),
    });
    expect(tr.getToolMetrics("h_empty")?.estimatedOutputTokens).toBeUndefined();
    expect(tr.getToolMetrics("h_cut")?.phase).toBe("aborted");
    expect(tr.getToolMetrics("h_cut")?.estimatedOutputTokens).toBeUndefined();

    // 2. handleReplay mid-run join -> live delta -> reconnect -> settled replacement + duplicate dedup
    mono = 5_000;
    const replayChunk = "R".repeat(400);
    tr.handleReplay([
      at(
        "2026-12-16T00:01:00.000Z",
        toolCall({ name: "exec_command", arguments: '{"cmd":"make"}', toolCallId: "j1" }),
      ),
      at(
        "2026-12-16T00:01:01.000Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "j1" }),
      ),
      at(
        "2026-12-16T00:01:05.000Z",
        partialToolCallOutput({ eventType: "delta", output: replayChunk, toolCallId: "j1" }),
      ),
    ]);
    expect(tr.getToolMetrics("j1")?.estimatedOutputTokens).toBe(approximateTokens(replayChunk));

    mono = 5_200;
    const liveChunk = "完成!";
    tr.handle(partialToolCallOutput({ eventType: "delta", output: liveChunk, toolCallId: "j1" }));
    expect(tr.getToolMetrics("j1")?.estimatedOutputTokens).toBe(
      approximateTokens(replayChunk + liveChunk),
    );

    // Reconnect followed by final settlement replaces streaming estimate once; duplicate terminal output is ignored
    mono = 6_000;
    tr.onReconnect();
    const settledText = `${replayChunk}${liveChunk}\nfinal summary`;
    tr.handle(
      toolCallOutput({
        output: settledText,
        toolCallId: "j1",
        status: "completed",
        command: {
          exit_code: 0,
          signal: null,
          background: false,
          raw_output_bytes: Buffer.byteLength(settledText, "utf8"),
        },
      }),
    );
    const expectedSettled = approximateTokens(settledText);
    expect(tr.getToolMetrics("j1")?.estimatedOutputTokens).toBe(expectedSettled);

    tr.handle(
      toolCallOutput({
        output: "duplicate-overwrite-should-be-ignored".repeat(50),
        toolCallId: "j1",
        status: "completed",
      }),
    );
    expect(tr.getToolMetrics("j1")?.estimatedOutputTokens).toBe(expectedSettled);

    // 3. Colliding tool_call_id across parent/child origins and legacy id reuse remain isolated
    tr.handle(toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "dup" }));
    tr.handle(
      partialToolCallOutput({ eventType: "start", output: "parent-text", toolCallId: "dup" }),
    );
    tr.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"echo hi"}', toolCallId: "dup" }),
        "sub-1",
      ),
    );
    tr.handle(
      withOrigin(
        toolCallOutput({
          output: "子代理输出",
          toolCallId: "dup",
          status: "completed",
          command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 15 },
        }),
        "sub-1",
      ),
    );
    expect(tr.getToolMetrics("dup")?.estimatedOutputTokens).toBe(approximateTokens("parent-text"));
    expect(tr.getToolMetrics("dup", { origin: ["sub-1"] })?.estimatedOutputTokens).toBe(
      approximateTokens("子代理输出"),
    );

    // Legacy id reuse in main scope keeps historical entry's estimate distinct from the new entry
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"v1"}', toolCallId: "reuse" }));
    tr.handle(toolCallOutput({ output: "first", toolCallId: "reuse", status: "completed" }));
    const firstEntry = tr.findToolCall("reuse")!;
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"v2"}', toolCallId: "reuse" }));
    tr.handle(
      toolCallOutput({
        output: "second output much longer than first",
        toolCallId: "reuse",
        status: "completed",
      }),
    );
    const secondEntry = tr.findToolCall("reuse")!;
    expect(tr.getToolMetricsForEntry(firstEntry).estimatedOutputTokens).toBe(
      approximateTokens("first"),
    );
    expect(tr.getToolMetricsForEntry(secondEntry).estimatedOutputTokens).toBe(
      approximateTokens("second output much longer than first"),
    );
  });
});
