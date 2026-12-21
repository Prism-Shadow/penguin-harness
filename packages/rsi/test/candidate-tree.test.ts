/**
 * The candidate tree (src/candidate-tree.ts).
 *
 * - Given a root, When children are committed, Then versions are monotonic; When a version
 *   is rejected or rolled back, Then its number is never handed out again.
 * - Given a chain, When lineage is asked, Then it reads root-first; When the current version
 *   is rejected, Then current falls back to its parent.
 * - Given a committed but unevaluated (or void-evaluated) candidate, When rollback is asked,
 *   Then it is refused and current stays put; only the root or a complete evaluation rolls back.
 * - Given evaluations attached, When best is asked, Then the highest complete committed
 *   score wins, ties go to the older version, and rejected versions never win.
 * - Given a persisted tree, When restored, Then versions, current and evaluations survive
 *   and a stale next_version is raised above every born version.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree } from "../src/index.js";
import type { EvaluationRecord } from "../src/index.js";

function record(version: number, score: number | null): EvaluationRecord {
  return {
    evaluation_id: score === null ? null : "e".repeat(64),
    benchmark_id: "b",
    benchmark_content_sha256: "b".repeat(64),
    agent_state_version: `v${version}`,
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

  it("falls back to the parent when the current version is rejected", () => {
    const tree = new CandidateTree({});
    const v2 = tree.commit(1, {});
    tree.attachEvaluation(record(2, 50));
    tree.rollbackTo(2);
    tree.reject(2, "no");
    expect(tree.current().version).toBe(1);
    expect(() => tree.reject(1, "no")).toThrow(/root/);
    expect(v2.parent_version).toBe(1);
  });

  it("refuses to activate a candidate that never passed evaluation", () => {
    const tree = new CandidateTree({});
    tree.commit(1, {});
    expect(() => tree.rollbackTo(2)).toThrow(/complete evaluation/);
    expect(tree.current().version).toBe(1);
    tree.attachEvaluation(record(2, null));
    expect(() => tree.rollbackTo(2)).toThrow(/complete evaluation/);
    expect(tree.current().version).toBe(1);
    tree.attachEvaluation(record(2, 60));
    tree.rollbackTo(2);
    expect(tree.current().version).toBe(2);
    tree.rollbackTo(1);
    expect(tree.current().version).toBe(1);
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
  it("round-trips versions, current and evaluations, and raises a stale next_version", () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    tree.commit(1, { "AGENTS.md": "two" });
    tree.attachEvaluation(record(2, 75));
    tree.rollbackTo(2);
    const restored = CandidateTree.fromJSON(JSON.parse(JSON.stringify(tree.toJSON())));
    expect(restored.current().version).toBe(2);
    expect(restored.evaluationOf(2)?.metrics?.score).toBe(75);
    expect(restored.commit(2, {}).version).toBe(3);

    const stale = tree.toJSON();
    stale.next_version = 1;
    const guarded = CandidateTree.fromJSON(stale);
    expect(guarded.commit(1, {}).version).toBe(3);
  });
});
