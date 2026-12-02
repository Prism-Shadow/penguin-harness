/**
 * Compaction pipeline configuration validation and compilation tests.
 *
 * Given raw `compaction` blocks from `system_config.yaml` (flat legacy configurations, all six
 * ordered pipeline strategies, and invalid shapes),
 * When `validateCompactionConfig` and `compileCompactionPipeline` evaluate them,
 * Then valid flat and `steps` configurations compile deterministically to normalized
 * `CompiledCompactionPipeline` specs (preserving absent-only fallbacks and stable digests), while
 * unknown keys, stage-order violations, duplicate steps, invalid numeric bounds, and contradictory
 * `mode` + `steps` pairings fail with `CompactionConfigError`.
 */
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  CompactionConfigError,
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  compileCompactionPipeline,
  validateCompactionConfig,
} from "../src/state/compaction-config.js";
import {
  DEFAULT_COMPACTION_PROMPT,
  DEFAULT_COMPACTION_REMINDER,
} from "../src/state/default-config.js";

describe("validateCompactionConfig and compileCompactionPipeline", () => {
  it("compiles all six reference YAML strategies into normalized ordered pipelines", () => {
    const strategy1 = parseYaml(`
max_consecutive_failures: 3
pre_turn:
  mask_observations:
    idle_minutes: 6
    min_savings_tokens: 20000
    keep_recent_calls: 8
steps:
  - summarize:
      strip_analysis: true
      max_rounds: 8
  - restore_state:
      recent_files:
        max_files: 5
        max_tokens_per_file: 5000
        max_total_tokens: 25000
      scratchpad_files: true
      running_background_tasks: true
  - handoff_fallback:
      mode: handoff_note
`);
    const c1 = compileCompactionPipeline(strategy1, { contextWindow: 400_000 });
    expect(c1.mode).toBe("summarize");
    expect(c1.preTurnMaskObservations).toMatchObject({
      idleMinutes: 6,
      minSavingsTokens: 20000,
      keepRecentCalls: 8,
    });
    expect(c1.steps.map((s) => s.kind)).toEqual(["summarize", "restore_state", "handoff_fallback"]);

    const strategy2 = parseYaml(`
post_turn_ratio: 0.85
steps:
  - keep_tail:
      max_tokens: 16000
  - summarize:
      strip_analysis: true
      overflow_trim_head: true
      max_rounds: 0
  - restore_state:
      recent_user_messages_tokens: 20000
      running_background_tasks: true
  - handoff_fallback:
      mode: handoff_note
`);
    const c2 = compileCompactionPipeline(strategy2, { contextWindow: 400_000 });
    expect(c2.postTurnRatio).toBe(0.85);
    expect(c2.steps.map((s) => s.kind)).toEqual([
      "keep_tail",
      "summarize",
      "restore_state",
      "handoff_fallback",
    ]);

    const strategy3 = parseYaml(`
steps:
  - keep_tail:
      max_tokens: 20000
  - summarize:
      strip_analysis: true
      max_rounds: 3
  - handoff_fallback:
      mode: handoff_note
`);
    const c3 = compileCompactionPipeline(strategy3, { contextWindow: 400_000 });
    expect(c3.steps.map((s) => s.kind)).toEqual(["keep_tail", "summarize", "handoff_fallback"]);

    const strategy4 = parseYaml(`
steps:
  - mask_observations:
      keep_recent_calls: 10
      dedupe_file_reads: true
      strip_images: true
  - keep_tail:
      max_tokens: 40000
  - restore_state:
      recent_files:
        max_files: 5
        max_tokens_per_file: 4000
        max_total_tokens: 20000
      scratchpad_files: true
      running_background_tasks: true
  - handoff_fallback:
      mode: handoff_note
`);
    const c4 = compileCompactionPipeline(strategy4, { contextWindow: 400_000 });
    expect(c4.mode).toBe("summarize");
    expect(c4.steps.map((s) => s.kind)).toEqual([
      "mask_observations",
      "keep_tail",
      "restore_state",
      "handoff_fallback",
    ]);

    const strategy5 = parseYaml(`
max_consecutive_failures: 3
max_rounds: 8
steps:
  - mask_observations:
      keep_recent_calls: 6
      dedupe_file_reads: true
  - keep_tail:
      turns: 6
      max_tokens: 16000
  - summarize:
      model:
        provider: aux-provider
        model_id: aux-checkpoint-mini
      strip_analysis: true
      prompt: |
        Compress the evicted history into a structured state checkpoint:
        [summary]
        ## Goal and invariants
        [/summary]
  - restore_state:
      scratchpad_files: true
      running_background_tasks: true
  - handoff_fallback:
      mode: handoff_note
`);
    const c5 = compileCompactionPipeline(strategy5, { contextWindow: 400_000 });
    const sum5 = c5.steps.find((s) => s.kind === "summarize");
    expect(sum5).toMatchObject({
      kind: "summarize",
      model: { provider: "aux-provider", modelId: "aux-checkpoint-mini" },
      // Top-level max_rounds applies only to in-band summarize; out-of-band defaults to 0.
      maxRounds: 0,
      stripAnalysis: true,
    });

    const strategy6 = parseYaml(`
post_turn_ratio: 0.90
steps:
  - handoff_fallback:
      mode: discard
`);
    const c6 = compileCompactionPipeline(strategy6, { contextWindow: 400_000 });
    expect(c6.mode).toBe("discard");
    expect(c6.postTurnRatio).toBe(0.9);
    expect(c6.steps).toEqual([{ kind: "handoff_fallback", mode: "discard" }]);
  });

  it("compiles flat configs equivalently to their default pipelines and preserves explicit 0 and empty strings", () => {
    const emptyFlat = compileCompactionPipeline(undefined, { contextWindow: 400_000 });
    const explicitDefaults = compileCompactionPipeline(
      {
        max_context_length: 256_000,
        max_session_turns: -1,
        mode: "summarize",
        prompt: DEFAULT_COMPACTION_PROMPT,
        max_rounds: 8,
        reminder: DEFAULT_COMPACTION_REMINDER,
        handoff_note: DEFAULT_COMPACTION_HANDOFF_NOTE,
      },
      { contextWindow: 400_000 },
    );
    expect(emptyFlat.configDigest).toBe(explicitDefaults.configDigest);
    expect(emptyFlat.steps.map((s) => s.kind)).toEqual(["summarize", "handoff_fallback"]);

    const flatDiscard = compileCompactionPipeline({ mode: "discard" }, { contextWindow: 400_000 });
    expect(flatDiscard.mode).toBe("discard");
    expect(flatDiscard.steps).toEqual([{ kind: "handoff_fallback", mode: "discard" }]);

    const zeroAndBlank = compileCompactionPipeline(
      {
        mode: "summarize",
        max_rounds: 0,
        reminder: "",
        handoff_note: "",
      },
      { contextWindow: 400_000 },
    );
    expect(zeroAndBlank.maxRounds).toBe(0);
    expect(zeroAndBlank.reminder).toBe("");
    expect(zeroAndBlank.handoffNote).toBe("");
  });

  it("appends handoff_fallback(handoff_note) implicitly and allows pre-seeded mode: summarize alongside non-discard steps", () => {
    const compiled = compileCompactionPipeline(
      {
        mode: "summarize",
        steps: [{ keep_tail: { turns: 3 } }, { mask_observations: { keep_recent_calls: 4 } }],
      },
      { contextWindow: 400_000 },
    );
    expect(compiled.steps.map((s) => s.kind)).toEqual([
      "keep_tail",
      "mask_observations",
      "handoff_fallback",
    ]);
  });

  it("rejects out-of-order stages, duplicate step types, non-sole discard, contradictory mode+steps, and invalid bounds", () => {
    const invalidCases: unknown[] = [
      // Unknown top-level key
      { unknown_knob: true },
      // Empty steps
      { steps: [] },
      // Multi-key step entry
      { steps: [{ keep_tail: { turns: 2 }, summarize: {} }] },
      // Duplicate step kind
      { steps: [{ keep_tail: { turns: 2 } }, { keep_tail: { max_tokens: 5000 } }] },
      // Stage 1 (`keep_tail`) after Stage 2 (`summarize`)
      { steps: [{ summarize: {} }, { keep_tail: { turns: 2 } }] },
      // Stage 1 (`mask_observations`) after Stage 3 (`restore_state`)
      { steps: [{ restore_state: { scratchpad_files: true } }, { mask_observations: {} }] },
      // Stage 4 (`handoff_fallback`) before Stage 2 (`summarize`)
      { steps: [{ handoff_fallback: { mode: "handoff_note" } }, { summarize: {} }] },
      // `discard` not sole step
      { steps: [{ keep_tail: { turns: 2 } }, { handoff_fallback: { mode: "discard" } }] },
      // Contradictory `mode: discard` + non-discard `steps`
      { mode: "discard", steps: [{ keep_tail: { turns: 2 } }] },
      // Contradictory `mode: summarize` + `discard` `steps`
      { mode: "summarize", steps: [{ handoff_fallback: { mode: "discard" } }] },
      // `keep_tail` missing both bounds or non-positive
      { steps: [{ keep_tail: {} }] },
      { steps: [{ keep_tail: { turns: 0, max_tokens: 1000 } }] },
      // `post_turn_ratio` outside [0.50, 1.0]
      { post_turn_ratio: 0.49 },
      { post_turn_ratio: 1.01 },
      // `max_consecutive_failures` < 1
      { max_consecutive_failures: 0 },
      // `pre_turn` missing mandatory guards or idle_minutes < 5
      { pre_turn: { mask_observations: { idle_minutes: 4, min_savings_tokens: 1000 } } },
      { pre_turn: { mask_observations: { idle_minutes: 6 } } },
      // `summarize.model` incomplete
      { steps: [{ summarize: { model: { provider: "aux-provider", model_id: "" } } }] },
      // Unknown nested key in restore_state
      { steps: [{ restore_state: { recent_files: { unknown_limit: 5 } } }] },
    ];

    for (const bad of invalidCases) {
      expect(validateCompactionConfig(bad)).toEqual(expect.any(String));
      expect(() => compileCompactionPipeline(bad as never, { contextWindow: 400_000 })).toThrow(
        CompactionConfigError,
      );
    }
  });
});
