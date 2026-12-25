/**
 * Live per-tool execution metrics and verified result counts for `Transcript`.
 *
 * - Given a tool call streaming arguments, awaiting approval, then allowed, keeps execution
 *   `elapsedMs` null until `partial_tool_call_output.start` and excludes arg streaming & approval wait.
 * - Given a denied or policy-forbidden tool call, reports `denied` / `forbidden` with `elapsedMs: null`
 *   even after the synthetic aborted `tool_call_output` arrives.
 * - Given live UTF-8 streaming deltas (including multi-byte CJK), measures 1-second monotonic
 *   sliding-window `rateBytesPerSec`, reports `lastOutputAgeMs`, decays rate to exact `0` after 1s
 *   silence, and transitions to `quiet` past `quietThresholdMs`.
 * - Given a running command that never receives output, distinguishes `outputState: "never"`,
 *   `lastOutputAgeMs: null`, and `rateBytesPerSec: null` from measured `0 B/s`.
 * - Given structured command metadata (`exit 0`, `exit 1`, `SIGTERM`, `background`, stdout spoofing)
 *   vs legacy `completed` without metadata, classifies phases truthfully without defaulting `completed`
 *   to `exit 0` or scraping stdout.
 * - Given `read_file`, `write_file`, and `edit_file` outputs (empty, windowed, bounded >64KiB, image,
 *   created vs overwritten with/without diff, complete vs partial hunks including `++`/`--` lines),
 *   extracts verified result counts and withholds unconfirmed diff counts.
 * - Given search commands (`rg`, `grep`, `git grep`, `find`, `fd`, `git ls-files`), distinguishes
 *   confirmed `0` matches (`rg` exit 1 + empty body) and exact counts from unknown on errors,
 *   truncation, context flags, pipelines, or legacy traces without structured exit codes.
 * - Given MCP tool calls (`mcp__<server>__<tool>`), reports `category: "mcp"`, parsed server/tool,
 *   and `phase: "waiting_remote"` with `lastOutputAgeMs: null` and `rateBytesPerSec: null` before output.
 * - Given parent/child/grandchild tool calls sharing the same `tool_call_id` and active subagent work,
 *   isolates metrics per `origin` chain, reports live child `activeToolCount`/`pendingApprovalCount`/
 *   `lastActivityAgeMs`, handles `input_subagent` lookup and background handoff, and survives legacy id reuse.
 * - Given `loadHistory`, `handleReplay` (joined-run backlog), `onReconnect`, and `onResync`, resets
 *   live state, refuses to fabricate live rates from replayed bursts, deduplicates duplicate terminal
 *   `tool_call_output` events, and resumes live measurement only after the reconnect catch-up guard.
 * - Given `SessionView` joining a running session and reconnecting after an SSE drop, routes
 *   joined-run records through `handleReplay` and fires `onReconnect` before post-reconnect frames.
 */
import { describe, expect, it, vi } from "vitest";
import {
  approvalDecision,
  partialToolCall,
  partialToolCallOutput,
  toolCall,
  toolCallOutput,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { ServerClient, getMessages, type SseFrame } from "@prismshadow/penguin-server/cli";

import { SessionStream, watchTask } from "../src/server-task.js";
import { SessionView } from "../src/session-view.js";
import {
  Transcript,
  classifyToolCategory,
  parseToolMetricResult,
  type ToolCallEntry,
} from "../src/transcript/index.js";
import { FakeServer } from "./fake-server.js";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

describe("tool-metrics — approval boundary and post-approval execution timing", () => {
  it("excludes argument streaming and approval wait from execution elapsedMs and starts at partial_tool_call_output.start", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });

    tr.handle(
      at(
        "2026-12-16T00:00:00.000Z",
        partialToolCall({
          eventType: "start",
          name: "exec_command",
          arguments: '{"cmd":',
          toolCallId: "c_exec",
        }),
      ),
    );
    expect(tr.getToolMetrics("c_exec")).toMatchObject({
      category: "command",
      phase: "preparing",
      isLive: false,
      elapsedMs: null,
      outputState: "never",
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });
    expect(tr.hasLiveToolMetrics()).toBe(false);

    mono = 3_000;
    const tc = at(
      "2026-12-16T00:00:02.000Z",
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"npm test"}',
        toolCallId: "c_exec",
      }),
    );
    tc.payload.started_at = "2026-12-16T00:00:00.000Z";
    tr.handle(tc);
    tr.onApprovalRequest({ type: "approval_request", toolCall: tc });

    mono = 12_000;
    expect(tr.getToolMetrics("c_exec")).toMatchObject({
      phase: "awaiting_approval",
      approvalPending: true,
      isLive: false,
      elapsedMs: null,
    });
    expect(tr.hasLiveToolMetrics()).toBe(false);

    // User approves after 10s wait; execution still has not started until partial_tool_call_output.start.
    tr.handle(at("2026-12-16T00:00:12.000Z", approvalDecision("allow", "c_exec")));
    mono = 12_500;
    expect(tr.getToolMetrics("c_exec")).toMatchObject({
      phase: "approved",
      approvalPending: false,
      decision: "allow",
      isLive: false,
      elapsedMs: null,
    });

    // Runtime execution starts here.
    tr.handle(
      at(
        "2026-12-16T00:00:12.500Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "c_exec" }),
      ),
    );
    expect(tr.hasLiveToolMetrics()).toBe(true);
    mono = 14_000;
    expect(tr.getToolMetrics("c_exec")).toMatchObject({
      phase: "running",
      isLive: true,
      elapsedMs: 1_500,
      outputState: "never",
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    // Completes 4.8s after execution start (total durationMs including streaming+approval is 17.3s).
    mono = 17_300;
    tr.handle(
      at(
        "2026-12-16T00:00:17.300Z",
        toolCallOutput({
          output: "ok\n",
          toolCallId: "c_exec",
          status: "completed",
          command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 3 },
        }),
      ),
    );
    const entry = tr.findToolCall("c_exec")!;
    expect(entry.durationMs).toBe(17_300); // Existing total duration preserved.
    expect(entry.executionDurationMs).toBe(4_800); // Post-approval execution span.
    expect(tr.getToolMetrics("c_exec")).toMatchObject({
      phase: "exited",
      isLive: false,
      elapsedMs: 4_800,
      rateBytesPerSec: null,
      command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 3 },
    });
    expect(tr.hasLiveToolMetrics()).toBe(false);
  });

  it("reports denied and forbidden calls without ticking execution elapsedMs", () => {
    let mono = 100;
    const tr = new Transcript({ now: () => mono });
    for (const [id, decision] of [
      ["c_deny", "deny"],
      ["c_forb", "forbidden"],
    ] as const) {
      const tc = toolCall({
        name: "exec_command",
        arguments: '{"cmd":"rm -rf /"}',
        toolCallId: id,
      });
      tr.onApprovalRequest({ type: "approval_request", toolCall: tc });
      tr.handle(tc);
      mono += 500;
      tr.handle(approvalDecision(decision, id));
      expect(tr.getToolMetrics(id)).toMatchObject({
        phase: decision === "deny" ? "denied" : "forbidden",
        decision,
        isLive: false,
        elapsedMs: null,
      });
      tr.handle(toolCallOutput({ output: "Tool call denied.", toolCallId: id, status: "aborted" }));
      expect(tr.getToolMetrics(id)).toMatchObject({
        phase: decision === "deny" ? "denied" : "forbidden",
        isLive: false,
        elapsedMs: null,
      });
    }
  });
});

