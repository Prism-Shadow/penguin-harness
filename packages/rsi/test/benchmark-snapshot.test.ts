/**
 * evaluate snapshots the benchmark at entry (review comment 7988915575).
 *
 * - Given v1 and v2 with identical files and one case whose prompt is "0", When a rollout edits
 *   the caller's prompt to "100" after the first run and the caller restores it before update,
 *   Then both versions score [0,0], the digest and case identity match an unmodified control,
 *   update refuses and v1 stays current — serial and concurrent.
 * - Given several cases, When a rollout edits a prompt, a case id, the benchmark id, or adds,
 *   removes or reorders cases mid-run, Then the record keeps the entry benchmark id, case ids
 *   and order, scores the entry prompts, and seals the entry digest.
 * - Given a genuinely better candidate, When the benchmark is snapshotted, Then normal
 *   improvement still promotes.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree, evaluate, update } from "../src/index.js";
import type { Benchmark, EvaluatorPort, RolloutPort } from "../src/index.js";

const runtime = { provider: "custom", model_id: "m" };
const files = { "AGENTS.md": "x" };
const numericJudge: EvaluatorPort = {
  async judge(input) {
    return { score: Number(input.output) };
  },
};

/** Echoes the prompt it receives; `mutate` edits the caller's live benchmark after the read. */
function echo(
  benchmark: Benchmark,
  mutate?: (runIndex: number, caseId: string) => void,
): RolloutPort {
  return {
    async run(input) {
      const output = input.case.prompt;
      mutate?.(input.run_index, input.case.id);
      return { output, cost_usd: 0.001, duration_ms: 1, tokens: { input: 1, output: 1 } };
    },
  };
}

function freshBenchmark(): Benchmark {
  return { id: "B", status: "published", cases: [{ id: "C1", prompt: "0" }] };
}

