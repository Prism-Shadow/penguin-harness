/**
 * Compaction replay spans belong to their originating Session. Only the generated
 * opening of a rotated context disappears. User-quoted markers remain visible in
 * history and on another surface's live stream.
 *
 * A user image its text names by an `[attached image: …]` line is shown by that line alone,
 * in history and on the live echo; an image no line names (an older Trace's) prints `[image]`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Writable } from "node:stream";
import type { MessageOrigin } from "@prismshadow/penguin-core";
import {
  approvalDecision,
  abortEvent,
  assistantText,
  buildModelSwitchMessage,
  compactionBegin,
  compactionEnd,
  requestBegin,
  requestEnd,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  tokenUsage,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  userText,
  imageUrlMessage,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  withOrigin,
} from "@prismshadow/penguin-core";

import { StreamRenderer, formatAbort, renderHistory, supportsColor } from "../src/render.js";
import { humanizeTokens, getMessages } from "@prismshadow/penguin-server/cli";

const t = getMessages("en");

// Several tests stub FORCE_COLOR/NO_COLOR to pin the palette decision (the collector streams
// below are not TTYs); make sure no stub leaks into the next test.
afterEach(() => {
  vi.unstubAllEnvs();
});

function collector(): { stream: Writable; text: () => string } {
  let buf = "";
  const stream = new Writable({
    write(chunk, _enc, cb) {
      buf += chunk.toString();
      cb();
    },
  });
  return { stream, text: () => buf };
}

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

/** Overrides a message's timestamp (the constructor defaults to the current time). */
function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

/** token_usage shorthand: request.total = req, session.total = sess (all buckets zero, sufficient for this test group). */
function usage(req: number, sess: number) {
  return tokenUsage(
    { cache_read: 0, cache_write: 0, output: 0, total: sess },
    { cache_read: 0, cache_write: 0, output: 0, total: req },
  );
}

describe("humanizeTokens", () => {
  it("abbreviates with k / M / B and trims .0", () => {
    expect(humanizeTokens(0)).toBe("0");
    expect(humanizeTokens(999)).toBe("999");
    expect(humanizeTokens(1000)).toBe("1k");
    expect(humanizeTokens(1234)).toBe("1.2k");
    expect(humanizeTokens(32000)).toBe("32k");
    expect(humanizeTokens(1_500_000)).toBe("1.5M");
    // A lifetime total reaches this tier; the web formatter it is meant to match already had it.
    expect(humanizeTokens(2_000_000_000)).toBe("2B");
    expect(humanizeTokens(2_500_000_000)).toBe("2.5B");
  });

  it("a value that rounds up to 1000 carries into the next unit", () => {
    // Picking the unit from the raw value would print 1000k / 1000M.
    expect(humanizeTokens(999_950)).toBe("1M");
    expect(humanizeTokens(999_999_999)).toBe("1B");
    // Just below the carry the unit is unchanged.
    expect(humanizeTokens(999_949)).toBe("999.9k");
  });
});

describe("pure formatters", () => {
  it("formatAbort includes the reason", () => {
    expect(stripAnsi(formatAbort({ type: "abort", reason: "ctrl-c" }, t))).toContain("ctrl-c");
  });

  it("renderHistory includes abort events from resumed sessions", () => {
    const { stream, text } = collector();
    renderHistory([assistantText("partial"), abortEvent()], stream, t);
    expect(stripAnsi(text())).toBe("partial\n[abort]: aborted by user\n");
  });

  it("renderHistory names a server shutdown's abort, and never an unknown cause's code", () => {
    const { stream, text } = collector();
    const unknown = abortEvent();
    (unknown.payload as { error_code?: string }).error_code = "a_cause_from_a_newer_server";
    const detailed = abortEvent(undefined, "the plan ran out of credit");
    (detailed.payload as { error_code?: string }).error_code = "a_cause_from_a_newer_server";
    renderHistory([abortEvent("server_shutdown"), unknown, detailed], stream, t);
    expect(stripAnsi(text())).toBe(
      "[abort]: server restarted\n[abort]\n[abort]: the plan ran out of credit\n",
    );
  });

  it("renderHistory marks a tool result that is not completed, and names the turn cap", () => {
    const { stream, text } = collector();
    renderHistory(
      [
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "call_7" }),
        toolCallOutput({
          output: "Tool call denied by user.",
          toolCallId: "call_7",
          status: "aborted",
        }),
        abortEvent("max_turns", "reached max turns (3)"),
      ],
      stream,
      t,
    );
    const s = stripAnsi(text());
    expect(s).toContain("[tool-l_7] exec_command [aborted]");
    expect(s).toContain("[stopped]: reached the maximum turns per task");
  });

  it("a legacy abort without an error_code renders its reason prose verbatim", () => {
    const { stream, text } = collector();
    const legacy = abortEvent();
    delete (legacy.payload as { error_code?: string }).error_code;
    (legacy.payload as { reason?: string }).reason =
      "llm request error: 401 Missing Authentication header";
    renderHistory([legacy], stream, t);
    expect(stripAnsi(text())).toBe(
      "[abort]: llm request error: 401 Missing Authentication header\n",
    );
  });
});