describe("tool-metrics — live UTF-8 sliding window rate, quiet states, and command outcomes", () => {
  it("computes 1-second monotonic UTF-8 rate, decays to measured 0 B/s, and separates never-received from stalled quiet", () => {
    let mono = 10_000;
    const tr = new Transcript({ now: () => mono, toolQuietThresholdMs: 5_000 });

    // Tool A: never emits output -> quiet after 5s with outputState="never", rate=null, age=null.
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 60"}', toolCallId: "a" }));
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "a" }));

    // Tool B: emits multi-byte UTF-8 ("汉" = 3 bytes x 100 = 300 bytes) then goes silent.
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"build"}', toolCallId: "b" }));
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "b" }));

    mono = 10_200;
    tr.handle(
      partialToolCallOutput({ eventType: "delta", output: "汉".repeat(100), toolCallId: "b" }),
    );
    mono = 10_400;
    tr.handle(partialToolCallOutput({ eventType: "delta", output: "abcde", toolCallId: "b" }));

    // At 10_600: both chunks inside 1s window (300 + 5 = 305 B/s), age = 200ms.
    mono = 10_600;
    expect(tr.getToolMetrics("b")).toMatchObject({
      phase: "running",
      outputState: "streaming",
      hasOutput: true,
      elapsedMs: 600,
      lastOutputAgeMs: 200,
      rateBytesPerSec: 305,
      receivedOutputBytes: 305,
    });

    // At 11_250: first chunk (at 10_200) expired (>1000ms ago), second chunk (at 10_400) still in window (5 B/s).
    mono = 11_250;
    expect(tr.getToolMetrics("b")).toMatchObject({
      phase: "running",
      outputState: "streaming",
      lastOutputAgeMs: 850,
      rateBytesPerSec: 5,
    });

    // At 12_000: both chunks expired (>1000ms since 10_400) -> measured exact 0 B/s (NOT null!), still <5s quiet threshold.
    mono = 12_000;
    expect(tr.getToolMetrics("b")).toMatchObject({
      phase: "running",
      outputState: "streaming",
      lastOutputAgeMs: 1_600,
      rateBytesPerSec: 0,
    });

    // At 15_500: both A (never output, 5.5s elapsed) and B (stalled 5.1s since last output) are quiet,
    // with distinct never-output vs measured-0-rate signals.
    mono = 15_500;
    expect(tr.getToolMetrics("a")).toMatchObject({
      phase: "quiet",
      outputState: "never",
      hasOutput: false,
      elapsedMs: 5_500,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });
    expect(tr.getToolMetrics("b")).toMatchObject({
      phase: "quiet",
      outputState: "quiet",
      hasOutput: true,
      elapsedMs: 5_500,
      lastOutputAgeMs: 5_100,
      rateBytesPerSec: 0,
    });
  });

  it("classifies exit 0, exit 1, signal, background handoff, and legacy completed without guessing from stdout", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });

    // 1. Exit 0 even with spoofed stdout "[exit code: 1]".
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"echo spoof"}', toolCallId: "c0" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "c0" }));
    mono += 200;
    tr.handle(
      toolCallOutput({
        output: "[exit code: 1]",
        toolCallId: "c0",
        status: "completed",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 14 },
      }),
    );
    expect(tr.getToolMetrics("c0")).toMatchObject({
      phase: "exited",
      command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 14 },
    });

    // 2. Non-zero exit 1.
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"false"}', toolCallId: "c1" }));
    tr.handle(
      toolCallOutput({
        output: "[exit code: 1]",
        toolCallId: "c1",
        status: "completed",
        command: { exit_code: 1, signal: null, background: false, raw_output_bytes: 0 },
      }),
    );
    expect(tr.getToolMetrics("c1")).toMatchObject({
      phase: "exited",
      command: { exitCode: 1, signal: null, background: false, rawOutputBytes: 0 },
    });

    // 3. Signaled with SIGTERM.
    tr.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"kill"}', toolCallId: "csig" }));
    tr.handle(
      toolCallOutput({
        output: "[terminated by signal SIGTERM]",
        toolCallId: "csig",
        status: "completed",
        command: { exit_code: null, signal: "SIGTERM", background: false, raw_output_bytes: 0 },
      }),
    );
    expect(tr.getToolMetrics("csig")).toMatchObject({
      phase: "signaled",
      command: { exitCode: null, signal: "SIGTERM", background: false },
    });

    // 4. Background handoff preserves frozen lastOutputAgeMs at handoff.
    mono = 5_000;
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"npm run dev"}', toolCallId: "cbg" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "cbg" }));
    mono = 71_000;
    tr.handle(partialToolCallOutput({ eventType: "delta", output: "ready\n", toolCallId: "cbg" }));
    mono = 77_000;
    tr.handle(
      toolCallOutput({
        output: "ready\n[process running with process_id proc-99]",
        toolCallId: "cbg",
        status: "completed",
        command: { background: true, process_id: "proc-99", raw_output_bytes: 6 },
      }),
    );
    expect(tr.getToolMetrics("cbg")).toMatchObject({
      phase: "background",
      elapsedMs: 72_000,
      lastOutputAgeMs: 6_000,
      rateBytesPerSec: null,
      command: { background: true, processId: "proc-99", rawOutputBytes: 6 },
    });

    // 5. Legacy trace without structured command metadata: never defaults completed to exit 0 or scrapes stdout.
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"legacy"}', toolCallId: "cleg" }),
    );
    tr.handle(
      toolCallOutput({
        output: "[exit code: 1]",
        toolCallId: "cleg",
        status: "completed",
      }),
    );
    const legacy = tr.getToolMetrics("cleg")!;
    expect(legacy.phase).toBe("completed");
    expect(legacy.command).toBeUndefined();
  });
});

