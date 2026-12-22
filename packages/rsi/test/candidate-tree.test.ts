/**
 * The candidate tree (src/candidate-tree.ts).
 *
 * - Given a root, When children are committed, Then versions are monotonic; When a version
 *   is rejected or rolled back, Then its number is never handed out again.
 * - Given a chain, When lineage is asked, Then it reads root-first; When the current version
 *   is rejected, Then current falls back to the nearest gate-approved ancestor, and a retreat
 *   with nowhere to fall back to raises before any mutation.
 * - Given a candidate the gate never approved, When rollback is asked, Then it is refused
 *   even with a complete evaluation attached; only the root and approved versions roll back,
 *   and no public method promotes a version to current.
 * - Given evaluations attached, When best is asked, Then the highest complete committed
 *   score wins, ties go to the older version, and rejected versions never win.
 * - Given a persisted tree, When restored, Then versions, current, approvals and evaluations
 *   survive and a stale next_version is raised above every born version.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree, evaluate, update } from "../src/index.js";
import type { Candidate, EvaluationRecord, Runtime } from "../src/index.js";
import { syntheticBenchmark, syntheticEvaluator, syntheticRollout } from "./synthetic.js";

const runtime: Runtime = { provider: "custom", model_id: "claude-4-8" };

function record(version: number, score: number | null): EvaluationRecord {
  return {
    evaluation_id: score === null ? null : "e".repeat(64),
    benchmark_id: "b",
    benchmark_content_sha256: "b".repeat(64),
    agent_state_version: `v${version}`,
    agent_state_sha256: "s".repeat(64),
    bundle_sha256: "absent",
    runs_per_case: 2,
    metrics:
      score === null
        ? null
        : { score, cost_usd: 0, duration_ms: 0, tokens: { input: 0, output: 0 } },
    per_case: [],
    failure_code: score === null ? "evaluation_failed" : null,
    failed_runs: [],
  };
}

async function evaluateCandidate(
  tree: CandidateTree,
  candidate: Candidate,
): Promise<EvaluationRecord> {
  return evaluate({
    benchmark: syntheticBenchmark,
    candidate,
    rollout: syntheticRollout(),
    evaluator: syntheticEvaluator(),
    runs_per_case: 2,
  });
}

/** The only promotion path: a real gate approval over the synthetic harness. */
async function gateApprove(
  tree: CandidateTree,
  parentVersion: number,
  content: string,
): Promise<number> {
  const baseline = await evaluateCandidate(tree, tree.get(parentVersion));
  const candidate = tree.commit(parentVersion, { "AGENTS.md": content });
  const challenger = await evaluateCandidate(tree, candidate);
  tree.attachEvaluation(challenger);
  const result = await update({
    tree,
    benchmark: syntheticBenchmark,
    baseline,
    challenger,
    runtime,
  });
  if (!result.approved) throw new Error(`gate refused: ${result.reasons.join(", ")}`);
  return candidate.version;
}