describe("StreamRenderer", () => {
  it("streams partial_text deltas and does NOT re-render the complete text", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialText("start", "Hel"));
    r.handle(partialText("delta", "lo "));
    r.handle(partialText("delta", "world"));
    r.handle(partialText("stop", ""));
    r.handle(assistantText("Hello world")); // complete message: must not be re-rendered
    expect(stripAnsi(text())).toBe("Hello world\n");
  });

  it("streams partial_thinking (dim) and skips the complete thinking", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialThinking("start", "think"));
    r.handle(partialThinking("delta", "ing"));
    r.handle(partialThinking("stop"));
    r.handle(thinkingMessage("thinking")); // must not be re-rendered
    expect(stripAnsi(text())).toBe("thinking\n");
  });

  it("prints nothing for a Task's task_begin / task_end, live or from history", () => {
    const live = collector();
    const r = new StreamRenderer(live.stream, t);
    r.handle(taskBegin());
    r.handle(partialText("start", "Hi"));
    r.handle(partialText("stop", ""));
    r.handle(assistantText("Hi"));
    r.handle(taskEnd());
    expect(stripAnsi(live.text())).toBe("Hi\n");
    const history = collector();
    renderHistory([taskBegin(), assistantText("Hi"), taskEnd()], history.stream, t);
    expect(stripAnsi(history.text())).toBe("Hi\n");
  });

  it("does not render a complete tool_call without partials", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c2" }));
    expect(text()).toBe("");
  });

  it("streams partial_tool_call with a pairing tag and skips the complete tool_call", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c4" }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"l', toolCallId: "c4" }),
    );
    r.handle(partialToolCall({ eventType: "delta", name: "", arguments: 's"}', toolCallId: "c4" }));
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c4" }));
    r.handle(toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c4" }));
    // The call line carries a [tool-<last-3-chars-of-id>] pairing tag matching the output line.
    expect(stripAnsi(text())).toBe("[tool-c4] exec_command <- $ ls\n");
  });

  it("renders one call line when the description arrives after the command", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // The assembled schema carries the description argument, so the preview waits for it:
    // with payload-first emission (models don't always honour schema order) the plain form
    // must never reach the screen, or it would be stranded above the described one.
    r.useToolSchemas([
      {
        name: "exec_command",
        description: "run a command",
        parameters: { type: "object", properties: { description: {}, cmd: {} } },
      },
    ]);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c9" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"ls -la",',
        toolCallId: "c9",
      }),
    );
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '"description":"List files in the current directory"}',
        toolCallId: "c9",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c9" }));
    expect(stripAnsi(text())).toBe(
      "[tool-c9] exec_command <- List files in the current directory ($ ls -la)\n",
    );
  });

  it("streams the command live when the schema has no description argument", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // call_description switched off for this tool: nothing can supersede the plain form, so
    // it streams as the arguments arrive rather than waiting for them to settle.
    r.useToolSchemas([
      {
        name: "exec_command",
        description: "run a command",
        parameters: { type: "object", properties: { cmd: {} } },
      },
    ]);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c7" }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"ls', toolCallId: "c7" }),
    );
    expect(stripAnsi(text())).toBe("[tool-c7] exec_command <- $ ls");
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: ' -la"}', toolCallId: "c7" }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c7" }));
    expect(stripAnsi(text())).toBe("[tool-c7] exec_command <- $ ls -la\n");
  });

  it("still renders a call line whose arguments never settled", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // Interrupted mid-arguments while awaiting a description: the call must not vanish.
    r.useToolSchemas([
      {
        name: "exec_command",
        description: "run a command",
        parameters: { type: "object", properties: { description: {}, cmd: {} } },
      },
    ]);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c8" }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"sle', toolCallId: "c8" }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c8" }));
    expect(stripAnsi(text())).toBe("[tool-c8] exec_command <- $ sle\n");
  });

  it("prefixes streamed tool output with the tool name and skips the complete tool_call_output", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // The call precedes its output and supplies the gutter's tool name.
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c3" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"ls"}',
        toolCallId: "c3",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "line1\n", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "line2", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "c3" }));
    r.handle(toolCallOutput({ output: "line1\nline2", toolCallId: "c3", status: "completed" })); // must not be re-rendered
    // Call line first, then each output line repeats the `[tool-xxx] <toolName>` prefix.
    expect(stripAnsi(text())).toBe(
      "[tool-c3] exec_command <- $ ls\n[tool-c3] exec_command -> line1\n[tool-c3] exec_command -> line2\n",
    );
  });

  it("colors edit_file diff output lines green/red and dims hunk headers", () => {
    // The collector stream is not a TTY, so color must be forced on for this test (and the
    // renderer captures the decision at construction, so the stub must precede it).
    vi.stubEnv("FORCE_COLOR", "1");
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "edit_file", toolCallId: "d1" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"file_path":"x.ts","old_string":"old","new_string":"new"}',
        toolCallId: "d1",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "d1" }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "d1" }));
    r.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: 'Replaced 1 occurrence in "x.ts".\n@@ -1,1 +1,1 @@\n-old\n+new\n',
        toolCallId: "d1",
      }),
    );
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "d1" }));
    const raw = text();
    // Diff lines are wrapped in green/red; the hunk header is dimmed; the summary line stays plain.
    expect(raw).toContain("\x1b[32m+new\x1b[0m");
    expect(raw).toContain("\x1b[31m-old\x1b[0m");
    expect(raw).toContain("\x1b[2m@@ -1,1 +1,1 @@\x1b[0m");
    // The stripped view still reads as labeled gutter lines.
    const plain = stripAnsi(raw);
    expect(plain).toContain("[tool-d1] edit_file -> -old");
    expect(plain).toContain("[tool-d1] edit_file -> +new");
  });

  it("does not diff-color non-file-tool output", () => {
    // Forced color, as above: with a colorless palette this assertion would pass vacuously.
    vi.stubEnv("FORCE_COLOR", "1");
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "d2" }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"x"}', toolCallId: "d2" }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "d2" }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "d2" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "+plus\n", toolCallId: "d2" }));
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "d2" }));
    expect(text()).not.toContain("\x1b[32m");
  });

  it("falls back to the pairing tag on output whose call was never seen", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "line1", toolCallId: "c3" }));
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "c3" }));
    expect(stripAnsi(text())).toBe("[tool-c3] -> line1\n");
  });

  it("prints the retry line, with the stamped attempt, only when the retry request actually begins", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(requestBegin());
    r.handle(requestEnd("retryable", { attempt: 1, retryInMs: 2000 }));
    expect(stripAnsi(text())).toBe(""); // the failure itself prints nothing; only the retry's start does
    r.handle(requestBegin()); // retry #1 begins
    expect(stripAnsi(text())).toContain("retry #1");
    r.handle(requestEnd("retryable", { attempt: 2, retryInMs: 4000 }));
    r.handle(requestBegin()); // retry #2 begins
    expect(stripAnsi(text())).toContain("retry #2");
    // Retry #2 fails again and retries are exhausted: the terminal request_end (no
    // retry planned) prints the give-up line itself — no abort event follows.
    r.handle(requestEnd("retryable", { attempt: 3, errorMessage: "socket hang up" }));
    expect(stripAnsi(text())).toContain("giving up after attempt 3: socket hang up");
    expect(stripAnsi(text())).not.toContain("retry #3");
    // The first request of the next run is not a retry, so it prints nothing; the next run's
    // failures are stamped from 1 again.
    r.handle(requestBegin());
    r.handle(requestEnd("retryable", { attempt: 1, retryInMs: 2000 }));
    r.handle(requestBegin());
    const lines = stripAnsi(text());
    expect(lines.match(/retry #1/g)).toHaveLength(2);
    expect(lines).not.toContain("retry #3");
  });

  it("a fatal request_end prints the error line; an interim-build abort duplicate is dropped", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(requestBegin());
    r.handle(requestEnd("fatal", { errorCode: "auth", errorMessage: "401 invalid x-api-key" }));
    expect(stripAnsi(text())).toBe("[error] llm request error: 401 invalid x-api-key\n");
    // A user abort afterwards still prints.
    r.handle(abortEvent());
    expect(stripAnsi(text())).toContain("[abort]: aborted by user");
  });

  it("an image rejection's retry names its cause", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(requestBegin());
    // The engine retries an image rejection at once with the images replaced (retry_in_ms 0).
    r.handle(
      requestEnd("retryable", {
        errorCode: "image_rejected",
        errorMessage: "400 Could not process image",
        attempt: 1,
        retryInMs: 0,
      }),
    );
    r.handle(requestBegin());
    expect(stripAnsi(text())).toBe(
      "[retry] the model provider rejected an image in this turn's input (replaced with a note); sending retry #1…\n",
    );
  });

  it("prints the retry line for legacy-trace spellings too, straight from the stamped ordinal", () => {
    // Traces written before the stop-reason convergence spell retryable ends as
    // failed/timeout/malformed; the CLI keeps printing their retries. The number is the
    // event's own attempt, so a mixed run keeps counting without any client-side state.
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(requestBegin());
    const legacyEnd = (status: string, retry?: { attempt?: number; errorMessage?: string }) =>
      requestEnd(status as Parameters<typeof requestEnd>[0], retry);
    r.handle(legacyEnd("failed", { errorMessage: "Upstream HTTP/2 stream failed", attempt: 1 }));
    r.handle(requestBegin()); // retry #1 begins
    let lines = stripAnsi(text());
    expect(lines).toContain("the model provider returned an error");
    expect(lines).toContain("retry #1");
    r.handle(legacyEnd("timeout", { attempt: 2 }));
    r.handle(requestBegin()); // retry #2 begins — the count does not restart
    lines = stripAnsi(text());
    expect(lines).toContain("connection timed out");
    expect(lines).toContain("retry #2");
    // `fatal` is terminal: the engine never retries it, so the next request_begin (a new
    // run) must not be announced as a retry.
    r.handle(requestEnd("fatal", { errorMessage: "401 invalid x-api-key", attempt: 3 }));
    r.handle(requestBegin());
    expect(stripAnsi(text())).not.toContain("retry #3");
  });

  it("locks the screen to one streaming tool output; other messages queue until its stop", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "tA" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "a1\n", toolCallId: "tA" }));
    // The screen is locked by tA: other streaming messages queue up.
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "hello"));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "a2\n", toolCallId: "tA" }));
    // No call preceded tA in this stream: the gutter falls back to the pairing tag.
    expect(stripAnsi(text())).toBe("[tool-tA] -> a1\n[tool-tA] -> a2\n"); // hello is still queued
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "tA" }));
    r.handle(partialText("stop", ""));
    expect(stripAnsi(text())).toBe("[tool-tA] -> a1\n[tool-tA] -> a2\nhello\n");
  });

  it("queues everything while a user prompt is active and flushes after it ends", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.beginUserPrompt();
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "after prompt"));
    r.handle(partialText("stop", ""));
    expect(text()).toBe(""); // the screen is locked while waiting for user input
    r.endUserPrompt();
    expect(stripAnsi(text())).toBe("after prompt\n");
  });

  it("prints nothing for the session_meta and task_begin a Session's first message streams", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(
      sessionMeta({
        session_id: "s",
        provider: "custom",
        model_id: "m",
        model_context_window: 1,
        system_prompt: "sp",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
    );
    r.handle(taskBegin());
    expect(stripAnsi(text())).toBe("");
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "hello"));
    r.handle(partialText("stop", ""));
    expect(stripAnsi(text())).toBe("hello\n");
  });

  it("prints nothing for a switch's session_update, and the next Task's clock starts at that Task, not at the switch", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // A switch made elsewhere (another client watching the Session), an hour before the next Task.
    r.handle(
      at("2026-11-19T08:00:00.000Z", sessionUpdate({ provider: "openai", model_id: "b-2" })),
    );
    expect(stripAnsi(text())).toBe("");
    r.handle(at("2026-11-19T09:00:00.000Z", taskBegin()));
    r.handle(at("2026-11-19T09:00:01.000Z", requestBegin()));
    r.handle(at("2026-11-19T09:00:02.000Z", usage(4000, 4000)));
    r.handle(at("2026-11-19T09:00:03.000Z", requestEnd("completed")));
    r.endTask(999);
    expect(stripAnsi(text())).toBe("[stats] context 4k (+4k) · tokens 4k (+4k) · 3s (+3s)\n");
  });

  it.each(["en", "zh"] as const)(
    "uses the current parent window and the complete context for %s",
    (lang) => {
      const { stream, text } = collector();
      const renderer = new StreamRenderer(stream, getMessages(lang));
      const head = (window: number | string) =>
        sessionMeta({
          session_id: "parent",
          provider: "custom",
          model_id: "selected-model",
          model_context_window: window,
          system_prompt: "",
          agent_state: "/agent",
          workspace: "/work",
          source: "user",
        });
      renderer.handle(head(64000));
      renderer.handle(usage(8500, 8500));
      renderer.endTask(1300);
      renderer.handle(usage(0, 8500));
      renderer.endTask(1000);
      renderer.handle(head(32000));
      renderer.handle(usage(8000, 16500));
      renderer.endTask(1000);
      renderer.handle(head("unknown"));
      renderer.handle(usage(7000, 23500));
      renderer.endTask(1000);
      const stats = stripAnsi(text()).trimEnd().split("\n");
      expect(stats[0]).toContain("8.5k (+8.5k, 13%)");
      expect(stats[1]).toContain("0 (-8.5k, 0%)");
      expect(stats[2]).toContain("8k (+8k, 25%)");
      expect(stats[3]).toContain("7k (-1k)");
    },
  );

  it("does not print token_usage per turn; endTask prints [stats] line with per-task deltas", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(
      sessionMeta({
        session_id: "s",
        provider: "custom",
        model_id: "m",
        model_context_window: 32000,
        system_prompt: "sp",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
    );
    // Two turns: request total 1500, 4000. Per-task token delta = 5500; session cumulative = 12000;
    // context = the latest request's input+output (= total) = 4000.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 8000 },
        { cache_read: 0, cache_write: 0, output: 200, total: 1500 },
      ),
    );
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 12000 },
        { cache_read: 0, cache_write: 0, output: 300, total: 4000 },
      ),
    );
    expect(stripAnsi(text())).toBe(""); // no stats line is printed mid-turn
    r.endTask(2345);
    // Exact full-line assertion: context 4k (the latest request's total) and its delta, cumulative tokens 12k,
    // per-task delta 5.5k (1500 + 4000), elapsed 2.3s (first task: session equals the delta);
    // this also implies session_meta is not rendered (no /w or similar field appears in the output).
    expect(stripAnsi(text())).toBe(
      "[stats] context 4k (+4k, 13%) · tokens 12k (+5.5k) · 2.3s (+2.3s)\n",
    );
  });

  it("accumulates session elapsed across tasks; context delta is vs previous task", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // task 1: context 4000, elapsed 2000ms.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 4000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 4000 },
      ),
    );
    r.endTask(2000);
    // task 2: context 7000 (+3000 vs. the previous task), session elapsed cumulative 5000ms (this task +3000ms).
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 11000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 7000 },
      ),
    );
    r.endTask(3000);
    const lines = stripAnsi(text()).trim().split("\n");
    const last = lines[lines.length - 1]!;
    // Exact full-line assertion: context 7k (delta = 7000 - 4000), cumulative session tokens 11k,
    // per-task token delta 7k, total session elapsed 5s (this task +3s).
    expect(last).toBe("[stats] context 7k (+3k) · tokens 11k (+7k) · 5s (+3s)");
  });

  it("an elapsed remainder that rounds to 60s carries into the minute", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 4000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 4000 },
      ),
    );
    // 119.7s: rounding the remainder against floored minutes would read 1m60s.
    r.endTask(119_700);
    const lines = stripAnsi(text()).trim().split("\n");
    expect(lines[lines.length - 1]).toBe(
      "[stats] context 4k (+4k) · tokens 4k (+4k) · 2m0s (+2m0s)",
    );
  });

  it("context delta goes negative after compaction shrinks the context (no clamping)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // task 1: context 7000.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 7000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 7000 },
      ),
    );
    r.endTask(1000);
    // task 2: context drops to 2000 after compaction -> delta is negative (2000 - 7000 = -5k), not clamped to non-negative.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 9000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 2000 },
      ),
    );
    r.endTask(1000);
    const lines = stripAnsi(text()).trim().split("\n");
    expect(lines[lines.length - 1]).toBe("[stats] context 2k (-5k) · tokens 9k (+2k) · 2s (+1s)");
  });

  it("renders mode-specific compaction messages (summarize vs discard)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }));
    r.handle(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    r.handle(compactionBegin({ reason: "manual", mode: "discard", context: 10, turns: 1 }));
    r.handle(compactionEnd({ reason: "manual", mode: "discard", status: "completed" }));
    r.handle(compactionEnd({ reason: "context", mode: "summarize", status: "retryable" }));
    expect(stripAnsi(text())).toBe(
      [
        "[compaction] summarizing context (context)…",
        "[compaction] done; continuing with the summarized context",
        "[compaction] discarding context (manual)…",
        "[compaction] done; old context discarded",
        "[compaction] failed; keeping the current context; retries at the next trigger",
        "",
      ].join("\n"),
    );
  });

  it("a completion without a full summary says so on its completion line, and what to correct when the provider refused it; nothing from inside the span prints", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // An empty reply with no round left to ask again in: no full summary, for a reason of its own.
    r.handle(compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }));
    r.handle(requestBegin());
    r.handle(requestEnd("completed"));
    r.handle(
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        attempt: 1,
        errorCode: "malformed",
        errorMessage: "the response contained no usable summary",
      }),
    );
    // Refused outright after a short draft: too little room was left under the model's window.
    r.handle(compactionBegin({ reason: "manual", mode: "summarize", context: 150, turns: 3 }));
    r.handle(requestBegin());
    r.handle(assistantText("[summary]\n## Request\nFix the li"));
    r.handle(requestEnd("retryable", { errorCode: "network", attempt: 1, retryInMs: 2000 }));
    r.handle(requestBegin());
    r.handle(requestEnd("fatal", { errorCode: "rejected", errorMessage: "400 Bad Request" }));
    r.handle(
      compactionEnd({
        reason: "manual",
        mode: "summarize",
        status: "completed",
        attempt: 2,
        errorCode: "rejected",
        errorMessage: "400 Bad Request",
      }),
    );
    expect(stripAnsi(text())).toBe(
      [
        "[compaction] summarizing context (context)…",
        "[compaction] done; continuing with the summarized context (no full summary: a Trace hand-off note — the response contained no usable summary)",
        "[compaction] summarizing context (manual)…",
        "[compaction] done; continuing with the summarized context (no full summary: a Trace hand-off note — 400 Bad Request; too little room was left for compaction: correct the model's context_window or lower compaction.max_context_length)",
        "",
      ].join("\n"),
    );
  });

  /** An ordinary request the provider refuses as sent, answered by a hand-off: no compaction request is made. */
  const refusedHandOff = (status: "completed" | "fatal") => [
    requestBegin(),
    requestEnd("retryable", {
      errorCode: "rejected",
      errorMessage: "400 prompt is too long",
      attempt: 1,
      retryInMs: 0,
    }),
    compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }),
    compactionEnd({
      reason: "context",
      mode: "summarize",
      status,
      ...(status === "completed"
        ? { errorCode: "rejected" as const, errorMessage: "400 prompt is too long" }
        : { errorMessage: "no model client could be built" }),
    }),
  ];

  it("a request the provider refused hands the context off: no error line, the completion line says what to correct, and the resend's retry line prints as it goes out", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    for (const msg of refusedHandOff("completed")) r.handle(msg);
    r.handle(requestBegin());
    r.handle(partialText("start"));
    r.handle(partialText("delta", "back to the task"));
    r.handle(partialText("stop"));
    r.handle(requestEnd("completed"));
    const out = stripAnsi(text());
    expect(out).not.toContain("[error]");
    expect(out.split("\n").slice(0, 3)).toEqual([
      "[compaction] summarizing context (context)…",
      "[compaction] done; continuing with the summarized context (no full summary: a Trace hand-off note — 400 prompt is too long; too little room was left for compaction: correct the model's context_window or lower compaction.max_context_length)",
      "[retry] the model provider rejected the request; sending retry #1…",
    ]);
    expect(out).toContain("back to the task");
  });

  it("a refusal whose hand-off could not open the next context announces no resend on the next run", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    for (const msg of refusedHandOff("fatal")) r.handle(msg);
    r.handle(requestBegin());
    expect(stripAnsi(text())).toBe(
      [
        "[compaction] summarizing context (context)…",
        "[compaction] failed (no model client could be built); the next context could not be opened; keeping the current context",
        "",
      ].join("\n"),
    );
  });

  it("the thinking and summary streamed inside a compaction span stay off the terminal (issue #290)", () => {
    // Between the paired events the stream carries the compaction request's thinking and the
    // summary being written as ordinary partial_thinking / partial_text; the CLI keeps its
    // one-line progress and prints none of either, while thinking and text after the span
    // render as usual.
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }));
    r.handle(partialThinking("start"));
    r.handle(partialThinking("delta", "weighing the transcript"));
    r.handle(partialThinking("stop"));
    r.handle(partialText("start"));
    r.handle(partialText("delta", "[summary]the plan"));
    r.handle(partialText("delta", "[/summary]"));
    r.handle(partialText("stop"));
    r.handle(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    r.handle(partialThinking("start"));
    r.handle(partialThinking("delta", "thinking again"));
    r.handle(partialThinking("stop"));
    r.handle(partialText("start"));
    r.handle(partialText("delta", "back to the task"));
    r.handle(partialText("stop"));
    const out = stripAnsi(text());
    expect(out).not.toContain("weighing the transcript");
    expect(out).not.toContain("the plan");
    expect(out).toContain("thinking again");
    expect(out).toContain("back to the task");
  });

  it("a compaction's tool round and its requests stay off the terminal too: no call, output, decision or retry line", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(compactionBegin({ reason: "manual", mode: "summarize", context: 150, turns: 3 }));
    r.handle(requestBegin());
    r.handle(partialToolCall({ eventType: "start", name: "write_file", toolCallId: "toolu_h1" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"file_path":"/s/handoff/plan.md","content":"the plan"}',
        toolCallId: "toolu_h1",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "toolu_h1" }));
    r.handle(
      toolCall({
        name: "write_file",
        arguments: '{"file_path":"/s/handoff/plan.md","content":"the plan"}',
        toolCallId: "toolu_h1",
      }),
    );
    r.handle(requestEnd("retryable", { retryInMs: 2000 }));
    r.handle(requestBegin());
    r.handle(requestEnd("completed"));
    r.handle(approvalDecision("allow", "toolu_h1"));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "toolu_h1" }));
    r.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "Wrote plan.md",
        toolCallId: "toolu_h1",
      }),
    );
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "toolu_h1" }));
    r.handle(compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    expect(stripAnsi(text())).toBe(
      [
        "[compaction] summarizing context (manual)…",
        "[compaction] done; continuing with the summarized context",
        "",
      ].join("\n"),
    );
  });

  it("compaction after the turn ends: the completion line shows its own cost, excluded from the turn stats delta; context not updated", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // Ordinary request: context 5000.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 8000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 5000 },
      ),
    );
    // The compaction request's usage sits between the paired compaction events: no ordinary request_end
    // follows it in this turn -> compaction after the turn has ended.
    r.handle(compactionBegin({ reason: "context", mode: "summarize", context: 5000, turns: 1 }));
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 14000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 6000 },
      ),
    );
    r.handle(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    r.endTask(1000);
    const s = stripAnsi(text());
    // The compaction-done line still shows this call's usage: session cumulative 14k + this compaction's 6k.
    expect(s).toContain(
      "[compaction] done; continuing with the summarized context · tokens 14k (+6k)",
    );
    // Stats line: context stays at the ordinary-request figure of 5k; cumulative tokens 14k (includes
    // compaction, following the provider), but this turn's **delta** is only the ordinary request's 5k —
    // compaction after the turn ends is not attributed to this turn.
    expect(s).toContain("context 5k");
    expect(s).toContain("tokens 14k (+5k)");
  });

  it("mid-turn compaction (a normal request_end follows): elapsed time includes the compaction span, Token delta includes compaction", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // own1: ordinary request, request 5000, 00:00 -> 00:02.
    r.handle(at("2026-07-05T00:00:00.000Z", requestBegin()));
    r.handle(at("2026-07-05T00:00:01.000Z", usage(5000, 5000)));
    r.handle(at("2026-07-05T00:00:02.000Z", requestEnd("completed")));
    // Mid-turn compaction: 00:03 -> 00:13, request 6000 (the compaction's own summarization request).
    r.handle(
      at(
        "2026-07-05T00:00:03.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 5000, turns: 1 }),
      ),
    );
    r.handle(at("2026-07-05T00:00:04.000Z", requestBegin()));
    r.handle(at("2026-07-05T00:00:10.000Z", usage(6000, 14000)));
    r.handle(at("2026-07-05T00:00:12.000Z", requestEnd("completed")));
    r.handle(
      at(
        "2026-07-05T00:00:13.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    );
    // The turn continues after compaction (carry-over): own2 request 2000, final request_end at 00:16 -> settles the compaction usage.
    r.handle(at("2026-07-05T00:00:14.000Z", requestBegin()));
    r.handle(at("2026-07-05T00:00:15.000Z", usage(2000, 16000)));
    r.handle(at("2026-07-05T00:00:16.000Z", requestEnd("completed")));
    r.endTask(999); // the passed-in wall clock is ignored: with a request_end present, elapsed comes from the timestamp span
    const s = stripAnsi(text());
    // Elapsed = first event 00:00 -> the last non-compaction request_end 00:16 = 16s (includes the 10s of
    // compaction in the middle, which occupied this turn's wall clock).
    // Token delta = own1 5000 + own2 2000 + compaction 6000 = 13k; context uses the ordinary-request figure after compaction, 2k.
    expect(s).toContain("context 2k");
    expect(s).toContain("tokens 16k (+13k)");
    expect(s).toContain("16s (+16s)");
  });

  it("compaction after the turn ends (with request events): elapsed time stops at the last request_end before compaction", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // own1: 00:00 -> 00:03.
    r.handle(at("2026-07-05T00:00:00.000Z", requestBegin()));
    r.handle(at("2026-07-05T00:00:01.000Z", usage(5000, 5000)));
    r.handle(at("2026-07-05T00:00:03.000Z", requestEnd("completed")));
    // Trailing compaction: 00:04 -> 00:24, a full 20s, with no ordinary request_end for this turn after it.
    r.handle(
      at(
        "2026-07-05T00:00:04.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 5000, turns: 1 }),
      ),
    );
    r.handle(at("2026-07-05T00:00:05.000Z", requestBegin()));
    r.handle(at("2026-07-05T00:00:20.000Z", usage(6000, 14000)));
    r.handle(at("2026-07-05T00:00:23.000Z", requestEnd("completed")));
    r.handle(
      at(
        "2026-07-05T00:00:24.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    );
    r.endTask(999);
    const s = stripAnsi(text());
    // Elapsed = 00:00 -> the last non-compaction request_end before compaction, 00:03 = 3s (the whole 20s
    // compaction span comes after it and does not count).
    // Token delta is only own1's 5k; compaction's 6k is not attributed to this turn.
    expect(s).toContain("tokens 14k (+5k)");
    expect(s).toContain("3s (+3s)");
  });

  it("renders approval_decision events (approved / denied)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(approvalDecision("allow", "c1"));
    r.handle(approvalDecision("deny", "c2"));
    const s = stripAnsi(text());
    expect(s).toContain("[approved]");
    expect(s).toContain("[denied]");
  });

  it("keeps call → decision contiguous at prompt time and dedupes the late approval_decision event", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    const tc = toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "p8" });
    // Interactive approval: while locked, renders "call line -> (prompt, written directly by readline) -> result" as three contiguous lines.
    r.beginUserPrompt(tc);
    r.noteApprovalDecision(tc, "allow");
    r.endUserPrompt();
    expect(stripAnsi(text())).toBe("[tool-p8] exec_command <- $ pwd\n✓ [approved]\n");
    // A late approval_decision event is deduped by key and not re-rendered.
    r.handle(approvalDecision("allow", "p8"));
    expect(stripAnsi(text())).toBe("[tool-p8] exec_command <- $ pwd\n✓ [approved]\n");
  });

  it("prints the decoded file-tool payload before the approval prompt, without duplicating the call line", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    const tc = toolCall({
      name: "edit_file",
      arguments: JSON.stringify({ file_path: "src/x.ts", old_string: "a", new_string: "b" }),
      toolCallId: "fp1",
    });
    r.beginUserPrompt(tc);
    r.noteApprovalDecision(tc, "allow");
    r.endUserPrompt();
    // Call line, payload lines (what the user is approving), then the result — with no
    // duplicated call line after the payload.
    expect(stripAnsi(text())).toBe(
      "[tool-fp1] edit_file src/x.ts\n" +
        "file_path: src/x.ts\nold_string: a\nnew_string: b\n" +
        "✓ [approved]\n",
    );
  });

  it("re-renders a half-streamed call line at approval and suppresses its late tail deltas", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    const tc = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"git status"}',
      toolCallId: "h7",
    });
    // The call line is still mid-stream (only half its arguments rendered) when approval begins.
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "h7" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"git st',
        toolCallId: "h7",
      }),
    );
    r.beginUserPrompt(tc);
    // The trailing delta / stop arrive queued while the screen is locked.
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: 'atus"}', toolCallId: "h7" }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "h7" }));
    r.noteApprovalDecision(tc, "allow");
    r.endUserPrompt();
    const s = stripAnsi(text());
    // At approval time, the full call line is re-rendered in place from the complete message, right next to
    // the result; after unlocking, the late tail is deduped and must not start a duplicate call line after
    // the result line.
    expect(s).toContain("[tool-h7] exec_command <- $ git status\n✓ [approved]\n");
    expect(s.slice(s.indexOf("[approved]"))).not.toContain("[tool-h7]");
  });

  it("defers another call's auto-approval rendering while an interactive prompt is active", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    const parent = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"pwd"}',
      toolCallId: "pa1",
    });
    const child = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "ch2" }),
      "sess_kid",
    );
    r.beginUserPrompt(parent); // parent call's interactive prompt: locks the screen
    r.noteApprovalDecision(child, "allow"); // concurrent subagent auto-approval: deferred, not inserted mid-prompt
    expect(stripAnsi(text())).not.toContain("ch2");
    r.noteApprovalDecision(parent, "allow"); // the prompt owner's result renders in place as usual
    r.endUserPrompt();
    const s = stripAnsi(text());
    // Order: parent call line -> parent result -> child call line -> child result.
    const iParentOk = s.indexOf("[approved]");
    const iChildCall = s.indexOf("[agent-kid-tool-ch2]");
    expect(s.indexOf("[tool-pa1]")).toBeGreaterThanOrEqual(0);
    expect(iChildCall).toBeGreaterThan(iParentOk);
    expect(s.indexOf("[approved]", iChildCall)).toBeGreaterThan(iChildCall);
  });

  it("endCompact settles manual /compact usage so the next task's delta excludes it", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 8000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 5000 },
      ),
    );
    r.endTask(1000);
    // Manual /compact: the compaction request consumes 6000 (already shown on the compaction-done line), endCompact settles it.
    r.handle(compactionBegin({ reason: "manual", mode: "summarize", context: 5000, turns: 1 }));
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 14000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 6000 },
      ),
    );
    r.handle(compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    r.endCompact(500);
    // The next task consumes only 1000: its delta must not include compaction's 6000.
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 15000 },
        { cache_read: 0, cache_write: 0, output: 0, total: 1000 },
      ),
    );
    r.endTask(1000);
    const lines = stripAnsi(text()).trim().split("\n");
    expect(lines[lines.length - 1]).toContain("tokens 15k (+1k)");
  });

  it("re-renders the call line next to the decision when other output separated them (auto-approve)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // The call line is first rendered while streaming, then separated from the decision by other output.
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c5" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"ls"}',
        toolCallId: "c5",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c5" }));
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "hi"));
    r.handle(partialText("stop", ""));
    // Auto-approval: the call line is no longer adjacent -> it is re-rendered in place, with the result immediately following it as a pair.
    r.noteApprovalDecision(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c5" }),
      "allow",
    );
    expect(stripAnsi(text())).toBe(
      "[tool-c5] exec_command <- $ ls\nhi\n[tool-c5] exec_command <- $ ls\n✓ [approved]\n",
    );
  });

  it("does not re-render the call line when it is already adjacent to the decision", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c6" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"ls"}',
        toolCallId: "c6",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c6" }));
    r.noteApprovalDecision(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "c6" }),
      "deny",
    );
    expect(stripAnsi(text())).toBe("[tool-c6] exec_command <- $ ls\n× [denied]\n");
  });
});