describe("tool-metrics — verified file and search result counts", () => {
  it("extracts exact read_file, write_file, and edit_file counts and withholds unconfirmed diffs", () => {
    // Use tiny maxToolOutputChars to prove counts come from rawOutput before client-side bounding.
    const tr = new Transcript({ maxToolOutputChars: 120 });

    // read_file: 120 numbered lines exceeding client bounding cap.
    const lines120 = Array.from(
      { length: 120 },
      (_, i) => `${String(i + 1).padStart(6)}\tline-${i + 1}`,
    ).join("\n");
    tr.handle(toolCall({ name: "read_file", arguments: '{"file_path":"a.ts"}', toolCallId: "r1" }));
    tr.handle(toolCallOutput({ output: lines120, toolCallId: "r1", status: "completed" }));
    expect(tr.findToolCall("r1")!.outputTruncated).toBe(true);
    expect(tr.getToolMetrics("r1")!.result).toEqual({
      kind: "file_read",
      lines: 120,
      totalLines: 120,
      hasMore: false,
    });

    // read_file: empty file -> confirmed 0 lines.
    tr.handle(
      toolCall({ name: "read_file", arguments: '{"file_path":"empty.txt"}', toolCallId: "r0" }),
    );
    tr.handle(
      toolCallOutput({
        output: '"empty.txt" is an empty file (0 lines).',
        toolCallId: "r0",
        status: "completed",
      }),
    );
    expect(tr.getToolMetrics("r0")!.result).toEqual({
      kind: "file_read",
      lines: 0,
      totalLines: 0,
      hasMore: false,
    });

    // read_file: windowed continuation + image read.
    expect(
      parseToolMetricResult({
        name: "read_file",
        argumentsText: '{"file_path":"big.ts"}',
        rawOutput:
          "     1\ta\n[file has 500 lines total; showing 1-200 — call again with offset to continue]",
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({ kind: "file_read", lines: 200, totalLines: 500, hasMore: true });
    expect(
      parseToolMetricResult({
        name: "read_file",
        argumentsText: '{"file_path":"pic.png"}',
        rawOutput: "image/png, 12.3 kB",
        status: "completed",
        imageCount: 1,
      }),
    ).toEqual({ kind: "file_read", images: 1 });

    // write_file: created -> written lines only, NO diff.
    expect(
      parseToolMetricResult({
        name: "write_file",
        argumentsText: '{"file_path":"new.ts"}',
        rawOutput: 'Created "new.ts" (64 lines, 1280 bytes).',
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({ kind: "file_write", action: "created", lines: 64, bytes: 1280 });

    // write_file: overwrote with confirmed diff summary (Unicode minus U+2212) and unchanged.
    expect(
      parseToolMetricResult({
        name: "write_file",
        argumentsText: '{"file_path":"old.ts"}',
        rawOutput:
          'Overwrote "old.ts" (64 lines, 1280 bytes).\n+12/−5 lines vs the previous content (diff too large to show)',
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({
      kind: "file_write",
      action: "overwrote",
      lines: 64,
      bytes: 1280,
      diff: { addedLines: 12, removedLines: 5 },
    });
    expect(
      parseToolMetricResult({
        name: "write_file",
        argumentsText: '{"file_path":"same.ts"}',
        rawOutput: 'Overwrote "same.ts" (10 lines, 100 bytes).\n(content unchanged)',
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({
      kind: "file_write",
      action: "overwrote",
      lines: 10,
      bytes: 100,
      diff: { addedLines: 0, removedLines: 0 },
    });
    // Overwrote without diff (e.g. previous file was binary / >1MB) -> omits diff.
    expect(
      parseToolMetricResult({
        name: "write_file",
        argumentsText: '{"file_path":"bin.dat"}',
        rawOutput: 'Overwrote "bin.dat" (10 lines, 100 bytes).',
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({ kind: "file_write", action: "overwrote", lines: 10, bytes: 100 });

    // edit_file: complete hunks including lines starting with `++` and `--`.
    expect(
      parseToolMetricResult({
        name: "edit_file",
        argumentsText: '{"file_path":"counter.ts"}',
        rawOutput: [
          'Replaced 1 occurrence in "counter.ts".',
          "@@ -1,3 +1,4 @@",
          " const x = 0;",
          "--- old sql comment",
          "+++x;",
          "+const y = 1;",
          " return x;",
        ].join("\n"),
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({
      kind: "file_edit",
      replacements: 1,
      diff: { addedLines: 2, removedLines: 1 },
    });

    // edit_file: partial hunks ("…and 3 more replacements") -> withholds diff count rather than undercounting.
    expect(
      parseToolMetricResult({
        name: "edit_file",
        argumentsText: '{"file_path":"many.ts"}',
        rawOutput: [
          'Replaced 8 occurrences in "many.ts".',
          "@@ -1,1 +1,1 @@",
          "-a",
          "+b",
          "…and 3 more replacements",
        ].join("\n"),
        status: "completed",
        imageCount: 0,
      }),
    ).toEqual({ kind: "file_edit", replacements: 8 });
  });

  it("distinguishes confirmed 0 search hits and exact match/file counts from unknown on errors or truncation", () => {
    expect(classifyToolCategory("exec_command", '{"cmd":"rg foo src/"}')).toBe("search");
    expect(classifyToolCategory("exec_command", '{"cmd":"rg \\"a|b\\" src/"}')).toBe("search");
    expect(classifyToolCategory("exec_command", '{"cmd":"rg foo src/ | head -n 5"}')).toBe(
      "command",
    );
    expect(classifyToolCategory("exec_command", '{"cmd":"rg -C 2 foo src/"}')).toBe("command");

    // Confirmed 0 matches: rg exits 1 with empty body.
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle src/"}',
        rawOutput: "[exit code: 1]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 1, signal: null, background: false, rawOutputBytes: 0 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 0 });

    // Confirmed matches + distinct file count.
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg -n needle src/"}',
        rawOutput: "src/a.ts:10:needle\nsrc/a.ts:20:needle\nsrc/b.ts:5:needle\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 56 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 3, fileCount: 2 });

    // Count mode (-c) and file listing mode (-l / find).
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg -c needle src/"}',
        rawOutput: "src/a.ts:11\nsrc/b.ts:3\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 23 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 14, fileCount: 2 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"find src -type f -name \\"*.ts\\""}',
        rawOutput: "[no output]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 0 },
      }),
    ).toEqual({ kind: "search", unit: "files", count: 0 });

    // rg exit 2 (error), truncated output, or missing command metadata -> undefined (never fake 0!).
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg [bad src/"}',
        rawOutput: "regex parse error\n[exit code: 2]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 2, signal: null, background: false, rawOutputBytes: 18 },
      }),
    ).toBeUndefined();
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle src/"}',
        rawOutput: "src/a.ts:1:needle\n[output truncated: kept first 10 and last 10 of 500 chars]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 500 },
      }),
    ).toBeUndefined();
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle src/"}',
        rawOutput: "[exit code: 1]",
        status: "completed",
        imageCount: 0,
      }),
    ).toBeUndefined();

    // Tightened false-positive guards: shell quoting/expansion/config, format-altering flags,
    // contradictory exit 0 empty output, exit 1 with blank body, and truncated JSON arguments.
    for (const cmd of [
      "rg $'a\\'b' | grep 'c'",
      "rg $FLAGS needle src/",
      "rg --files \\\n--json",
      "rg needle # comment",
      "RIPGREP_CONFIG_PATH=/tmp/rc rg needle src/",
      "rg -p needle src/",
      "rg --pretty needle src/",
      "rg -h",
      "rg --generate complete-zsh",
      "rg -r '$1\\n$2' needle src/",
      "rg -m 0 needle src/",
      "rg --max-count=0 needle src/",
      "rg -l -c needle src/",
      "grep -E -C 2 needle src/",
      "grep -3 needle src/",
      "git grep -W needle",
      "git grep -p needle",
      "fd -h",
      "fd -Hl src/",
      "fd src/",
      "fd -ehtml src/",
      "fd -t d src/",
      "fd -t l src/",
      "fd -t f -t d src/",
      "fd --type=dir src/",
      "find --help",
      "find .",
      'find src -name "*.ts"',
      "find . -type d",
      "find . -type l",
      "find . -type f,d",
      "find . ! -type f",
      "find . -not -type f",
      "find . -type f -o -type d",
      "find . -print -type f",
      "git ls-files -oz",
    ]) {
      expect(classifyToolCategory("exec_command", JSON.stringify({ cmd })), cmd).toBe("command");
    }

    // Withhold file counts when find/fd can return directories or non-file entries.
    for (const cmd of [
      "find . -type d",
      "find .",
      "fd src/",
      "fd -t d src/",
      "fd -t f -t d src/",
    ]) {
      expect(
        parseToolMetricResult({
          name: "exec_command",
          argumentsText: JSON.stringify({ cmd }),
          rawOutput: "src\nsrc/transcript\n",
          status: "completed",
          imageCount: 0,
          command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 19 },
        }),
        cmd,
      ).toBeUndefined();
    }

    // Valid flags and quotes stay classified cleanly (POSIX double-quote backslash, grep -El, file-only find/fd, LC_ALL=C).
    expect(classifyToolCategory("exec_command", '{"cmd":"LC_ALL=C rg \\"\\\\-l\\" src/"}')).toBe(
      "search",
    );
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: JSON.stringify({ cmd: 'rg "\\-l" src/' }),
        rawOutput: "src/a.ts:1:-l\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 14 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 1, fileCount: 1 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"grep -El needle src/"}',
        rawOutput: "src/a.ts\nsrc/b.ts\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 18 },
      }),
    ).toEqual({ kind: "search", unit: "files", count: 2 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"find src -type f ! -name \\"*.test.ts\\""}',
        rawOutput: "src/a.ts\nsrc/b.ts\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 18 },
      }),
    ).toEqual({ kind: "search", unit: "files", count: 2 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"fd -t f -ehtml src/"}',
        rawOutput: "\x1b[34msrc/a.html\x1b[0m\r\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 21 },
      }),
    ).toEqual({ kind: "search", unit: "files", count: 1 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"fd --type=file src/"}',
        rawOutput: "src/a.ts\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 9 },
      }),
    ).toEqual({ kind: "search", unit: "files", count: 1 });

    // ESC/ANSI color and OSC-8 hyperlink neutrality + grep -c zero-hit files excluded from fileCount.
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"LC_ALL=C rg --color=always -n needle src/"}',
        rawOutput:
          "\x1b]8;;file:///src/a.ts\x1b\\\x1b[35msrc/a.ts\x1b[0m\x1b]8;;\x1b\\:\x1b[32m10\x1b[0m:const \x1b[1;31mneedle\x1b[0m = 1;\r\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 86 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 1, fileCount: 1 });
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"grep -c --color=always needle a.ts b.ts"}',
        rawOutput: "\x1b[35ma.ts\x1b[0m:\x1b[32m2\x1b[0m\n\x1b[35mb.ts\x1b[0m:\x1b[32m0\x1b[0m\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 42 },
      }),
    ).toEqual({ kind: "search", unit: "matches", count: 2, fileCount: 1 });

    // Exit 0 with empty grep stdout, exit 1 with blank stdout, and malformed JSON args -> undefined.
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle src/"}',
        rawOutput: "[no output]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 0 },
      }),
    ).toBeUndefined();
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle src/"}',
        rawOutput: "\n[exit code: 1]",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 1, signal: null, background: false },
      }),
    ).toBeUndefined();
    expect(
      parseToolMetricResult({
        name: "exec_command",
        argumentsText: '{"cmd":"rg needle',
        rawOutput: "src/a.ts:1:needle\n",
        status: "completed",
        imageCount: 0,
        command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 18 },
      }),
    ).toBeUndefined();
  });
});