describe("versions", () => {
  it("never reuses a version after rejection or rollback", () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const v2 = tree.commit(1, { "AGENTS.md": "two" });
    const v3 = tree.commit(1, { "AGENTS.md": "three" });
    expect([v2.version, v3.version]).toEqual([2, 3]);
    tree.reject(2, "gate failed");
    tree.rollbackTo(1);
    const v4 = tree.commit(1, { "AGENTS.md": "four" });
    expect(v4.version).toBe(4);
    expect(tree.get(2).status).toBe("rejected");
    expect(tree.get(2).reject_reason).toBe("gate failed");
  });

  it("refuses unknown parents and rollback to a rejected version", () => {
    const tree = new CandidateTree({});
    expect(() => tree.commit(9, {})).toThrow(/unknown version/);
    const v2 = tree.commit(1, {});
    tree.reject(v2.version, "no");
    expect(() => tree.rollbackTo(2)).toThrow(/rejected/);
  });

  it("falls back to the parent when the current version is rejected", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const v2 = await gateApprove(tree, 1, "RSI-GOOD-A RSI-GOOD-B");
    tree.reject(v2, "no");
    expect(tree.current().version).toBe(1);
    expect(() => tree.reject(1, "no")).toThrow(/root/);
    expect(tree.get(v2).parent_version).toBe(1);
  });

  it("never rejects the root even after another version is current", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const v2 = await gateApprove(tree, 1, "RSI-GOOD-A RSI-GOOD-B");
    expect(tree.current().version).toBe(v2);
    expect(() => tree.reject(1, "retire")).toThrow(/root/);
    expect(tree.get(1).status).toBe("committed");
    expect(tree.get(1).reject_reason).toBeNull();
    expect(tree.current().version).toBe(v2);
    tree.reject(v2, "withdraw");
    expect(tree.current().version).toBe(1);
    expect(tree.get(v2).status).toBe("rejected");
  });

  it("validates the retreat before mutating when the root is rejected", () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    expect(() => tree.reject(1, "no")).toThrow(/root/);
    expect(tree.get(1).status).toBe("committed");
    expect(tree.get(1).reject_reason).toBeNull();
    expect(tree.current().version).toBe(1);
  });

  it("falls back past never-approved ancestors to the nearest approved version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const v2 = tree.commit(1, { "AGENTS.md": "RSI-OK" });
    const v3 = await gateApprove(tree, v2.version, "RSI-GOOD-A RSI-GOOD-B");
    expect(tree.current().version).toBe(v3);
    tree.reject(v3, "no");
    expect(tree.current().version).toBe(1);
  });

  it("falls back past rejected ancestors to the nearest approved version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const v2 = await gateApprove(tree, 1, "RSI-GOOD-A RSI-OK");
    const v3 = await gateApprove(tree, v2, "RSI-GOOD-A RSI-GOOD-B");
    tree.reject(v2, "superseded");
    tree.reject(v3, "no");
    expect(tree.current().version).toBe(1);
  });

  it("refuses rollback to a candidate the gate never approved, even fully evaluated", () => {
    const tree = new CandidateTree({});
    tree.commit(1, {});
    expect((tree as unknown as Record<string, unknown>).promote).toBeUndefined();
    expect(() => tree.rollbackTo(2)).toThrow(/never approved/);
    expect(tree.current().version).toBe(1);
    tree.attachEvaluation(record(2, 60));
    expect(() => tree.rollbackTo(2)).toThrow(/never approved/);
    expect(tree.current().version).toBe(1);
  });

  it("rolls back to the root and to gate-approved versions only", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const v2 = await gateApprove(tree, 1, "RSI-GOOD-A RSI-GOOD-B");
    tree.rollbackTo(1);
    expect(tree.current().version).toBe(1);
    tree.rollbackTo(v2);
    expect(tree.current().version).toBe(v2);
    const v3 = tree.commit(v2, { "AGENTS.md": "RSI-OK" });
    tree.attachEvaluation(record(3, 90));
    expect(() => tree.rollbackTo(v3.version)).toThrow(/never approved/);
    expect(tree.current().version).toBe(v2);
  });
});

describe("lineage and best", () => {
  it("reads lineage root-first and picks the best complete committed score", () => {
    const tree = new CandidateTree({});
    const v2 = tree.commit(1, {});
    const v3 = tree.commit(2, {});
    expect(tree.lineage(3).map((c) => c.version)).toEqual([1, 2, 3]);
    expect(tree.best()).toBeNull();
    tree.attachEvaluation(record(1, 40));
    tree.attachEvaluation(record(2, 90));
    tree.attachEvaluation(record(3, null));
    expect(tree.best()?.version).toBe(2);
    tree.attachEvaluation(record(3, 90));
    expect(tree.best()?.version).toBe(2);
    tree.reject(2, "superseded");
    expect(tree.best()?.version).toBe(3);
    expect(v3.agent_state_version).toBe("v3");
  });

  it("refuses an evaluation for a version it does not hold", () => {
    const tree = new CandidateTree({});
    expect(() => tree.attachEvaluation(record(9, 10))).toThrow(/unknown version/);
  });
});

describe("persistence", () => {
  it("round-trips versions, current, approvals and evaluations, and raises a stale next_version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    await gateApprove(tree, 1, "RSI-GOOD-A RSI-GOOD-B");
    const restored = CandidateTree.fromJSON(JSON.parse(JSON.stringify(tree.toJSON())));
    expect(restored.current().version).toBe(2);
    expect(restored.evaluationOf(2)?.metrics?.score).toBe(100);
    restored.rollbackTo(1);
    restored.rollbackTo(2);
    expect(restored.commit(2, {}).version).toBe(3);
    const v3 = restored.commit(2, {});
    restored.attachEvaluation(record(3, 90));
    expect(() => restored.rollbackTo(v3.version)).toThrow(/never approved/);

    const stale = tree.toJSON();
    stale.next_version = 1;
    const guarded = CandidateTree.fromJSON(stale);
    expect(guarded.commit(1, {}).version).toBe(3);

    const unapproved = tree.toJSON();
    unapproved.effective_versions = [1];
    expect(() => CandidateTree.fromJSON(unapproved)).toThrow(/never approved/);
  });
});