describe("StreamRenderer — nested (origin-tagged) subagent messages", () => {
  const hop: MessageOrigin = "sess_child";

  it("renders nested tool calls with an agent-tool tag; skips nested text/thinking partials", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // Nested text/thinking is not rendered (the child's reply is shown via the parent tool's output gutter).
    r.handle(withOrigin(partialText("delta", "child text"), hop));
    r.handle(withOrigin(partialThinking("delta", "child think"), hop));
    // A nested complete tool_call renders one line (so the user can see what tool the subagent is calling
    // before approval); the tag is agent-<last-3-chars-of-child-session>-tool-<last-3-chars-of-id>; the
    // approval line carries no tag.
    r.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "cc1" }),
        hop,
      ),
    );
    r.handle(withOrigin(approvalDecision("allow", "cc1"), hop));
    expect(stripAnsi(text())).toBe("[agent-ild-tool-cc1] exec_command <- $ ls\n✓ [approved]\n");
  });

  it("renders the pending nested tool call at approval time when its stream copy has not arrived; dedupes the late copy", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    const tc = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "cc9" }),
      hop,
    );
    // The approval callback arrives before the forwarded message: beginUserPrompt renders the call line directly from the complete message.
    r.beginUserPrompt(tc);
    expect(stripAnsi(text())).toBe("[agent-ild-tool-cc9] exec_command <- $ ls\n");
    r.endUserPrompt();
    // The late forwarded copy is deduped by key and not re-rendered.
    r.handle(tc);
    expect(stripAnsi(text())).toBe("[agent-ild-tool-cc9] exec_command <- $ ls\n");
  });

  it("renders the pending parent tool call at approval time and suppresses its late partial stream", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.beginUserPrompt(
      toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "p7" }),
    );
    r.endUserPrompt();
    // The whole late streaming copy is deduped and skipped.
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "p7" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"pwd"}',
        toolCallId: "p7",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "p7" }));
    expect(stripAnsi(text())).toBe("[tool-p7] exec_command <- $ pwd\n");
  });

  it("adds nested token_usage request totals to the task delta and the session total", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    // One parent-session request: 1500; one child-session request: 2000 -> per-task delta 3.5k;
    // session cumulative = parent 8000 + child 2000 = 10k (delta and cumulative use the same basis: parent + child).
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 8000 },
        { cache_read: 0, cache_write: 0, output: 200, total: 1500 },
      ),
    );
    r.handle(
      withOrigin(
        tokenUsage(
          { cache_read: 0, cache_write: 0, output: 0, total: 2000 },
          { cache_read: 0, cache_write: 0, output: 100, total: 2000 },
        ),
        hop,
      ),
    );
    r.endTask(1000);
    const s1 = stripAnsi(text());
    expect(s1).toContain("3.5k"); // the per-task delta includes child-session usage
    expect(s1).toContain("10k"); // the session cumulative includes child-session usage
    // The child session's cumulative persists across tasks: the next task consumes only from the parent session, cumulative = 9000 + 2000 = 11k (+1k).
    r.handle(
      tokenUsage(
        { cache_read: 0, cache_write: 0, output: 0, total: 9000 },
        { cache_read: 0, cache_write: 0, output: 100, total: 1000 },
      ),
    );
    r.endTask(1000);
    const lines = stripAnsi(text()).trim().split("\n");
    const last = lines[lines.length - 1]!;
    expect(last).toContain("11k");
    expect(last).toContain("+1k");
  });

  it("prints stats when a task only has nested (subagent) token usage", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(
      withOrigin(
        tokenUsage(
          { cache_read: 0, cache_write: 0, output: 0, total: 2000 },
          { cache_read: 0, cache_write: 0, output: 100, total: 2000 },
        ),
        hop,
      ),
    );
    r.endTask(1000);
    const s = stripAnsi(text());
    expect(s).toContain("[stats]");
    expect(s).toContain("2k (+2k)");
  });
});

