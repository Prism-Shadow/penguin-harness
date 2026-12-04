/**
 * Unit tests for `rsi-api-replay.ts`:
 * - Step-by-step `foldRsiScenario(steps, count)` across `verified_push`, `partial_gaps`, and
 *   `conflict_rollback`.
 * - Verifies initial empty state, intermediate assembled states, and exact final receipts.
 * - Verifies `rsiStepDelays` bounds and `rsiStepLine` formatting.
 */
import { describe, expect, it } from "vitest";
import { RSI_SCENARIOS } from "../src/lib/rsi-api-demo";
import {
  FIRST_RSI_STEP_MS,
  foldRsiScenario,
  MAX_RSI_STEP_MS,
  MIN_RSI_STEP_MS,
  rsiStepDelays,
  rsiStepLine,
} from "../src/lib/rsi-api-replay";

const scenarioById = (id: "verified_push" | "partial_gaps" | "conflict_rollback") =>
  RSI_SCENARIOS.find((s) => s.id === id)!;

describe("foldRsiScenario", () => {
  it("returns clean empty state at count 0", () => {
    const scenario = scenarioById("verified_push");
    const state = foldRsiScenario(scenario.steps, 0, scenario.id);
    expect(state).toEqual({
      scenarioId: "verified_push",
      stepCount: 0,
      totalSteps: scenario.steps.length,
      done: false,
      lastStatus: null,
      source: null,
      visibility: null,
      omittedFields: [],
      gaps: [],
      activeSkills: null,
      skillEvidence: [],
      sync: null,
      proof: null,
      conflict: null,
      receipt: null,
    });
  });

  it("folds verified_push progressively through discovery, trace, pull, 8-step proof, and push", () => {
    const scenario = scenarioById("verified_push");

    const s1 = foldRsiScenario(scenario.steps, 1, scenario.id);
    expect(s1.done).toBe(false);
    expect(s1.source).toEqual({
      sourceId: "codex-dev-laptop",
      harnessType: "codex",
      accessLevel: "white_box",
      connectionModes: ["push", "pull"],
      sourceReplay: true,
    });
    expect(s1.visibility?.messages).toBe("available");

    const s2 = foldRsiScenario(scenario.steps, 2, scenario.id);
    expect(s2.sync).toMatchObject({ state: "synced", storedRevision: 12 });
    expect(s2.gaps).toEqual([]);
    expect(s2.activeSkills).toEqual(["review-helper"]);

    const s3 = foldRsiScenario(scenario.steps, 3, scenario.id);
    expect(s3.receipt).toMatchObject({
      skillName: "review-helper",
      v0Hash: "dc13b8f4",
      backupId: null,
    });

    const s4 = foldRsiScenario(scenario.steps, 4, scenario.id);
    expect(s4.lastStatus).toBe("PASS");
    expect(s4.proof).toMatchObject({
      benchmarkId: "code-review-basic",
      stepsPassed: 8,
      stepsTotal: 8,
      baselineScore: 62.5,
      candidateScore: 81.0,
      deltaScore: 18.5,
      regressionsCount: 0,
      gatePolicy: "score_strict",
      gateDecision: "approved",
    });

    const s5 = foldRsiScenario(scenario.steps, scenario.steps.length, scenario.id);
    expect(s5.done).toBe(true);
    expect(s5.lastStatus).toBe(200);
    expect(s5.receipt).toMatchObject({
      skillName: "review-helper",
      v0Hash: "dc13b8f4",
      v1Hash: "47699a76",
      backupId: "bk_20261127_01",
      trustState: "active",
      stagingAtomicApplied: true,
    });
  });

  it("folds partial_gaps keeping sync.pending separated from content gaps", () => {
    const scenario = scenarioById("partial_gaps");
    const final = foldRsiScenario(scenario.steps, scenario.steps.length, scenario.id);
    expect(final.done).toBe(true);
    expect(final.source).toMatchObject({
      sourceId: "claude-workstation",
      harnessType: "claude_code",
      accessLevel: "gray_box",
      sourceReplay: false,
    });
    expect(final.visibility).toEqual({
      messages: "available",
      tool_calls: "available",
      skill_usage: "partial",
      subagents: "unavailable",
      raw_log: "unknown",
    });
    expect(final.omittedFields).toEqual(["child_sessions", "raw_path"]);
    expect(final.gaps).toHaveLength(3);
    expect(final.sync).toEqual({
      state: "pending",
      storedRevision: 7,
      pendingCount: 3,
      bufferBytes: 24576,
      hookStatus: "pending_trust",
      trustStatus: "modified",
      actionRequired: "trust_hook",
    });
  });

  it("folds conflict_rollback through 409 lock mismatch, refresh pull, push, and atomic rollback", () => {
    const scenario = scenarioById("conflict_rollback");

    const s1 = foldRsiScenario(scenario.steps, 1, scenario.id);
    expect(s1.lastStatus).toBe(409);
    expect(s1.conflict).toEqual({
      code: "skill_conflict_detected",
      expectedBaseHash: "dc13b8f4",
      actualCurrentHash: "e47a19c2",
      recovery: "manual_merge",
      resolvedByPullHash: null,
    });

    const s2 = foldRsiScenario(scenario.steps, 2, scenario.id);
    expect(s2.conflict?.resolvedByPullHash).toBe("e47a19c2");
    expect(s2.receipt?.v0Hash).toBe("e47a19c2");

    const s3 = foldRsiScenario(scenario.steps, 3, scenario.id);
    expect(s3.receipt).toMatchObject({
      backupId: "bk_20261127_02",
      trustState: "active",
      stagingAtomicApplied: true,
    });

    const s4 = foldRsiScenario(scenario.steps, scenario.steps.length, scenario.id);
    expect(s4.done).toBe(true);
    expect(s4.receipt).toMatchObject({
      backupId: "bk_20261127_02",
      restored: ["review-helper"],
      alreadyRestored: false,
    });
  });
});

describe("rsiStepDelays and rsiStepLine", () => {
  it("clamps replay delays within configured bounds", () => {
    for (const scenario of RSI_SCENARIOS) {
      const delays = rsiStepDelays(scenario.steps);
      expect(delays).toHaveLength(scenario.steps.length);
      expect(delays[0]).toBe(FIRST_RSI_STEP_MS);
      for (const delay of delays.slice(1)) {
        expect(delay).toBeGreaterThanOrEqual(MIN_RSI_STEP_MS);
        expect(delay).toBeLessThanOrEqual(MAX_RSI_STEP_MS);
      }
    }
  });

  it("formats wire lines with domain family or error tone", () => {
    const conflict = scenarioById("conflict_rollback");
    const lines = conflict.steps.map((step, i) => rsiStepLine(step, i));
    expect(lines[0]).toMatchObject({
      family: "error",
      methodLabel: "POST",
      route: "/v1/skills/push",
      statusLabel: "409",
      isError: true,
      summary: "skill_conflict_detected",
    });
    expect(lines[3]).toMatchObject({
      family: "skills",
      methodLabel: "POST",
      route: "/v1/skills/rollback",
      statusLabel: "200",
      isError: false,
    });

    const verified = scenarioById("verified_push");
    const proofLine = rsiStepLine(verified.steps[3]!, 3);
    expect(proofLine).toMatchObject({
      family: "skills",
      methodLabel: "GATE",
      statusLabel: "PASS",
      isError: false,
    });
  });
});