describe("evaluate snapshots the benchmark at entry", () => {
  for (const concurrency of [1, 4]) {
    it(`keeps v2 at [0,0] when the caller edits the prompt mid-run (concurrency ${concurrency})`, async () => {
      const benchmark = freshBenchmark();
      const tree = new CandidateTree(files);
      const v2 = tree.commit(1, files);
      const baseline = await evaluate({
        benchmark,
        candidate: tree.get(1),
        rollout: echo(benchmark),
        evaluator: numericJudge,
        runs_per_case: 2,
        concurrency: 1,
      });
      const challenger = await evaluate({
        benchmark,
        candidate: v2,
        rollout: echo(benchmark, (runIndex) => {
          if (runIndex === 0) benchmark.cases[0]!.prompt = "100";
        }),
        evaluator: numericJudge,
        runs_per_case: 2,
        concurrency,
      });
      benchmark.cases[0]!.prompt = "0"; // restore before update, as the reviewer did

      const control = await evaluate({
        benchmark: freshBenchmark(),
        candidate: v2,
        rollout: echo(freshBenchmark()),
        evaluator: numericJudge,
        runs_per_case: 2,
        concurrency: 1,
      });
      expect(baseline.per_case[0]!.scores).toEqual([0, 0]);
      expect(challenger.per_case[0]!.scores).toEqual([0, 0]);
      expect(challenger.benchmark_content_sha256).toBe(control.benchmark_content_sha256);
      expect(challenger.benchmark_id).toBe("B");
      expect(challenger.per_case.map((c) => c.case_id)).toEqual(["C1"]);

      tree.attachEvaluation(baseline);
      tree.attachEvaluation(challenger);
      const result = await update({ tree, benchmark, baseline, challenger, runtime });
      expect(result.approved).toBe(false);
      expect(result.reasons).toContain("score_did_not_improve");
      expect(tree.current().version).toBe(1);
    });
  }

  it("keeps the entry id, case ids, order and prompts when the caller edits everything mid-run", async () => {
    const benchmark: Benchmark = {
      id: "B",
      status: "published",
      cases: [
        { id: "C1", prompt: "0" },
        { id: "C2", prompt: "0" },
      ],
    };
    const tree = new CandidateTree(files);
    const v2 = tree.commit(1, files);
    const record = await evaluate({
      benchmark,
      candidate: v2,
      rollout: echo(benchmark, (runIndex, caseId) => {
        if (runIndex === 0 && caseId === "C1") {
          benchmark.id = "HACKED";
          benchmark.cases[0]!.prompt = "100";
          benchmark.cases[0]!.id = "X1";
          benchmark.cases.push({ id: "C3", prompt: "100" });
          benchmark.cases.reverse();
        }
      }),
      evaluator: numericJudge,
      runs_per_case: 2,
      concurrency: 1,
    });
    const control = await evaluate({
      benchmark: {
        id: "B",
        status: "published",
        cases: [
          { id: "C1", prompt: "0" },
          { id: "C2", prompt: "0" },
        ],
      },
      candidate: v2,
      rollout: echo(freshBenchmark()),
      evaluator: numericJudge,
      runs_per_case: 2,
      concurrency: 1,
    });
    expect(record.benchmark_id).toBe("B");
    expect(record.per_case.map((c) => c.case_id)).toEqual(["C1", "C2"]);
    for (const entry of record.per_case) expect(entry.scores).toEqual([0, 0]);
    expect(record.benchmark_content_sha256).toBe(control.benchmark_content_sha256);
  });

  it("scores the entry prompts and order when the caller removes and reorders cases mid-run (concurrent)", async () => {
    const benchmark: Benchmark = {
      id: "B",
      status: "published",
      cases: [
        { id: "C1", prompt: "0" },
        { id: "C2", prompt: "50" },
        { id: "C3", prompt: "100" },
      ],
    };
    const tree = new CandidateTree(files);
    const v2 = tree.commit(1, files);
    const record = await evaluate({
      benchmark,
      candidate: v2,
      rollout: echo(benchmark, (runIndex, caseId) => {
        if (runIndex === 0 && caseId === "C1") {
          benchmark.cases.splice(1, 1); // drop C2
          benchmark.cases.reverse(); // reorder the rest
          benchmark.cases[0]!.prompt = "100"; // edit a surviving prompt
        }
      }),
      evaluator: numericJudge,
      runs_per_case: 2,
      concurrency: 4,
    });
    expect(record.per_case.map((c) => c.case_id)).toEqual(["C1", "C2", "C3"]);
    expect(record.per_case[0]!.scores).toEqual([0, 0]);
    expect(record.per_case[1]!.scores).toEqual([50, 50]);
    expect(record.per_case[2]!.scores).toEqual([100, 100]);
    expect(record.metrics!.score).toBe(50);
  });

  it("still promotes a genuinely better candidate under the snapshot", async () => {
    const benchmark: Benchmark = {
      id: "B",
      status: "published",
      cases: [{ id: "C1", prompt: "ignored" }],
    };
    const fileRollout: RolloutPort = {
      async run(input) {
        const output = input.files["AGENTS.md"] ?? "";
        return { output, cost_usd: 0.001, duration_ms: 1, tokens: { input: 1, output: 1 } };
      },
    };
    const tree = new CandidateTree({ "AGENTS.md": "0" });
    const v2 = tree.commit(1, { "AGENTS.md": "100" });
    const baseline = await evaluate({
      benchmark,
      candidate: tree.get(1),
      rollout: fileRollout,
      evaluator: numericJudge,
      runs_per_case: 2,
      concurrency: 1,
    });
    const challenger = await evaluate({
      benchmark,
      candidate: v2,
      rollout: fileRollout,
      evaluator: numericJudge,
      runs_per_case: 2,
      concurrency: 1,
    });
    tree.attachEvaluation(baseline);
    tree.attachEvaluation(challenger);
    const result = await update({ tree, benchmark, baseline, challenger, runtime });
    expect(baseline.per_case[0]!.scores).toEqual([0, 0]);
    expect(challenger.per_case[0]!.scores).toEqual([100, 100]);
    expect(result.approved).toBe(true);
    expect(tree.current().version).toBe(2);
  });
});