describe("renderHistory (resume)", () => {
  it("renders complete messages statically with interruption markers", async () => {
    const { renderHistory } = await import("../src/render.js");
    const { userText } = await import("@prismshadow/penguin-core");
    const { stream, text } = collector();
    renderHistory(
      [
        userText("hello"),
        thinkingMessage("pondering"),
        assistantText("hi there"),
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "call_653" }),
        toolCallOutput({ output: "a.txt\nb.txt", toolCallId: "call_653", status: "completed" }),
        assistantText("half answer"),
      ],
      stream,
    );
    const s = stripAnsi(text());
    expect(s).toContain("> hello");
    expect(s).toContain("pondering");
    expect(s).toContain("hi there");
    expect(s).toContain("[tool-653] exec_command <- $ ls");
    expect(s).toContain("[tool-653] exec_command -> a.txt");
    expect(s).toContain("[tool-653] exec_command -> b.txt");
    // The interrupted reply renders as it was recorded; the abort line says how it ended.
    expect(s).toContain("half answer");
  });

  it("skips events and renders nothing for empty history", async () => {
    const { renderHistory } = await import("../src/render.js");
    const { stream, text } = collector();
    renderHistory(
      [
        tokenUsage(
          { cache_read: 0, cache_write: 0, output: 0, total: 1 },
          { cache_read: 0, cache_write: 0, output: 0, total: 1 },
        ),
      ],
      stream,
    );
    expect(text()).toBe("");
  });

  it.each([
    ["[context_summary]", "[/context_summary]"],
    ["<context_summary>", "</context_summary>"],
  ])("hides a rotated %s opening and shows a user's quoted markers", (open, close) => {
    const { stream, text } = collector();
    const meta = sessionMeta({
      session_id: "sess-1",
      provider: "custom",
      model_id: "m",
      model_context_window: 64000,
      system_prompt: "",
      agent_state: "/a",
      workspace: "/w",
      source: "user",
    });
    const quoted = `${open}\nMy example\n${close}`;
    renderHistory(
      [
        meta,
        userText(quoted),
        compactionBegin({ mode: "summarize", reason: "manual", context: 4000, turns: 1 }),
        compactionEnd({ mode: "summarize", reason: "manual", status: "completed" }),
        taskBegin(),
        userText("Input from a stopped run before rotation"),
        taskEnd(),
        meta,
        withOrigin(userText(`${open} This is a child prompt`), "child"),
        userText(`${open}\nInternal context opening\n${close}`),
        userText(`${open} is literal here`),
        userText(quoted),
        compactionEnd({ mode: "summarize", reason: "manual", status: "completed" }),
        requestBegin(),
        requestEnd("completed"),
        meta,
        userText(`${open}\nLiteral after reopening\n${close}`),
      ],
      stream,
      t,
    );
    const plain = stripAnsi(text());
    expect(plain).not.toContain("Internal context opening");
    expect(plain).toContain("> Input from a stopped run before rotation");
    expect(plain).toContain(`> ${open}\nLiteral after reopening\n${close}`);
    expect(plain).toContain(`> ${open} This is a child prompt`);
    expect(plain).toContain(`> ${open} is literal here`);
    expect(plain.split(`> ${quoted}`)).toHaveLength(3);
  });

  it("skips compaction-internal model messages per origin, resets on session_meta, and isolates parent and subagent spans", () => {
    const { stream, text } = collector();
    renderHistory(
      [
        sessionMeta({
          session_id: "sess-1",
          provider: "custom",
          model_id: "m",
          model_context_window: 64000,
          system_prompt: "",
          agent_state: "/a",
          workspace: "/w",
          source: "user",
        }),
        compactionBegin({ mode: "summarize", reason: "context", context: 50000, turns: 5 }),
        userText("Summarize the conversation so far."),
        thinkingMessage("internal compaction thought"),
        toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "cmp1" }),
        toolCallOutput({ output: "/work", toolCallId: "cmp1", status: "completed" }),
        // A nested subagent's compaction_end or session_meta must not close the parent's compaction span.
        withOrigin(
          compactionEnd({ mode: "summarize", reason: "context", status: "completed" }),
          "child-1",
        ),
        withOrigin(
          sessionMeta({
            session_id: "child-1",
            provider: "custom",
            model_id: "m",
            model_context_window: 64000,
            system_prompt: "",
            agent_state: "/a",
            workspace: "/w",
            source: "subagent",
          }),
          "child-1",
        ),
        // A nested subagent's own model_msg during parent compaction stays visible.
        withOrigin(
          toolCall({ name: "exec_command", arguments: '{"cmd":"echo sub"}', toolCallId: "sub1" }),
          "child-1",
        ),
        assistantText("[summary]internal summary text[/summary]"),
        compactionEnd({ mode: "summarize", reason: "context", status: "completed" }),
        // A nested subagent's compaction hides its own draft without hiding parent messages.
        withOrigin(
          compactionBegin({ mode: "summarize", reason: "context", context: 50000, turns: 5 }),
          "child-1",
        ),
        withOrigin(assistantText("[summary]child compaction draft[/summary]"), "child-1"),
        userText("visible parent prompt"),
        assistantText("visible parent reply"),
        withOrigin(
          compactionEnd({ mode: "summarize", reason: "context", status: "completed" }),
          "child-1",
        ),
        // An unclosed compaction span resets when a new context's session_meta opens.
        compactionBegin({ mode: "summarize", reason: "manual", context: 50000, turns: 5 }),
        assistantText("[summary]unclosed compaction draft[/summary]"),
        sessionMeta({
          session_id: "sess-1",
          provider: "custom",
          model_id: "m",
          model_context_window: 64000,
          system_prompt: "",
          agent_state: "/a",
          workspace: "/w",
          source: "user",
        }),
        userText("after new context"),
      ],
      stream,
      t,
    );
    const plain = stripAnsi(text());
    expect(plain).not.toContain("Summarize the conversation so far.");
    expect(plain).not.toContain("internal compaction thought");
    expect(plain).not.toContain("internal summary text");
    expect(plain).not.toContain("child compaction draft");
    expect(plain).not.toContain("[tool-mp1]");
    expect(plain).not.toContain("unclosed compaction draft");
    expect(plain).toContain("[tool-ub1] exec_command <- $ echo sub");
    expect(plain).toContain("> visible parent prompt");
    expect(plain).toContain("visible parent reply");
    expect(plain).toContain("> after new context");
  });

  it("renders in-place [model_switch_from] handoffs as the switch line, while keeping cross-session and nested ones as prompts", () => {
    const inPlace = buildModelSwitchMessage({
      sessionId: "sess-1",
      tracePath: "/traces/sess-1_001.jsonl",
    });
    const fromOther = buildModelSwitchMessage({
      sessionId: "sess-other",
      tracePath: "/traces/sess-other_001.jsonl",
    });
    const childMeta = withOrigin(
      sessionMeta({
        session_id: "child-1",
        provider: "custom",
        model_id: "m",
        model_context_window: 64000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "subagent",
      }),
      "child-1",
    );
    const parentMeta = sessionMeta({
      session_id: "sess-1",
      provider: "custom",
      model_id: "m",
      model_context_window: 64000,
      system_prompt: "",
      agent_state: "/a",
      workspace: "/w",
      source: "user",
    });
    const { stream, text } = collector();
    renderHistory(
      [
        parentMeta,
        childMeta,
        userText(inPlace),
        userText(fromOther),
        withOrigin(userText(inPlace), "child-1"),
      ],
      stream,
      t,
    );
    const plain = stripAnsi(text());
    expect(plain.startsWith(`${t.switchModelHandedOver("/traces/sess-1_001.jsonl")}\n`)).toBe(true);
    expect(plain).toContain(`\n> ${fromOther}\n`);
    expect(plain).toContain(`\n> ${inPlace}\n`);
    expect(plain.split("> [model_switch_from]")).toHaveLength(3);
    expect(plain.split(t.switchModelHandedOver("/traces/sess-1_001.jsonl"))).toHaveLength(2);

    // Without a leading session_meta, opts.sessionId still identifies an in-place switch.
    const noMeta = collector();
    renderHistory([userText(inPlace)], noMeta.stream, t, { sessionId: "sess-1" });
    const noMetaPlain = stripAnsi(noMeta.text());
    expect(noMetaPlain).toContain(t.switchModelHandedOver("/traces/sess-1_001.jsonl"));
    expect(noMetaPlain).not.toContain("> [model_switch_from]");

    // --tail cutting off the leading session_meta still inherits the parent sessionId.
    const tailed = collector();
    renderHistory([parentMeta, userText("dropped prompt"), userText(inPlace)], tailed.stream, t, {
      tail: 1,
    });
    const tailedPlain = stripAnsi(tailed.text());
    expect(tailedPlain).toContain(t.switchModelHandedOver("/traces/sess-1_001.jsonl"));
    expect(tailedPlain).not.toContain("> [model_switch_from]");
    expect(tailedPlain).not.toContain("dropped prompt");
  });

  it("echoes another surface's literal summary markers and deduplicates the local input", () => {
    const { stream, text } = collector();
    const renderer = new StreamRenderer(stream, t, { echoInput: true });
    const local = "[context_summary] typed here";
    const remote = "<context_summary>\nTyped in the Web App\n</context_summary>";
    renderer.expectInput(local);
    renderer.handle(userText(local));
    renderer.handle(userText(remote));
    renderer.handle(userText(local));
    expect(stripAnsi(text())).toBe(`\n> ${remote}\n\n> ${local}\n`);
  });
});