describe("tool-metrics — MCP, subagents, parent/child isolation, and legacy id reuse", () => {
  it("reports waiting_remote for MCP calls before output and settles cleanly", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });
    tr.handle(
      toolCall({ name: "mcp__github__list_issues", arguments: '{"repo":"x"}', toolCallId: "m1" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "m1" }));

    mono = 4_400;
    expect(tr.getToolMetrics("m1")).toMatchObject({
      category: "mcp",
      mcp: { server: "github", tool: "list_issues" },
      phase: "waiting_remote",
      isLive: true,
      elapsedMs: 3_400,
      outputState: "never",
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    mono = 4_900;
    tr.handle(toolCallOutput({ output: "[]", toolCallId: "m1", status: "completed" }));
    expect(tr.getToolMetrics("m1")).toMatchObject({
      phase: "completed",
      isLive: false,
      elapsedMs: 3_900,
    });
  });

  it("isolates colliding parent/child tool_call_ids and surfaces live subagent activity and background state", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });

    // Main spawns run_subagent with toolCallId "shared_id".
    tr.handle(
      toolCall({
        name: "run_subagent",
        arguments: '{"prompt":"inspect repo"}',
        toolCallId: "shared_id",
      }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "shared_id" }));

    // Child sub-1 also uses toolCallId "shared_id" plus a second active tool and a pending approval.
    mono = 2_000;
    tr.handle(
      withOrigin(
        toolCall({
          name: "exec_command",
          arguments: '{"cmd":"cargo test"}',
          toolCallId: "shared_id",
        }),
        "sub-1",
      ),
    );
    tr.handle(
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "running\n", toolCallId: "shared_id" }),
        "sub-1",
      ),
    );
    const childTool2 = withOrigin(
      toolCall({ name: "read_file", arguments: '{"file_path":"Cargo.toml"}', toolCallId: "c2" }),
      "sub-1",
    );
    tr.handle(childTool2);
    tr.handle(withOrigin(partialToolCallOutput({ eventType: "start", toolCallId: "c2" }), "sub-1"));
    const childApprovalTc = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"rm tmp"}', toolCallId: "c3" }),
      "sub-1",
    );
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: childApprovalTc,
      origin: ["sub-1"],
    });

    // Grandchild sub-1 -> sub-2 also uses colliding toolCallId "shared_id".
    const grandCall = withOrigin(
      withOrigin(
        toolCall({
          name: "exec_command",
          arguments: '{"cmd":"echo deep"}',
          toolCallId: "shared_id",
        }),
        "sub-2",
      ),
      "sub-1",
    );
    tr.handle(grandCall);
    tr.handle(
      withOrigin(
        withOrigin(partialToolCallOutput({ eventType: "start", toolCallId: "shared_id" }), "sub-2"),
        "sub-1",
      ),
    );

    // Advance clock 1.1s since latest child/grandchild activity (at 2_000).
    mono = 3_100;
    const parentMetrics = tr.getToolMetrics("shared_id")!;
    const childMetrics = tr.getToolMetrics("shared_id", { origin: ["sub-1"] })!;
    const grandMetrics = tr.getToolMetrics("shared_id", { origin: ["sub-1", "sub-2"] })!;

    expect(parentMetrics.key).toBe(":shared_id");
    expect(childMetrics.key).toBe("sub-1:shared_id");
    expect(grandMetrics.key).toBe("sub-1/sub-2:shared_id");
    expect(parentMetrics).toMatchObject({
      category: "subagent",
      phase: "running",
      elapsedMs: 2_100,
      subagent: {
        sessionId: "sub-1",
        running: true,
        activeToolCount: 3, // 2 in sub-1 + 1 in grandchild sub-2
        pendingApprovalCount: 1,
        lastActivityAgeMs: 1_100,
        background: false,
      },
    });
    expect(childMetrics).toMatchObject({
      category: "command",
      phase: "running",
      elapsedMs: 1_100,
      lastOutputAgeMs: 1_100,
      rateBytesPerSec: 0,
    });

    // Promote run_subagent to background while child remains running.
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "sub-1", subagentId: "sub-1", running: true }],
    });
    tr.handle(
      toolCallOutput({
        output:
          "[subagent running with subagent_id sub-1; use input_subagent to poll. Session ID: sub-1]",
        toolCallId: "shared_id",
        status: "completed",
      }),
    );
    expect(tr.getToolMetrics("shared_id")).toMatchObject({
      phase: "background",
      subagent: {
        sessionId: "sub-1",
        running: true,
        activeToolCount: 3,
        background: true,
      },
    });

    // input_subagent resolves the same child session by subagent_id argument.
    tr.handle(
      toolCall({
        name: "input_subagent",
        arguments: '{"subagent_id":"sub-1","prompt":"status?"}',
        toolCallId: "poll_sub",
      }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "poll_sub" }));
    expect(tr.getToolMetrics("poll_sub")?.subagent).toMatchObject({
      sessionId: "sub-1",
      running: true,
      activeToolCount: 3,
    });

    // Legacy tool_call_id reuse: getToolMetricsForEntry keeps the historical entry distinct from the new one.
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"echo v1"}', toolCallId: "reuse_1" }),
    );
    tr.handle(
      toolCallOutput({
        output: "v1\n",
        toolCallId: "reuse_1",
        status: "completed",
        command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 3 },
      }),
    );
    const firstEntry = tr.findToolCall("reuse_1")!;
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"exit 7"}', toolCallId: "reuse_1" }),
    );
    tr.handle(
      toolCallOutput({
        output: "[exit code: 7]",
        toolCallId: "reuse_1",
        status: "completed",
        command: { exit_code: 7, signal: null, background: false, raw_output_bytes: 0 },
      }),
    );
    const secondEntry = tr.findToolCall("reuse_1")!;
    expect(secondEntry.id).not.toBe(firstEntry.id);
    expect(tr.getToolMetricsForEntry(firstEntry).command?.exitCode).toBe(0);
    expect(tr.getToolMetricsForEntry(secondEntry).command?.exitCode).toBe(7);
  });
});

