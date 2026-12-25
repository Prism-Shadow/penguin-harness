/**
 * TUI meter accounting and speed projection (`Transcript` + `projectUsage`).
 *
 * - Given a fresh idle session (even with a known context window), `projectUsage` returns
 *   `undefined` and omits every unknown field.
 * - Given main normal requests with cache read/write/output counts and a completed compaction,
 *   projects cumulative main input/output/R/W, latest normal cacheHitPercent (0..100, omitted
 *   when prompt input is 0), and `contextStale` until the next normal request clears it.
 * - Given streamed normal requests with text, thinking, and tool-arg deltas (ignoring empty
 *   start/stop/name-only chunks), measures TTFT and exact decode-phase TPS with `tpsEstimated:
 *   false`, and maintains a bounded `speedTrend` with `tpsMean`, `tpsP10`, and `tpsP95`.
 * - Given an active live stream before `token_usage`, suppresses TPS on nonpositive or too-short
 *   delta intervals and tiny chunks, emits live estimated TPS (`tpsEstimated: true`) once enough
 *   time and delta bytes accumulate, and settles to exact TPS on `request_end`.
 * - Given pre-request delays, approvals, tool outputs, compaction requests, nested subagents, and
 *   failed/aborted requests, excludes all of them from main speed and cache-hit metrics while
 *   preserving subagent token totals and reverting stale live estimates on failure.
 * - Given Trace replay via `loadHistory` (without streaming deltas), computes whole-request
 *   fallback TPS (`tpsEstimated: true`, `ttftMs` omitted) as a single value only (excluded from
 *   live decode `speedTrend`/`tpsMean`/`tpsP10`/`tpsP95`), discards unclosed stale requests on
 *   idle transitions, and keeps an active request open on `activeRun`.
 * - Given an active normal request after a settled completion, suppresses stale previous-request
 *   TPS and TTFT while active, and restores the last valid completion after failures or aborts.
 * - Given model or provider changes via `session_meta` or `session_update`, clears speed stats
 *   without clearing cumulative token totals, while same-model updates keep speed stats intact.
 * - Given completed requests with missing timestamps, nonpositive/too-short durations,
 *   missing `token_usage`, or zero output, falls back to whole-request estimation on
 *   near-simultaneous first delta/end when whole elapsed is sufficient, and otherwise omits TPS.
 * - Given in-request `tool_call` -> `approval_decision` waits (single, overlapping, or reversed),
 *   subtracts the unioned human wait interval without double counting, suppresses false speed
 *   during pending approvals, and omits TPS when approval timing is unresolved or uncertain.
 * - Given subagent-only usage or pre-main-context compaction with a known context window, never
 *   fabricates `contextTokens: 0` or `contextPercent: 0` (so the footer renders `ctx—` instead of
 *   `ctx0%`), preserves the last known main context while subagents run, and distinguishes genuine
 *   zero main context from never-received context.
 * - Given a live-to-settled multi-request stream piped through `Transcript` -> `projectUsage` ->
 *   `FooterBar`, shows live `~tok/s` vs settled `tok/s`, hides percentiles below 20 real measured
 *   samples, and unlocks `p10`/`p95`/`n20` once 20 real decode samples complete.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";

import { MAX_SPEED_SAMPLES, Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { projectUsage } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";

const BASE_MS = Date.parse("2026-12-14T00:00:00.000Z");

function ts(offsetMs: number): string {
  return new Date(BASE_MS + offsetMs).toISOString();
}

function at<M extends { timestamp: string }>(offsetMs: number, msg: M): M {
  return { ...msg, timestamp: ts(offsetMs) };
}

function usageEvent(
  req: { cache_read?: number; cache_write?: number; output?: number; total: number },
  sess: { cache_read?: number; cache_write?: number; output?: number; total: number },
) {
  return tokenUsage(
    {
      cache_read: sess.cache_read ?? 0,
      cache_write: sess.cache_write ?? 0,
      output: sess.output ?? 0,
      total: sess.total,
    },
    {
      cache_read: req.cache_read ?? 0,
      cache_write: req.cache_write ?? 0,
      output: req.output ?? 0,
      total: req.total,
    },
  );
}

describe("tui meter usage and speed projection", () => {
  it("returns undefined on a fresh idle session even when context window is known", () => {
    const t = new Transcript({ sessionId: "s-empty" });
    t.handle(
      at(
        0,
        sessionMeta({
          session_id: "s-empty",
          provider: "openai",
          model_id: "gpt-5",
          model_context_window: 200_000,
          system_prompt: "sys",
          agent_state: "/a",
          workspace: "/w",
          source: "cli",
        }),
      ),
    );
    expect(projectUsage(t.usage)).toBeUndefined();
  });

  it("projects cumulative main input/output/R/W, latest normal cacheHitPercent, and contextStale across compaction", () => {
    const t = new Transcript({ sessionId: "s-usage" });
    t.setContextWindow(10_000);

    // First normal request: R=750, W=250 -> CH=75%
    t.handle(at(1000, requestBegin()));
    t.handle(
      at(
        2000,
        usageEvent(
          { cache_read: 750, cache_write: 250, output: 100, total: 1100 },
          { cache_read: 750, cache_write: 250, output: 100, total: 1100 },
        ),
      ),
    );
    t.handle(at(2000, requestEnd("completed")));

    let u = projectUsage(t.usage);
    expect(u).toBeDefined();
    expect(u?.contextTokens).toBe(1100);
    expect(u?.contextPercent).toBe(11);
    expect(u?.inputTokens).toBe(1000);
    expect(u?.outputTokens).toBe(100);
    expect(u?.cacheRead).toBe(750);
    expect(u?.cacheWrite).toBe(250);
    expect(u?.cacheHitPercent).toBe(75);
    expect("contextStale" in u!).toBe(false);

    // Completed compaction updates cumulative session buckets and marks context stale,
    // without overwriting latest normal cacheHitPercent.
    t.handle(
      at(3000, compactionBegin({ reason: "context", mode: "summarize", context: 1100, turns: 1 })),
    );
    t.handle(at(3100, requestBegin()));
    t.handle(
      at(
        3500,
        usageEvent(
          { cache_read: 0, cache_write: 500, output: 50, total: 550 },
          { cache_read: 750, cache_write: 750, output: 150, total: 1650 },
        ),
      ),
    );
    t.handle(at(3500, requestEnd("completed")));
    t.handle(
      at(3600, compactionEnd({ reason: "context", mode: "summarize", status: "completed" })),
    );

    u = projectUsage(t.usage);
    expect(u?.contextStale).toBe(true);
    expect(u?.cacheHitPercent).toBe(75);
    expect(u?.inputTokens).toBe(1500);
    expect(u?.outputTokens).toBe(150);
    expect(u?.cacheRead).toBe(750);
    expect(u?.cacheWrite).toBe(750);

    // Next normal request with 0/0 prompt clears contextStale and omits unknown cacheHitPercent.
    t.handle(at(4000, requestBegin()));
    t.handle(
      at(
        4500,
        usageEvent(
          { cache_read: 0, cache_write: 0, output: 20, total: 20 },
          { cache_read: 750, cache_write: 750, output: 170, total: 1670 },
        ),
      ),
    );
    t.handle(at(4500, requestEnd("completed")));

    u = projectUsage(t.usage);
    expect("contextStale" in u!).toBe(false);
    expect("cacheHitPercent" in u!).toBe(false);
    expect(u?.outputTokens).toBe(170);
  });

  it("measures TTFT, exact decode-phase TPS across thinking/text/tool-arg deltas, and bounded trend/mean/p10/p95", () => {
    const t = new Transcript({ sessionId: "s-speed" });

    // Request 1: empty start & tool-name-only partials must not start TTFT; first nonempty thinking delta does.
    t.handle(at(1000, requestBegin()));
    t.handle(at(1100, partialThinking("start", "")));
    t.handle(
      at(
        1200,
        partialToolCall({
          eventType: "start",
          toolCallId: "tc-1",
          name: "read_file",
          arguments: "",
        }),
      ),
    );
    t.handle(at(1400, partialThinking("delta", "plan")));
    t.handle(at(1700, partialText("delta", "done")));
    t.handle(
      at(
        1800,
        partialToolCall({
          eventType: "delta",
          toolCallId: "tc-1",
          name: "",
          arguments: '{"file_path":"a.ts"}',
        }),
      ),
    );
    t.handle(at(1850, partialText("stop", "ignored")));
    t.handle(
      at(
        2350,
        usageEvent(
          { cache_read: 500, cache_write: 500, output: 100, total: 1100 },
          { cache_read: 500, cache_write: 500, output: 100, total: 1100 },
        ),
      ),
    );
    t.handle(at(2400, requestEnd("completed")));

    const first = projectUsage(t.usage);
    expect(first?.ttftMs).toBe(400);
    expect(first?.tps).toBeCloseTo(100, 6);
    expect(first?.tpsEstimated).toBe(false);
    expect(first?.speedTrend).toEqual([100]);
    expect(first?.tpsMean).toBeCloseTo(100, 6);
    expect(first?.tpsP10).toBeCloseTo(100, 6);
    expect(first?.tpsP95).toBeCloseTo(100, 6);

    // Emit more completed requests past MAX_SPEED_SAMPLES to verify bounded trend eviction & quantiles.
    const totalRequests = MAX_SPEED_SAMPLES + 4;
    let cursor = 10_000;
    let sessTotal = 1100;
    for (let i = 2; i <= totalRequests; i += 1) {
      const speed = i * 10; // output = speed tokens over 1000ms decode
      sessTotal += speed;
      t.handle(at(cursor, requestBegin()));
      t.handle(
        at(
          cursor + 200,
          partialToolCall({
            eventType: "delta",
            toolCallId: `tc-${i}`,
            name: "",
            arguments: '{"k":1}',
          }),
        ),
      );
      t.handle(
        at(
          cursor + 1150,
          usageEvent(
            { cache_read: 0, cache_write: 100, output: speed, total: 100 + speed },
            {
              cache_read: 500,
              cache_write: 500 + (i - 1) * 100,
              output: sessTotal,
              total: sessTotal,
            },
          ),
        ),
      );
      t.handle(at(cursor + 1200, requestEnd("completed")));
      cursor += 5000;
    }

    const bounded = projectUsage(t.usage);
    // Window retains speeds [50, 60, ..., 240] (20 samples)
    const expected = Array.from({ length: MAX_SPEED_SAMPLES }, (_, idx) => (idx + 5) * 10);
    expect(bounded?.speedTrend).toEqual(expected);
    expect(bounded?.tps).toBe(240);
    expect(bounded?.tpsEstimated).toBe(false);
    expect(bounded?.ttftMs).toBe(200);
    expect(bounded?.tpsMean).toBeCloseTo(145, 6);
    expect(bounded?.tpsP10).toBeCloseTo(69, 6);
    expect(bounded?.tpsP95).toBeCloseTo(230.5, 6);
  });

  it("estimates live TPS only after sufficient delta window and settles cleanly to exact TPS", () => {
    const t = new Transcript({ sessionId: "s-live" });
    t.setContextWindow(100_000);

    t.handle(at(1000, requestBegin()));
    expect(projectUsage(t.usage)).toBeUndefined();

    // First delta sets live TTFT, but dt=0 must not emit a false TPS or 0% context.
    t.handle(at(1300, partialText("delta", "a")));
    let live = projectUsage(t.usage);
    expect(live?.ttftMs).toBe(300);
    expect("tps" in live!).toBe(false);
    expect("tpsEstimated" in live!).toBe(false);
    expect("contextPercent" in live!).toBe(false);

    // Too little elapsed time (100ms < 250ms) and out-of-order timestamp still suppress live TPS.
    t.handle(at(1400, partialText("delta", "b")));
    t.handle(at(1250, partialText("delta", "c")));
    live = projectUsage(t.usage);
    expect("tps" in live!).toBe(false);

    // Tiny output (< 4 UTF-8 bytes) even after 500ms still suppresses live TPS.
    t.handle(at(1800, partialText("delta", "")));
    live = projectUsage(t.usage);
    expect("tps" in live!).toBe(false);

    // Sufficient window (500ms) and bytes (40 bytes = 10 est tokens -> 20 tok/s) emits live estimate.
    t.handle(at(1800, partialText("delta", "1234567890123456789012345678901234567")));
    live = projectUsage(t.usage);
    expect(live?.ttftMs).toBe(300);
    expect(live?.tps).toBeCloseTo(20, 6);
    expect(live?.tpsEstimated).toBe(true);
    expect("speedTrend" in live!).toBe(false);

    // Completion replaces live estimate with exact provider output TPS.
    t.handle(
      at(
        2250,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 80, total: 280 },
          { cache_read: 100, cache_write: 100, output: 80, total: 280 },
        ),
      ),
    );
    t.handle(at(2300, requestEnd("completed")));

    const settled = projectUsage(t.usage);
    expect(settled?.tps).toBeCloseTo(80, 6);
    expect(settled?.tpsEstimated).toBe(false);
    expect(settled?.ttftMs).toBe(300);
    expect(settled?.speedTrend).toEqual([80]);
  });

  it("isolates main speed and cache-hit stats from waits, approvals, tools, compaction, subagents, and failed requests", () => {
    const t = new Transcript({ sessionId: "s-scope" });

    // Pre-request wait (10s after task_begin/user_text) must not inflate TTFT or decode time.
    t.handle(at(0, taskBegin()));
    t.handle(at(100, userText("run check")));
    t.handle(at(10_000, requestBegin()));
    t.handle(at(10_250, partialText("delta", "calling tool now")));
    t.handle(
      at(
        11_200,
        usageEvent(
          { cache_read: 900, cache_write: 100, output: 50, total: 1050 },
          { cache_read: 900, cache_write: 100, output: 50, total: 1050 },
        ),
      ),
    );
    t.handle(at(11_250, requestEnd("completed")));

    // Long approval wait, tool execution, nested subagent, and compaction between main requests.
    t.handle(
      at(
        11_260,
        toolCall({ toolCallId: "tc-1", name: "run_subagent", arguments: '{"prompt":"hi"}' }),
      ),
    );
    t.handle(at(25_000, approvalDecision("allow", "tc-1")));
    t.handle(
      at(
        26_000,
        partialToolCallOutput({ eventType: "delta", toolCallId: "tc-1", output: "working..." }),
      ),
    );
    t.handle(at(27_000, withOrigin(requestBegin(), "sub-1")));
    t.handle(at(27_100, withOrigin(partialText("delta", "subagent output text"), "sub-1")));
    t.handle(
      at(
        27_600,
        withOrigin(
          usageEvent(
            { cache_read: 0, cache_write: 400, output: 200, total: 600 },
            { cache_read: 0, cache_write: 400, output: 200, total: 600 },
          ),
          "sub-1",
        ),
      ),
    );
    t.handle(at(27_600, withOrigin(requestEnd("completed"), "sub-1")));
    t.handle(
      at(
        30_000,
        toolCallOutput({ toolCallId: "tc-1", output: "subagent done", status: "completed" }),
      ),
    );

    t.handle(
      at(31_000, compactionBegin({ reason: "turns", mode: "summarize", context: 1050, turns: 1 })),
    );
    t.handle(at(31_100, requestBegin()));
    t.handle(at(31_200, partialText("delta", "summary draft text here")));
    t.handle(
      at(
        32_200,
        usageEvent(
          { cache_read: 0, cache_write: 800, output: 400, total: 1200 },
          { cache_read: 900, cache_write: 900, output: 450, total: 2250 },
        ),
      ),
    );
    t.handle(at(32_200, requestEnd("completed")));
    t.handle(
      at(32_300, compactionEnd({ reason: "turns", mode: "summarize", status: "completed" })),
    );

    // Active request must not show stale previous TPS/TTFT; failed/aborted requests restore request 1.
    t.handle(at(40_000, requestBegin()));
    const pendingReq = projectUsage(t.usage);
    expect("tps" in pendingReq!).toBe(false);
    expect("ttftMs" in pendingReq!).toBe(false);
    expect(pendingReq?.speedTrend).toEqual([50]);

    t.handle(at(40_500, partialText("delta", "retryable start")));
    const firstChunk = projectUsage(t.usage);
    expect(firstChunk?.ttftMs).toBe(500);
    expect("tps" in firstChunk!).toBe(false);
    expect("tpsEstimated" in firstChunk!).toBe(false);

    t.handle(at(41_000, partialText("delta", "more streaming words here")));
    expect(projectUsage(t.usage)?.tpsEstimated).toBe(true);
    t.handle(at(41_100, requestEnd("retryable", { retryInMs: 1000 })));

    t.handle(at(42_000, requestBegin()));
    t.handle(at(42_100, partialText("delta", "fatal attempt")));
    t.handle(at(42_500, partialText("delta", "more words")));
    t.handle(at(42_600, requestEnd("fatal")));

    t.handle(at(43_000, requestBegin()));
    t.handle(at(43_150, partialText("delta", "aborted attempt")));
    t.handle(at(43_600, partialText("delta", "more aborted words")));
    t.handle(at(43_700, abortEvent("user_abort")));

    const afterMixed = projectUsage(t.usage);
    expect(afterMixed?.tps).toBeCloseTo(50, 6);
    expect(afterMixed?.tpsEstimated).toBe(false);
    expect(afterMixed?.ttftMs).toBe(250);
    expect(afterMixed?.speedTrend).toEqual([50]);
    expect(afterMixed?.cacheHitPercent).toBe(90);
    // Subagent tokens remain included in combined totalTokens while excluded from main input/output.
    expect(afterMixed?.totalTokens).toBe(2850);
    expect(afterMixed?.inputTokens).toBe(1800);
    expect(afterMixed?.outputTokens).toBe(450);

    // Subagent-only session keeps main input/output/cacheHitPercent/speed omitted while reporting totalTokens.
    const subOnly = new Transcript({ sessionId: "s-sub-only" });
    subOnly.handle(
      at(
        1000,
        withOrigin(
          usageEvent(
            { cache_read: 100, cache_write: 100, output: 50, total: 250 },
            { cache_read: 100, cache_write: 100, output: 50, total: 250 },
          ),
          "sub-9",
        ),
      ),
    );
    const subUsage = projectUsage(subOnly.usage);
    expect(subUsage?.totalTokens).toBe(250);
    expect("inputTokens" in subUsage!).toBe(false);
    expect("outputTokens" in subUsage!).toBe(false);
    expect("cacheHitPercent" in subUsage!).toBe(false);
    expect("tps" in subUsage!).toBe(false);
  });

  it("handles Trace replay with whole-request fallback from server timestamps and clears stale requests on idle", () => {
    const t = new Transcript({ sessionId: "s-replay" });

    // Trace replay (no partial_* deltas) + a trailing unclosed stale request.
    t.loadHistory([
      at(0, taskBegin()),
      at(1000, requestBegin()),
      at(3000, assistantText("replayed answer")),
      at(
        3000,
        usageEvent(
          { cache_read: 600, cache_write: 400, output: 120, total: 1120 },
          { cache_read: 600, cache_write: 400, output: 120, total: 1120 },
        ),
      ),
      at(3000, requestEnd("completed")),
      at(3000, taskEnd()),
      // Unclosed crashed request at tail of idle history must be discarded.
      at(5000, requestBegin()),
      at(5200, partialText("delta", "stale live text")),
      at(5800, partialText("delta", "more stale text that should not survive idle")),
    ]);

    const replayed = projectUsage(t.usage);
    expect(replayed?.tps).toBeCloseTo(60, 6);
    expect(replayed?.tpsEstimated).toBe(true);
    expect("ttftMs" in replayed!).toBe(false);
    expect("speedTrend" in replayed!).toBe(false);
    expect("tpsMean" in replayed!).toBe(false);
    expect("tpsP10" in replayed!).toBe(false);
    expect("tpsP95" in replayed!).toBe(false);
    expect(replayed?.cacheHitPercent).toBe(60);

    // Mid-run reattach (`activeRun: true`) preserves open request so incoming live records settle it.
    t.loadHistory([at(10_000, requestBegin()), at(10_300, partialText("delta", "resumed"))], {
      activeRun: true,
    });
    expect(projectUsage(t.usage)?.ttftMs).toBe(300);

    // Server transitioning to idle (or abort / endTask) discards an unclosed live request cleanly.
    t.handle(at(10_800, partialText("delta", "more resumed streaming text")));
    expect(projectUsage(t.usage)?.tpsEstimated).toBe(true);
    t.onTaskState({ type: "task_state", state: "idle" });
    expect(projectUsage(t.usage)).toBeUndefined();

    t.handle(at(20_000, requestBegin()));
    t.handle(at(20_200, partialText("delta", "aborted stream")));
    t.handle(at(20_800, partialText("delta", "more aborted streaming text")));
    expect(projectUsage(t.usage)?.tpsEstimated).toBe(true);
    t.handle(at(20_900, abortEvent("user_abort")));
    expect(projectUsage(t.usage)).toBeUndefined();

    t.handle(at(30_000, requestBegin()));
    t.handle(at(30_200, partialText("delta", "cut off stream")));
    t.handle(at(30_800, partialText("delta", "more cut off text")));
    expect(projectUsage(t.usage)?.tpsEstimated).toBe(true);
    t.endTask(0);
    expect(projectUsage(t.usage)).toBeUndefined();
  });

  it("omits TPS without polluting trend when timestamps, token usage, or positive durations are missing", () => {
    const t = new Transcript({ sessionId: "s-missing" });

    // 1. Near-simultaneous first delta/end (< 50ms) must not emit 40000 tok/s; falls back to whole-request estimate.
    const buffered = new Transcript({ sessionId: "s-buffered" });
    buffered.handle(at(1000, requestBegin()));
    buffered.handle(at(1499, partialText("delta", "buffered reply")));
    buffered.handle(
      at(
        1500,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 40, total: 140 },
          { cache_read: 0, cache_write: 100, output: 40, total: 140 },
        ),
      ),
    );
    buffered.handle(at(1500, requestEnd("completed")));

    const bufUsage = projectUsage(buffered.usage);
    expect(bufUsage?.ttftMs).toBe(499);
    expect(bufUsage?.tps).toBeCloseTo(80, 6);
    expect(bufUsage?.tpsEstimated).toBe(true);
    expect("speedTrend" in bufUsage!).toBe(false);
    expect("tpsMean" in bufUsage!).toBe(false);
    expect("tpsP10" in bufUsage!).toBe(false);
    expect("tpsP95" in bufUsage!).toBe(false);

    // 2. Too-short whole duration (< 50ms) and inverted delta/end timestamps omit TPS.
    t.handle(at(1000, requestBegin()));
    t.handle(at(1010, partialText("delta", "too fast")));
    t.handle(
      at(
        1020,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 40, total: 140 },
          { cache_read: 0, cache_write: 100, output: 40, total: 140 },
        ),
      ),
    );
    t.handle(at(1020, requestEnd("completed")));

    t.handle(at(1200, requestBegin()));
    t.handle(at(1700, partialText("delta", "inverted")));
    t.handle(
      at(
        1600,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 40, total: 140 },
          { cache_read: 0, cache_write: 200, output: 80, total: 280 },
        ),
      ),
    );
    t.handle(at(1600, requestEnd("completed")));

    let u = projectUsage(t.usage);
    expect(u?.ttftMs).toBe(500);
    expect("tps" in u!).toBe(false);
    expect("tpsEstimated" in u!).toBe(false);
    expect("speedTrend" in u!).toBe(false);

    // 2. Missing token_usage or output === 0 or invalid/nonpositive timestamps produce no TPS.
    t.handle(at(2000, requestBegin()));
    t.handle(at(2500, requestEnd("completed")));

    t.handle(at(3000, requestBegin()));
    t.handle(
      at(
        3500,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 0, total: 100 },
          { cache_read: 0, cache_write: 200, output: 40, total: 240 },
        ),
      ),
    );
    t.handle(at(3500, requestEnd("completed")));

    t.handle({ ...requestBegin(), timestamp: "not-a-timestamp" });
    t.handle(
      at(
        4500,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 50, total: 150 },
          { cache_read: 0, cache_write: 300, output: 90, total: 390 },
        ),
      ),
    );
    t.handle(at(4500, requestEnd("completed")));

    t.handle(at(5500, requestBegin()));
    t.handle(
      at(
        5000,
        usageEvent(
          { cache_read: 0, cache_write: 100, output: 50, total: 150 },
          { cache_read: 0, cache_write: 400, output: 140, total: 540 },
        ),
      ),
    );
    t.handle(at(5000, requestEnd("completed")));

    u = projectUsage(t.usage);
    expect("tps" in u!).toBe(false);
    expect("tpsEstimated" in u!).toBe(false);
    expect("speedTrend" in u!).toBe(false);
    expect("tpsMean" in u!).toBe(false);
    expect("tpsP10" in u!).toBe(false);
    expect("tpsP95" in u!).toBe(false);
  });

  it("subtracts matched in-request approval waits without double-counting overlaps", () => {
    // Real session replay: 9418ms wall - 7427ms human wait = 1991ms, 134 output tokens.
    const replay = new Transcript({ sessionId: "s-approval-replay" });
    replay.loadHistory([
      at(5728, requestBegin()),
      at(7712, toolCall({ toolCallId: "tc-1", name: "exec_command", arguments: '{"cmd":"ls"}' })),
      at(15_139, approvalDecision("allow", "tc-1")),
      at(
        15_140,
        usageEvent(
          { cache_read: 500, cache_write: 100, output: 134, total: 734 },
          { cache_read: 500, cache_write: 100, output: 134, total: 734 },
        ),
      ),
      at(15_146, requestEnd("completed")),
    ]);

    const rep = projectUsage(replay.usage);
    expect(rep?.tps).toBeCloseTo(134 / 1.991, 4);
    expect(rep?.tpsEstimated).toBe(true);
    expect("ttftMs" in rep!).toBe(false);

    // Streamed request with overlapping approvals [2000,6000] and [3000,7000] -> union 5000ms.
    const live = new Transcript({ sessionId: "s-approval-overlap" });
    live.handle(at(1000, requestBegin()));
    live.handle(
      at(
        1500,
        partialToolCall({
          eventType: "delta",
          toolCallId: "tc-a",
          name: "exec_command",
          arguments: '{"cmd":"a"}',
        }),
      ),
    );
    live.handle(
      at(2000, toolCall({ toolCallId: "tc-a", name: "exec_command", arguments: '{"cmd":"a"}' })),
    );
    live.handle(
      at(3000, toolCall({ toolCallId: "tc-b", name: "exec_command", arguments: '{"cmd":"b"}' })),
    );
    live.handle(at(6000, approvalDecision("allow", "tc-a")));
    live.handle(at(7000, approvalDecision("allow", "tc-b")));
    live.handle(
      at(
        7490,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
        ),
      ),
    );
    live.handle(at(7500, requestEnd("completed")));

    const ov = projectUsage(live.usage);
    // Decode span [1500, 7500] = 6000ms - union wait 5000ms = 1000ms -> 100 tok/s exact.
    expect(ov?.ttftMs).toBe(500);
    expect(ov?.tps).toBeCloseTo(100, 6);
    expect(ov?.tpsEstimated).toBe(false);
  });

  it("suppresses live speed during pending approvals and omits TPS when approval timing is uncertain", () => {
    const t = new Transcript({ sessionId: "s-approval-pending" });

    // Pending approval suppresses live TPS even after sufficient delta time/bytes.
    t.handle(at(1000, requestBegin()));
    t.handle(at(1200, partialText("delta", "planning a command to execute here")));
    t.handle(at(1600, partialText("delta", "with enough bytes for live speed")));
    expect(projectUsage(t.usage)?.tpsEstimated).toBe(true);

    const pendingCall = at(
      1700,
      toolCall({ toolCallId: "tc-p", name: "exec_command", arguments: '{"cmd":"pwd"}' }),
    );
    t.onApprovalRequest({ type: "approval_request", toolCall: pendingCall });
    expect("tps" in projectUsage(t.usage)!).toBe(false);

    // Completing with unresolved approval must omit TPS rather than count the wait.
    t.handle(
      at(
        9700,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
        ),
      ),
    );
    t.handle(at(9700, requestEnd("completed")));
    expect("tps" in projectUsage(t.usage)!).toBe(false);

    // Unmatched approval_decision from another call or inverted approval timestamps omit TPS.
    t.handle(at(10_000, requestBegin()));
    t.handle(at(10_200, partialText("delta", "next request")));
    t.handle(at(11_000, approvalDecision("allow", "tc-p")));
    t.handle(
      at(
        11_200,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
          { cache_read: 200, cache_write: 200, output: 200, total: 600 },
        ),
      ),
    );
    t.handle(at(11_200, requestEnd("completed")));
    expect("tps" in projectUsage(t.usage)!).toBe(false);

    t.handle(at(12_000, requestBegin()));
    t.handle(at(12_500, toolCall({ toolCallId: "tc-bad", name: "exec_command", arguments: "{}" })));
    t.handle(at(12_200, approvalDecision("allow", "tc-bad")));
    t.handle(
      at(
        13_000,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
          { cache_read: 300, cache_write: 300, output: 300, total: 900 },
        ),
      ),
    );
    t.handle(at(13_000, requestEnd("completed")));
    expect("tps" in projectUsage(t.usage)!).toBe(false);
    expect("speedTrend" in projectUsage(t.usage)!).toBe(false);
  });

  it("keeps whole-request estimates out of live decode stats and omits stale TTFT on untimed active requests", () => {
    const t = new Transcript({ sessionId: "s-est-single" });

    // 1. Live exact completion seeds decode trend/quantiles at 100 tok/s, TTFT 200ms.
    t.handle(at(1000, requestBegin()));
    t.handle(at(1200, partialText("delta", "exact stream")));
    t.handle(
      at(
        2150,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
          { cache_read: 100, cache_write: 100, output: 100, total: 300 },
        ),
      ),
    );
    t.handle(at(2200, requestEnd("completed")));

    // 2. Active request with missing begin timestamp emits live TPS without previous request's stale TTFT.
    t.handle({ ...requestBegin(), timestamp: "invalid" });
    t.handle(at(3000, partialText("delta", "live without valid begin")));
    t.handle(at(3500, partialText("delta", "more streaming bytes here")));
    const untimedLive = projectUsage(t.usage);
    expect(untimedLive?.tpsEstimated).toBe(true);
    expect("ttftMs" in untimedLive!).toBe(false);
    t.handle(at(3600, requestEnd("fatal")));

    // 3. Whole-request estimated completion updates single TPS only without joining trend/mean/p10/p95.
    t.handle(at(4000, requestBegin()));
    t.handle(
      at(
        6000,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 40, total: 240 },
          { cache_read: 200, cache_write: 200, output: 140, total: 540 },
        ),
      ),
    );
    t.handle(at(6000, requestEnd("completed")));

    const afterEst = projectUsage(t.usage);
    expect(afterEst?.tps).toBeCloseTo(20, 6);
    expect(afterEst?.tpsEstimated).toBe(true);
    expect("ttftMs" in afterEst!).toBe(false);
    expect(afterEst?.speedTrend).toEqual([100]);
    expect(afterEst?.tpsMean).toBeCloseTo(100, 6);
    expect(afterEst?.tpsP10).toBeCloseTo(100, 6);
    expect(afterEst?.tpsP95).toBeCloseTo(100, 6);
  });

  it("clears speed stats on model or provider changes without clearing tokens or resetting on same model", () => {
    const t = new Transcript({ sessionId: "s-model-switch" });
    const meta = (provider: string, model_id: string) =>
      sessionMeta({
        session_id: "s-model-switch",
        provider,
        model_id,
        model_context_window: 100_000,
        system_prompt: "sys",
        agent_state: "/a",
        workspace: "/w",
        source: "cli",
      });

    let totalOut = 0;
    const runReq = (startMs: number, output: number) => {
      totalOut += output;
      t.handle(at(startMs, requestBegin()));
      t.handle(at(startMs + 200, partialText("delta", "hello")));
      t.handle(
        at(
          startMs + 1150,
          usageEvent(
            { cache_read: 100, cache_write: 100, output, total: 200 + output },
            { cache_read: 100, cache_write: 100, output: totalOut, total: 200 + totalOut },
          ),
        ),
      );
      t.handle(at(startMs + 1200, requestEnd("completed")));
    };

    t.handle(at(0, meta("openai", "gpt-5")));
    runReq(1000, 100);
    expect(projectUsage(t.usage)?.speedTrend).toEqual([100]);

    // Repeating session_meta or session_update for the same provider + model keeps speed stats.
    t.handle(at(3000, meta("openai", "gpt-5")));
    t.handle(at(3100, sessionUpdate({ provider: "openai", model_id: "gpt-5" })));
    expect(projectUsage(t.usage)?.speedTrend).toEqual([100]);
    expect(projectUsage(t.usage)?.tps).toBeCloseTo(100, 6);

    // Switching model via session_update clears speed stats while keeping cumulative tokens.
    t.handle(at(4000, sessionUpdate({ provider: "anthropic", model_id: "claude-sonnet" })));
    let u = projectUsage(t.usage);
    expect("tps" in u!).toBe(false);
    expect("ttftMs" in u!).toBe(false);
    expect("speedTrend" in u!).toBe(false);
    expect(u?.outputTokens).toBe(100);
    expect(u?.totalTokens).toBe(300);

    // Matching session_meta after session_update does not reset samples collected on the switched model.
    runReq(5000, 60);
    t.handle(at(7000, meta("anthropic", "claude-sonnet")));
    expect(projectUsage(t.usage)?.speedTrend).toEqual([60]);

    // Changing only provider via session_meta clears speed stats while preserving cumulative tokens.
    t.handle(at(8000, meta("openrouter", "claude-sonnet")));
    u = projectUsage(t.usage);
    expect("tps" in u!).toBe(false);
    expect("speedTrend" in u!).toBe(false);
    expect(u?.outputTokens).toBe(160);
    expect(u?.totalTokens).toBe(360);

    // Switching model via session_meta also resets speed stats without clearing tokens.
    runReq(9000, 80);
    expect(projectUsage(t.usage)?.speedTrend).toEqual([80]);
    t.handle(at(11_000, meta("openrouter", "claude-opus")));
    u = projectUsage(t.usage);
    expect("tps" in u!).toBe(false);
    expect("speedTrend" in u!).toBe(false);
    expect(u?.outputTokens).toBe(240);
    expect(u?.totalTokens).toBe(440);
  });

  it("never fabricates ctx0% for subagent-only or pre-main compaction usage and preserves last known main ctx while subagents run", () => {
    const copy = getScreenCopy("en");
    const theme = createScreenTheme(false);

    // 1. Subagent-only usage with a known context window must omit contextTokens & contextPercent -> footer renders `ctx—`.
    const subOnly = new Transcript({ sessionId: "s-sub-ctx-guard" });
    subOnly.setContextWindow(1_000_000);
    subOnly.handle(
      at(
        1000,
        withOrigin(
          usageEvent(
            { cache_read: 400, cache_write: 100, output: 80, total: 580 },
            { cache_read: 400, cache_write: 100, output: 80, total: 580 },
          ),
          "sub-1",
        ),
      ),
    );
    const subUsage = projectUsage(subOnly.usage);
    expect(subUsage?.totalTokens).toBe(580);
    expect("contextTokens" in subUsage!).toBe(false);
    expect("contextPercent" in subUsage!).toBe(false);
    const subRow3 = new FooterBar(
      { agent: "default", model: "claude-opus-4", usage: subUsage },
      theme,
      copy,
      () => 24,
    ).render(160)[2]!;
    expect(subRow3).toContain("ctx—");
    expect(subRow3).not.toContain("ctx0%");

    // 2. Pre-main-context compaction with a known context window must not fabricate ctx0% or contextStale.
    const compOnly = new Transcript({ sessionId: "s-comp-ctx-guard" });
    compOnly.setContextWindow(200_000);
    compOnly.handle(
      at(1000, compactionBegin({ reason: "manual", mode: "summarize", context: 0, turns: 0 })),
    );
    compOnly.handle(
      at(
        1500,
        usageEvent(
          { cache_read: 0, cache_write: 500, output: 50, total: 550 },
          { cache_read: 0, cache_write: 500, output: 50, total: 550 },
        ),
      ),
    );
    compOnly.handle(
      at(2000, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" })),
    );
    const compUsage = projectUsage(compOnly.usage);
    expect("contextTokens" in compUsage!).toBe(false);
    expect("contextPercent" in compUsage!).toBe(false);
    expect("contextStale" in compUsage!).toBe(false);

    // 3. After a main normal request establishes ctx, subsequent subagent activity preserves that exact main ctx.
    const mainAndSub = new Transcript({ sessionId: "s-main-then-sub" });
    mainAndSub.setContextWindow(1_000_000);
    mainAndSub.handle(at(1000, requestBegin()));
    mainAndSub.handle(
      at(
        2000,
        usageEvent(
          { cache_read: 60_000, cache_write: 6_000, output: 600, total: 66_600 },
          { cache_read: 60_000, cache_write: 6_000, output: 600, total: 66_600 },
        ),
      ),
    );
    mainAndSub.handle(at(2000, requestEnd("completed")));
    mainAndSub.handle(
      at(
        3000,
        withOrigin(
          usageEvent(
            { cache_read: 100_000, cache_write: 50_000, output: 2000, total: 152_000 },
            { cache_read: 100_000, cache_write: 50_000, output: 2000, total: 152_000 },
          ),
          "sub-2",
        ),
      ),
    );
    const preserved = projectUsage(mainAndSub.usage);
    expect(preserved?.contextTokens).toBe(66_600);
    expect(preserved?.contextPercent).toBe(7);
    const preservedRow3 = new FooterBar(
      { agent: "default", model: "claude-opus-4", usage: preserved },
      theme,
      copy,
      () => 24,
    ).render(160)[2]!;
    expect(preservedRow3).toContain("ctx66.6k/1M 7%");

    // 4. Genuine zero reported by a non-compaction main request is retained and distinct from `ctx—`.
    const trueZero = new Transcript({ sessionId: "s-true-zero" });
    trueZero.setContextWindow(1_000_000);
    trueZero.handle(at(1000, requestBegin()));
    trueZero.handle(
      at(
        1500,
        usageEvent(
          { cache_read: 0, cache_write: 0, output: 0, total: 0 },
          { cache_read: 0, cache_write: 0, output: 0, total: 0 },
        ),
      ),
    );
    trueZero.handle(at(1500, requestEnd("completed")));
    const zeroUsage = projectUsage(trueZero.usage);
    expect(zeroUsage?.contextTokens).toBe(0);
    expect(zeroUsage?.contextPercent).toBe(0);
    const zeroRow3 = new FooterBar(
      { agent: "default", model: "claude-opus-4", usage: zeroUsage },
      theme,
      copy,
      () => 24,
    ).render(160)[2]!;
    expect(zeroRow3).toContain("ctx0/1M 0%");
    expect(zeroRow3).not.toContain("ctx—");
  });

  it("renders live ~tok/s vs settled tok/s and gates p10/p95 behind 20 real measured decode samples end-to-end", () => {
    const t = new Transcript({ sessionId: "s-e2e-n20" });
    t.setContextWindow(1_000_000);
    const copy = getScreenCopy("en");
    const theme = createScreenTheme(false);
    const renderRow3 = () =>
      new FooterBar(
        { agent: "default", model: "claude-opus-4", usage: projectUsage(t.usage) },
        theme,
        copy,
        () => 24,
      ).render(160)[2]!;

    // Replay-only request (whole-request estimate) must never count toward the real n20 sample window.
    t.handle(at(1000, requestBegin()));
    t.handle(
      at(
        2000,
        usageEvent(
          { cache_read: 100, cache_write: 100, output: 50, total: 250 },
          { cache_read: 100, cache_write: 100, output: 50, total: 250 },
        ),
      ),
    );
    t.handle(at(2000, requestEnd("completed")));
    const replaySettled = renderRow3();
    expect(replaySettled).toContain("last ~50/s");
    expect(replaySettled).not.toContain("TTFT");
    expect(replaySettled).not.toContain("μ");
    expect(replaySettled).not.toContain("n1");

    // Complete 19 real streamed requests -> shows μ and n19, keeps p10/p95 hidden.
    let cursor = 5000;
    let totalOut = 50;
    for (let i = 1; i <= 19; i += 1) {
      const speed = 100 + i * 10;
      totalOut += speed;
      t.handle(at(cursor, requestBegin()));
      t.handle(at(cursor + 200, partialText("delta", "first chunk")));
      t.handle(
        at(
          cursor + 1150,
          usageEvent(
            { cache_read: 500, cache_write: 500, output: speed, total: 1000 + speed },
            {
              cache_read: 500 * i,
              cache_write: 500 * i,
              output: totalOut,
              total: 1000 * i + totalOut,
            },
          ),
        ),
      );
      t.handle(at(cursor + 1200, requestEnd("completed")));
      cursor += 3000;
    }

    const at19 = renderRow3();
    expect(at19).toContain("last 290/s");
    expect(at19).not.toContain("last ~290/s");
    expect(at19).toContain("TTFT 200ms");
    expect(at19).toContain("μ200");
    expect(at19).toContain("n19");
    expect(at19).not.toContain("p10");
    expect(at19).not.toContain("p95");

    // Start request 20 live: before first delta -> live speed/TTFT cleared; while streaming -> live `~tok/s`, still n19.
    t.handle(at(cursor, requestBegin()));
    const waitingLive = renderRow3();
    expect(waitingLive).not.toContain("tok/s");
    expect(waitingLive).not.toContain("last 290/s");
    expect(waitingLive).not.toContain("TTFT");
    expect(waitingLive).toContain("μ200");
    expect(waitingLive).toContain("n19");
    expect(waitingLive).not.toContain("p10");

    t.handle(at(cursor + 250, partialText("delta", "live start")));
    t.handle(at(cursor + 750, partialText("delta", "more live streaming bytes for rate estimate")));
    const activeLive = renderRow3();
    expect(activeLive).toMatch(/~\d+(?:\.\d+)? tok\/s/);
    expect(activeLive).not.toContain("last ~");
    expect(activeLive).toContain("TTFT 250ms");
    expect(activeLive).toContain("μ200");
    expect(activeLive).toContain("n19");
    expect(activeLive).not.toContain("p10");

    // Settle request 20 -> exact settled `last 300/s` (no `~`) and unlocks p10, p95, and n20.
    totalOut += 300;
    t.handle(
      at(
        cursor + 1200,
        usageEvent(
          { cache_read: 900, cache_write: 100, output: 300, total: 1300 },
          { cache_read: 10_400, cache_write: 9_600, output: totalOut, total: 20_000 + totalOut },
        ),
      ),
    );
    t.handle(at(cursor + 1250, requestEnd("completed")));

    const at20 = renderRow3();
    expect(at20).toContain("last 300/s");
    expect(at20).not.toContain("last ~300/s");
    expect(at20).toContain("TTFT 250ms");
    expect(at20).toContain("last CH 90%");
    expect(at20).toContain("μ205");
    expect(at20).toContain("p10");
    expect(at20).toContain("p95");
    expect(at20).toContain("n20");

    const at20Zh = new FooterBar(
      { agent: "default", model: "claude-opus-4", usage: projectUsage(t.usage) },
      theme,
      getScreenCopy("zh"),
      () => 24,
    ).render(160)[2]!;
    expect(at20Zh).toContain("上次 CH 90%");
    expect(at20Zh).toContain("上次 300/s");
  });
});