describe("tool-output collapsing (chat display; the Trace keeps the full text)", () => {
  /** Streams one exec_command call and a `total`-line output through a renderer. */
  function streamExec(r: StreamRenderer, total: number, id = "c9"): void {
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: id }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"x"}', toolCallId: id }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: id }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: id }));
    for (let i = 1; i <= total; i++) {
      r.handle(partialToolCallOutput({ eventType: "delta", output: `l${i}\n`, toolCallId: id }));
    }
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: id }));
  }

  it("streams the head live, then settles marker + tail at stop; the hint names /verbose", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t, { collapseToolOutput: true });
    streamExec(r, 12);
    const s = stripAnsi(text());
    // Head (first 4 lines) streamed live; l5..l8 hidden behind the marker; tail l9..l12.
    expect(s).toBe(
      "[tool-c9] exec_command <- $ x\n" +
        "[tool-c9] exec_command -> l1\n" +
        "[tool-c9] exec_command -> l2\n" +
        "[tool-c9] exec_command -> l3\n" +
        "[tool-c9] exec_command -> l4\n" +
        `[tool-c9] exec_command -> ${t.toolOutputElided(4)}\n` +
        "[tool-c9] exec_command -> l9\n" +
        "[tool-c9] exec_command -> l10\n" +
        "[tool-c9] exec_command -> l11\n" +
        "[tool-c9] exec_command -> l12\n",
    );
  });

  it("keeps short outputs untouched (up to head+tail+1 lines, no marker)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t, { collapseToolOutput: true });
    streamExec(r, 9);
    const s = stripAnsi(text());
    for (let i = 1; i <= 9; i++) expect(s).toContain(`exec_command -> l${i}\n`);
    expect(s).not.toContain("/verbose");
  });

  it("default renderer (penguin run) never collapses", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    streamExec(r, 40);
    const s = stripAnsi(text());
    for (let i = 1; i <= 40; i++) expect(s).toContain(`exec_command -> l${i}\n`);
    expect(s).not.toContain("/verbose");
  });

  it("setCollapseToolOutput(false) restores full output (the /verbose toggle)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t, { collapseToolOutput: true });
    r.setCollapseToolOutput(false);
    streamExec(r, 12);
    expect(stripAnsi(text())).toContain("exec_command -> l6\n");
  });

  it("a stream aborted before its stop still settles at endTask (held lines never vanish)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t, { collapseToolOutput: true });
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "c9" }));
    r.handle(
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"x"}', toolCallId: "c9" }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "c9" }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "c9" }));
    for (let i = 1; i <= 12; i++) {
      r.handle(partialToolCallOutput({ eventType: "delta", output: `l${i}\n`, toolCallId: "c9" }));
    }
    // No stop delta: the turn aborted mid-stream; endTask must flush the held tail.
    r.endTask(10);
    const s = stripAnsi(text());
    expect(s).toContain(t.toolOutputElided(4));
    expect(s).toContain("exec_command -> l12\n");
    expect(s).not.toContain("-> l5\n");
  });

  it("diff coloring survives collapsing for tail lines", () => {
    vi.stubEnv("FORCE_COLOR", "1");
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t, { collapseToolOutput: true });
    const id = "d9";
    r.handle(partialToolCall({ eventType: "start", name: "edit_file", toolCallId: id }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"file_path":"x.ts","old_string":"a","new_string":"b"}',
        toolCallId: id,
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: id }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: id }));
    const body = Array.from({ length: 10 }, (_, i) => `ctx${i + 1}`);
    r.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: `${body.join("\n")}\n-old\n+new\n`,
        toolCallId: id,
      }),
    );
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: id }));
    const raw = text();
    expect(raw).toContain("\x1b[31m-old\x1b[0m");
    expect(raw).toContain("\x1b[32m+new\x1b[0m");
    expect(stripAnsi(raw)).toContain(t.toolOutputElided(4));
  });

  it("renderHistory collapses long tool outputs when asked (resume in chat)", () => {
    const { stream, text } = collector();
    const lines = Array.from({ length: 20 }, (_, i) => `l${i + 1}`).join("\n");
    renderHistory(
      [
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "call_653" }),
        toolCallOutput({ output: lines, toolCallId: "call_653", status: "completed" }),
      ],
      stream,
      t,
      { collapseToolOutput: true },
    );
    const s = stripAnsi(text());
    expect(s).toContain("[tool-653] exec_command -> l4\n");
    expect(s).toContain(`[tool-653] exec_command -> ${t.toolOutputElided(12)}\n`);
    expect(s).toContain("[tool-653] exec_command -> l17\n");
    expect(s).toContain("[tool-653] exec_command -> l20\n");
    expect(s).not.toContain("-> l5\n");
  });

  it("renderHistory reports the same hidden count as the live stream for a newline-terminated output", () => {
    // Real tool output (exec_command streams the process bytes verbatim) ends in a newline;
    // the trailing "" of the split must not be counted as a hidden line, nor eat a tail row.
    const body = Array.from({ length: 12 }, (_, i) => `l${i + 1}`);
    const live = collector();
    const r = new StreamRenderer(live.stream, t, { collapseToolOutput: true });
    streamExec(r, 12);
    const history = collector();
    renderHistory(
      [
        toolCall({ name: "exec_command", arguments: '{"cmd":"x"}', toolCallId: "call_0c9" }),
        toolCallOutput({
          output: `${body.join("\n")}\n`,
          toolCallId: "call_0c9",
          status: "completed",
        }),
      ],
      history.stream,
      t,
      { collapseToolOutput: true },
    );
    const historyText = stripAnsi(history.text());
    expect(historyText).toContain(`exec_command -> ${t.toolOutputElided(4)}\n`);
    expect(historyText).toContain("exec_command -> l12\n");
    // No blank gutter row wasted on the trailing newline, and the live render agrees.
    expect(historyText).not.toContain("exec_command -> \n");
    expect(stripAnsi(live.text())).toContain(`exec_command -> ${t.toolOutputElided(4)}\n`);
  });

  it("renderHistory leaves outputs whole by default", () => {
    const { stream, text } = collector();
    const lines = Array.from({ length: 20 }, (_, i) => `l${i + 1}`).join("\n");
    renderHistory(
      [toolCallOutput({ output: lines, toolCallId: "call_653", status: "completed" })],
      stream,
      t,
    );
    expect(stripAnsi(text())).toContain("-> l10\n");
  });
});