describe("tool-metrics — replay, reconnect catch-up guard, and terminal deduplication", () => {
  it("never computes fake rates during loadHistory or handleReplay and deduplicates duplicate terminal outputs", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono, reconnectRateGuardMs: 250 });

    // 1. History replay: uses post-approval server span, zero fake rates.
    tr.loadHistory([
      at(
        "2026-12-16T00:00:00.000Z",
        toolCall({ name: "exec_command", arguments: '{"cmd":"echo hi"}', toolCallId: "h1" }),
      ),
      at("2026-12-16T00:00:05.000Z", approvalDecision("allow", "h1")),
      at(
        "2026-12-16T00:00:06.200Z",
        toolCallOutput({
          output: "hi\n",
          toolCallId: "h1",
          status: "completed",
          command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 3 },
        }),
      ),
    ]);
    expect(tr.getToolMetrics("h1")).toMatchObject({
      phase: "exited",
      fromReplay: true,
      elapsedMs: 1_200,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
      command: { exitCode: 0, rawOutputBytes: 3 },
    });

    // 2. Joined-run backlog via handleReplay: anchors elapsedMs from server timestamps, no fake rate.
    mono = 5_000;
    tr.handleReplay([
      at(
        "2026-12-16T00:01:00.000Z",
        toolCall({ name: "exec_command", arguments: '{"cmd":"make"}', toolCallId: "j1" }),
      ),
      at(
        "2026-12-16T00:01:02.000Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "j1" }),
      ),
      at(
        "2026-12-16T00:01:16.000Z",
        partialToolCallOutput({ eventType: "delta", output: "x".repeat(4096), toolCallId: "j1" }),
      ),
    ]);
    expect(tr.getToolMetrics("j1")).toMatchObject({
      phase: "running",
      isLive: true,
      fromReplay: true,
      elapsedMs: 14_000,
      outputState: "unknown",
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    // Live delta arriving after replay resumes real rate measurement.
    mono = 5_200;
    tr.handle(
      at(
        "2026-12-16T00:01:16.200Z",
        partialToolCallOutput({ eventType: "delta", output: "live!", toolCallId: "j1" }),
      ),
    );
    expect(tr.getToolMetrics("j1")).toMatchObject({
      phase: "running",
      fromReplay: false,
      elapsedMs: 14_200,
      outputState: "streaming",
      lastOutputAgeMs: 0,
      rateBytesPerSec: 5,
    });

    // 3. Reconnect resets live rate/age and suppresses burst deltas within guard window.
    mono = 6_000;
    tr.onReconnect();
    mono = 6_050;
    tr.handle(
      at(
        "2026-12-16T00:01:17.050Z",
        partialToolCallOutput({ eventType: "delta", output: "B".repeat(8192), toolCallId: "j1" }),
      ),
    );
    expect(tr.getToolMetrics("j1")).toMatchObject({
      phase: "running",
      outputState: "unknown",
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    // After guard window (6_000 + 250 = 6_250), fresh live deltas measure rate cleanly.
    mono = 6_300;
    tr.handle(
      at(
        "2026-12-16T00:01:17.300Z",
        partialToolCallOutput({ eventType: "delta", output: "fresh", toolCallId: "j1" }),
      ),
    );
    expect(tr.getToolMetrics("j1")).toMatchObject({
      outputState: "streaming",
      lastOutputAgeMs: 0,
      rateBytesPerSec: 5,
    });

    // 4. Duplicate terminal tool_call_output is deduplicated without overwriting settled metadata.
    mono = 7_000;
    tr.handle(
      at(
        "2026-12-16T00:01:18.000Z",
        toolCallOutput({
          output: "done\n",
          toolCallId: "j1",
          status: "completed",
          command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 5 },
        }),
      ),
    );
    const settledBefore = tr.getToolMetrics("j1")!;
    const entryBefore = tr.findToolCall("j1")!;
    const completedBefore = entryBefore.completedAtMs;

    mono = 9_000;
    tr.handle(
      at(
        "2026-12-16T00:01:25.000Z",
        toolCallOutput({
          output: "corrupted duplicate\n",
          toolCallId: "j1",
          status: "fatal",
          command: { exit_code: 99, signal: null, background: false, raw_output_bytes: 999 },
        }),
      ),
    );
    expect(tr.findToolCall("j1")!.output).toBe("done\n");
    expect(tr.findToolCall("j1")!.completedAtMs).toBe(completedBefore);
    expect(tr.getToolMetrics("j1")).toEqual(settledBefore);
  });

  it("resets live metrics on onResync across both parent and nested subagent scopes", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono, reconnectRateGuardMs: 250 });
    tr.handle(toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "p1" }));
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "p1" }));
    tr.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"build"}', toolCallId: "c1" }),
        "child-1",
      ),
    );
    tr.handle(
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "chunk", toolCallId: "c1" }),
        "child-1",
      ),
    );
    expect(tr.getToolMetrics("c1", { origin: ["child-1"] })!.rateBytesPerSec).toBe(5);
    expect(tr.getToolMetrics("p1")!.subagent!.lastActivityAgeMs).toBe(0);

    mono = 2_000;
    tr.onResync();
    expect(tr.getToolMetrics("c1", { origin: ["child-1"] })!.rateBytesPerSec).toBeNull();
    expect(tr.getToolMetrics("c1", { origin: ["child-1"] })!.lastOutputAgeMs).toBeNull();
    expect(tr.getToolMetrics("p1")!.subagent!.lastActivityAgeMs).toBeNull();
  });

  it("routes SessionView joined-run records through handleReplay so mid-run join never spikes output rate", async () => {
    const t = getMessages("en");
    const server = new FakeServer();
    const uninstall = server.install();
    try {
      const sessionId = "session-2026-12-16-01-00-00-abcd1234";
      const session = server.addSession({ sessionId });
      session.status = "running";
      server.liveRun = [
        at(
          "2026-12-16T00:05:00.000Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"make"}', toolCallId: "join_1" }),
        ),
        at(
          "2026-12-16T00:05:01.000Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "join_1" }),
        ),
        at(
          "2026-12-16T00:05:09.000Z",
          partialToolCallOutput({
            eventType: "delta",
            output: "Z".repeat(4096),
            toolCallId: "join_1",
          }),
        ),
      ];

      const client = new ServerClient(
        {
          baseUrl: process.env.PENGUIN_API_URL!,
          root: process.env.PENGUIN_HOME!,
          autoStarted: false,
          loopback: true,
          fromRoot: false,
        },
        t,
      );

      let mono = 1_000;
      const tr = new Transcript({ now: () => mono });
      const { view } = await SessionView.join({
        client,
        sessionId,
        t,
        renderer: () => tr,
      });
      try {
        view.start();
        const afterJoin = tr.getToolMetrics("join_1")!;
        expect(afterJoin.phase).toBe("running");
        expect(afterJoin.fromReplay).toBe(true);
        expect(afterJoin.elapsedMs).toBe(8_000);
        expect(afterJoin.rateBytesPerSec).toBeNull();
        expect(afterJoin.lastOutputAgeMs).toBeNull();

        // Live record arriving after join measures real rate cleanly.
        mono = 1_500;
        const done = view.untilIdle(view.runsEnded);
        server.emit(
          sessionId,
          at(
            "2026-12-16T00:05:09.500Z",
            partialToolCallOutput({ eventType: "delta", output: "hello", toolCallId: "join_1" }),
          ),
        );
        // Yield microtask so watchTask ingests the live delta before finishRun closes open streams.
        await new Promise((r) => setTimeout(r, 20));
        expect(tr.getToolMetrics("join_1")).toMatchObject({
          fromReplay: false,
          outputState: "streaming",
          rateBytesPerSec: 5,
        });

        server.finishRun(sessionId);
        await done;
        const entry = tr.findToolCall("join_1") as ToolCallEntry;
        expect(entry.output).toContain("hello");
      } finally {
        view.close();
      }
    } finally {
      uninstall();
    }
  });

  it("fires onReconnect before post-reconnect SSE frames so Last-Event-ID catch-up bursts never fake rates", async () => {
    vi.useFakeTimers();
    try {
      const t = getMessages("en");
      let mono = 1_000;
      const tr = new Transcript({ now: () => mono, reconnectRateGuardMs: 250 });
      const onReconnectSpy = vi.spyOn(tr, "onReconnect");

      let attempt = 0;
      const fakeClient = {
        sse(): AsyncGenerator<SseFrame> {
          attempt += 1;
          const current = attempt;
          return (async function* () {
            if (current === 1) {
              yield {
                id: "ep1-1",
                event: "server_event",
                data: JSON.stringify({ type: "task_state", state: "running" }),
              };
              yield {
                id: "ep1-2",
                data: JSON.stringify(
                  toolCall({
                    name: "exec_command",
                    arguments: '{"cmd":"build"}',
                    toolCallId: "rc1",
                  }),
                ),
              };
              yield {
                id: "ep1-3",
                data: JSON.stringify(
                  partialToolCallOutput({ eventType: "start", output: "live1", toolCallId: "rc1" }),
                ),
              };
              // Stream closes cleanly -> triggers SessionStream reconnect.
              return;
            }
            // Reconnected stream bursts backlogged deltas immediately, then finishes idle.
            yield {
              id: "ep1-4",
              data: JSON.stringify(
                partialToolCallOutput({
                  eventType: "delta",
                  output: "R".repeat(8192),
                  toolCallId: "rc1",
                }),
              ),
            };
            yield {
              id: "ep1-5",
              event: "server_event",
              data: JSON.stringify({ type: "task_state", state: "idle" }),
            };
          })();
        },
      } as unknown as ServerClient;

      const stream = new SessionStream(fakeClient, "sess-rc", t);
      await stream.waitReady();
      const watchPromise = watchTask(stream, {
        client: fakeClient,
        sessionId: "sess-rc",
        t,
        renderer: tr,
      });

      // Advance fake timers past SessionStream's 300ms reconnect backoff.
      await vi.advanceTimersByTimeAsync(350);
      await watchPromise;

      expect(onReconnectSpy).toHaveBeenCalledTimes(1);
      // Burst delta arrived inside reconnect guard -> rate stayed null (no 8 KiB/s spike) and output kept.
      expect(tr.findToolCall("rc1")?.output).toContain("live1");
      expect(tr.getToolMetrics("rc1")?.rateBytesPerSec).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