describe("mid-run steering rendering ([user_steering] user messages)", () => {
  it("streaming: a complete [user_steering] user text renders as prefixed steering lines (other complete texts stay unrendered)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(userText("[user_steering]\nfocus on tests\nand docs\n[/user_steering]"));
    r.handle(userText("a plain prompt")); // normal prompts are local echoes: never re-rendered
    r.handle(assistantText("complete assistant text")); // complete assistant text: already streamed
    const plain = stripAnsi(text());
    expect(plain).toContain("↪ user: focus on tests");
    expect(plain).toContain("↪ user: and docs");
    expect(plain).not.toContain("[user_steering]");
    expect(plain).not.toContain("a plain prompt");
    expect(plain).not.toContain("complete assistant text");
  });

  it("renderHistory: steering user texts render with the steering prefix, not as a prompt line", () => {
    const { stream, text } = collector();
    renderHistory(
      [userText("run the tests"), userText("[user_steering]\nswitch branch\n[/user_steering]")],
      stream,
      t,
    );
    const plain = stripAnsi(text());
    expect(plain).toContain("> run the tests");
    expect(plain).toContain("↪ user: switch branch");
    expect(plain).not.toContain("> [user_steering]");
  });

  it("setInputHold: rendering is held while the user composes a line and flushes on release; printLine lands before the flush", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.setInputHold(true);
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "streamed while typing"));
    expect(stripAnsi(text())).not.toContain("streamed while typing");
    // The steering ack prints immediately (through the renderer, ahead of held output).
    r.printLine("» steering queued: do it");
    expect(stripAnsi(text())).toContain("» steering queued: do it");
    expect(stripAnsi(text())).not.toContain("streamed while typing");
    r.setInputHold(false);
    expect(stripAnsi(text())).toContain("streamed while typing");
    expect(stripAnsi(text()).indexOf("» steering queued")).toBeLessThan(
      stripAnsi(text()).indexOf("streamed while typing"),
    );
  });

  it("endTask force-releases the input hold (safety net)", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.setInputHold(true);
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "tail output"));
    r.handle(partialText("stop"));
    r.endTask(10);
    expect(stripAnsi(text())).toContain("tail output");
  });
});

describe("supportsColor (color gating, issue #102)", () => {
  it("requires a TTY when no color variables are set", () => {
    expect(supportsColor({ isTTY: true }, {})).toBe(true);
    expect(supportsColor({ isTTY: false }, {})).toBe(false);
    expect(supportsColor({}, {})).toBe(false);
  });

  it("NO_COLOR (non-empty) and TERM=dumb turn color off even on a TTY", () => {
    expect(supportsColor({ isTTY: true }, { NO_COLOR: "1" })).toBe(false);
    expect(supportsColor({ isTTY: true }, { TERM: "dumb" })).toBe(false);
    // An empty NO_COLOR counts as unset (no-color.org).
    expect(supportsColor({ isTTY: true }, { NO_COLOR: "" })).toBe(true);
  });

  it("FORCE_COLOR overrides everything, NO_COLOR and pipes included (Node semantics)", () => {
    expect(supportsColor({ isTTY: false }, { FORCE_COLOR: "1" })).toBe(true);
    // The exact environment #102 observed in the nested CLI: FORCE_COLOR=3 + NO_COLOR=1 + TERM=dumb.
    expect(supportsColor({ isTTY: false }, { FORCE_COLOR: "3", NO_COLOR: "1", TERM: "dumb" })).toBe(
      true,
    );
    expect(supportsColor({ isTTY: true }, { FORCE_COLOR: "0" })).toBe(false);
    // An empty FORCE_COLOR is not an override; the normal gate applies.
    expect(supportsColor({ isTTY: false }, { FORCE_COLOR: "" })).toBe(false);
  });
});

describe("StreamRenderer color wiring (issue #102)", () => {
  it("a piped (non-TTY) stream gets no ANSI escapes at all", () => {
    // Neutralize any ambient override; the collector stream is not a TTY, so the palette is plain.
    vi.stubEnv("FORCE_COLOR", "");
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "p1" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"cat todo.md"}',
        toolCallId: "p1",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "p1" }));
    r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "p1" }));
    r.handle(partialToolCallOutput({ eventType: "delta", output: "hello\n", toolCallId: "p1" }));
    r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "p1" }));
    r.handle(thinkingMessage("hmm"));
    r.handle(partialThinking("start", ""));
    r.handle(partialThinking("delta", "pondering"));
    r.handle(partialThinking("stop"));
    const raw = text();
    expect(raw).not.toContain("\x1b");
    expect(raw).toContain("[tool-p1] exec_command <- $ cat todo.md");
    expect(raw).toContain("[tool-p1] exec_command -> hello");
  });

  it("renderHistory on a piped stream is escape-free too", () => {
    vi.stubEnv("FORCE_COLOR", "");
    const { stream, text } = collector();
    renderHistory(
      [
        userText("hi"),
        thinkingMessage("t"),
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "h1" }),
        toolCallOutput({ output: "a.txt\n", toolCallId: "h1", status: "completed" }),
      ],
      stream,
      t,
    );
    const raw = text();
    expect(raw).not.toContain("\x1b");
    expect(raw).toContain("[tool-h1] exec_command <- $ ls");
  });

  it("FORCE_COLOR=1 re-enables color on a pipe and defeats NO_COLOR", () => {
    vi.stubEnv("FORCE_COLOR", "1");
    vi.stubEnv("NO_COLOR", "1");
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "f1" }));
    r.handle(
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd":"ls"}',
        toolCallId: "f1",
      }),
    );
    r.handle(partialToolCall({ eventType: "stop", name: "", toolCallId: "f1" }));
    expect(text()).toContain("\x1b[36m");
  });
});

describe("a2ui blocks (the Web App's components, printed as their text fallback)", () => {
  /** Streams a reply in five-character deltas, so a fence's opener and its JSON arrive in pieces. */
  function streamReply(reply: string): string {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialText("start", ""));
    for (let i = 0; i < reply.length; i += 5) r.handle(partialText("delta", reply.slice(i, i + 5)));
    r.handle(partialText("stop", ""));
    return stripAnsi(text());
  }

  it("a streamed choice prints as numbered options; text and other fences print as written", () => {
    const choice = JSON.stringify({
      type: "choice",
      question: "Which database should the service use?",
      options: [{ label: "Postgres", recommended: true }, { label: "SQLite" }],
    });
    const lead = "Two databases fit.\n\n```ts\nconst a = 1;\n```\n\n";
    const shown = streamReply(`${lead}\`\`\`a2ui\n${choice}\n\`\`\``);
    expect(shown.startsWith(lead)).toBe(true);
    expect(shown).toMatch(/^1\. .*Postgres/m);
    expect(shown).toMatch(/^2\. .*SQLite/m);
    expect(shown).not.toContain("```a2ui");
    expect(shown).not.toContain('"options"');
  });

  it("a block shown inside another fence is an example, printed as written", () => {
    const reply = '````markdown\n```a2ui\n{"type":"callout","tone":"tip","text":"Hi."}\n```\n````';
    expect(streamReply(reply)).toBe(`${reply}\n`);
  });
});

describe("Floe blocks", () => {
  const reply =
    'Two nights fit.\n\n<Card title="Hotel">\n  <Stat label="Total" value={2 * 180} format="usd" />\n</Card>\n\nBook it?';
  const shown = "Two nights fit.\n\n**Hotel**\n\n- **Total**: $360\n\nBook it?\n";

  it("print as text while the reply streams", () => {
    const { stream, text } = collector();
    const r = new StreamRenderer(stream, t);
    r.handle(partialText("start", ""));
    for (let i = 0; i < reply.length; i += 5) r.handle(partialText("delta", reply.slice(i, i + 5)));
    r.handle(partialText("stop", ""));
    expect(stripAnsi(text())).toBe(shown);
  });

  it("print the same way from history", () => {
    const { stream, text } = collector();
    renderHistory([assistantText(reply)], stream, t);
    expect(stripAnsi(text())).toBe(shown);
  });

  describe("an evolution card", () => {
    const card = `<Evolution phase="done" outcome="improved" agent={{"from":4,"to":5}} />`;
    const said = `Done.\n\n${card}\n\nAsk me anything.`;
    const news = userText(`Self-evolution: there is news.\n\n${card}`, "harness");
    const streamed = (r: StreamRenderer) => {
      r.handle(partialText("start", ""));
      for (let i = 0; i < said.length; i += 5) r.handle(partialText("delta", said.slice(i, i + 5)));
      r.handle(partialText("stop", ""));
    };

    it("prints when the turn's run reported it, and leaves no trace when it did not", () => {
      for (const [turn, printed] of [
        [[userText("Go on"), news], /^Done\.\n\n[^]*v4[^]*v5[^]*\n\nAsk me anything\.\n$/],
        [[userText("Go on")], /^Done\.\n\nAsk me anything\.\n$/],
      ] as const) {
        const live = collector();
        const r = new StreamRenderer(live.stream, t);
        for (const record of turn) r.handle(record);
        streamed(r);
        expect(stripAnsi(live.text())).toMatch(printed);

        const history = collector();
        renderHistory([...turn, assistantText(said)], history.stream, t, { tail: 1 });
        expect(stripAnsi(history.text())).toMatch(printed);
      }
    });

    it("prints in a run followed on from the history that reported it", () => {
      const { stream, text } = collector();
      const r = new StreamRenderer(stream, t);
      renderHistory([news], collector().stream, t, { turn: r.turn });
      streamed(r);
      expect(stripAnsi(text())).toContain("v5");
    });
  });
});

describe("user images: shown by their path line, the placeholder only for an image no line names", () => {
  const line = "[attached image: /data/scratchpad/s1/upload-0a1b2c3d.png]";
  const prompt = `what is this?\n\n${line}`;

  it("renderHistory: an image named by its line prints once, as that line; an older Trace's image keeps [image]", () => {
    const { stream, text } = collector();
    renderHistory(
      [
        userText(prompt),
        imageUrlMessage("penguin-file:upload-0a1b2c3d.png"),
        assistantText("A pixel."),
        userText("and this one?"),
        imageUrlMessage("data:image/png;base64,iVBORw0KGgo="),
      ],
      stream,
      t,
    );
    expect(stripAnsi(text())).toBe(`\n> ${prompt}\nA pixel.\n\n> and this one?\n\n> [image]\n`);
  });

  it("the live stream echoes another surface's message the same way", () => {
    const { stream, text } = collector();
    const renderer = new StreamRenderer(stream, t, { echoInput: true });
    renderer.handle(userText(prompt));
    renderer.handle(imageUrlMessage("penguin-file:upload-0a1b2c3d.png"));
    renderer.handle(userText("and this one?"));
    renderer.handle(imageUrlMessage("data:image/png;base64,iVBORw0KGgo="));
    expect(stripAnsi(text())).toBe(`\n> ${prompt}\n\n> and this one?\n\n> [image]\n`);
  });
});
