/**
 * - Given reusable rollout buffers, when the next run or the judge edits them, then each
 *   cell charges its own usage and a failed review still voids the matrix.
 * - Given shared files and history, when proposals reuse them, then each version retains
 *   its own files and sees the entry history.
 * - Given an update in flight, when callers edit evidence or withdraw the version, then
 *   the gate uses only the entry comparison and cannot promote a withdrawn candidate.
 * - Given incomplete runtime or override fields, when submitted, then the version stays retryable.
 * - Given malformed evidence, when either side is replayed, then the tree stays intact.
 * - Given a sealed override, when inputs and returned regressions change, then the proof verifies.
 */
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  evaluate,
  sample,
  update,
  verifyProofIntegrity,
  type Benchmark,
  type Candidate,
  type RolloutPort,
} from "../src/index.js";

const benchmark: Benchmark = {
  id: "A",
  status: "published",
  cases: [{ id: "c", prompt: "score" }],
};
const runtime = { provider: "mock", model_id: "test" };
const rollout: RolloutPort = {
  async run({ files }) {
    return { output: files.x!, cost_usd: 5, duration_ms: 1, tokens: { input: 30, output: 1 } };
  },
};
const evaluator = {
  async judge({ output }: { output: string }) {
    return { score: Number(output) };
  },
};
function measure(candidate: Candidate, port = rollout) {
  return evaluate({
    benchmark,
    candidate,
    rollout: port,
    evaluator,
    concurrency: 1,
    runs_per_case: 2,
  });
}
async function pair(x = "1", root = "0") {
  const tree = new CandidateTree({ x: root });
  const baseline = await measure(tree.current());
  const challenger = await measure(tree.commit(1, { x }));
  return {
    tree,
    baseline,
    challenger,
    benchmark: structuredClone(benchmark),
    runtime: { ...runtime },
  };
}

for (const mode of ["tokens", "result", "fresh"]) {
  it(`keeps the cheaper Pareto baseline with ${mode} rollout storage`, async () => {
    const tree = new CandidateTree({ x: "50" });
    const baseline = await measure(tree.current());
    const shared = await rollout.run({
      files: { x: "50" },
      case: benchmark.cases[0]!,
      agent_state_version: "v2",
      run_index: 0,
    });
    const challenger = await measure(tree.commit(1, { x: "50" }), {
      async run({ run_index }) {
        if (mode === "tokens") {
          shared.tokens.input = run_index ? 10 : 100;
          return { ...shared };
        }
        shared.cost_usd = run_index ? 1 : 12;
        return mode === "result" ? shared : structuredClone(shared);
      },
    });
    const result = await update({
      tree,
      baseline,
      challenger,
      benchmark,
      runtime,
      gate_policy: "pareto",
    });
    expect(baseline.metrics!.tokens.input).toBe(60);
    expect.soft(challenger.metrics!.tokens.input).toBe(mode === "tokens" ? 110 : 60);
    expect.soft(challenger.metrics!.cost_usd).toBe(mode === "tokens" ? 10 : 13);
    expect.soft(result.reasons).toEqual(["not_pareto_improved"]);
    expect(tree.current().version).toBe(1);
  });
}
for (const fail of [false, true]) {
  it(`captures concurrent usage before the judge edits it (failure ${fail})`, async () => {
    const cells = Array.from({ length: 2 }, () => ({
      output: "1",
      cost_usd: 1,
      duration_ms: 2,
      tokens: { input: 3, output: 4 },
    }));
    const record = await evaluate({
      benchmark,
      candidate: new CandidateTree({}).current(),
      concurrency: 2,
      rollout: {
        async run({ run_index }) {
          return cells[run_index]!;
        },
      },
      evaluator: {
        async judge({ run_index, output }) {
          const cell = cells[run_index]!;
          cell.cost_usd = cell.duration_ms = cell.tokens.input = cell.tokens.output = 0;
          if (fail && run_index) throw Error("review");
          return { score: Number(output) };
        },
      },
    });
    if (fail) {
      expect(record.metrics).toBeNull();
      expect(record.evaluation_id).toBeNull();
      expect(record.failed_runs.map((f) => f.run_index)).toEqual([1]);
    } else
      expect(record.metrics).toEqual({
        score: 1,
        cost_usd: 2,
        duration_ms: 4,
        tokens: { input: 6, output: 8 },
      });
  });
}
for (const concurrency of [1, 2]) {
  it(`isolates history and reused proposals at concurrency ${concurrency}`, async () => {
    const { tree, baseline } = await pair();
    const files = { x: "" };
    const seen: number[] = [];
    const children = await sample({
      tree,
      bank: new ExperienceBank(),
      round: 1,
      count: 2,
      seed: 9,
      history: [baseline],
      concurrency,
      mutation: {
        async propose({ history, seed }) {
          seen.push(history[0]!.metrics!.tokens.input);
          baseline.metrics!.tokens.input = 55;
          history[0]!.metrics!.tokens.input = 0;
          if (seen.length === 2) await Promise.resolve();
          files.x = String(seed);
          return files;
        },
      },
    });
    expect.soft(seen).toEqual([60, 60]);
    expect(children.map((c) => tree.get(c.version).files.x)).toEqual(["853534204", "3655922532"]);
  });
}
for (const failure of [false, true]) {
  it(`cannot approve v2 with v3 evidence (failed review ${failure})`, async () => {
    const opts = await pair("10", "20");
    if (failure)
      opts.challenger = await evaluate({
        benchmark,
        candidate: opts.tree.get(2),
        rollout,
        evaluator: {
          async judge() {
            throw Error("review");
          },
        },
      });
    const high = await measure(opts.tree.commit(1, { x: "80" }));
    const pending = update(opts);
    Object.assign(opts.challenger, high);
    expect((await pending).approved).toBe(false);
    expect(opts.tree.current().version).toBe(1);
  });
}
it("seals the entry benchmark and both records", async () => {
  const opts = await pair();
  const pending = update(opts);
  opts.benchmark.id = "B";
  opts.benchmark.cases[0]!.prompt = "changed";
  opts.baseline.metrics!.tokens.input = 0;
  opts.challenger.per_case[0]!.scores[0] = 42;
  const { proof } = await pending;
  expect(proof?.benchmark_id).toBe("A");
  expect(proof?.benchmark_content_sha256).toBe(opts.baseline.benchmark_content_sha256);
  expect(await verifyProofIntegrity(proof!)).toBe(true);
});
it("refuses a withdrawal while sealing", async () => {
  const opts = await pair();
  const pending = update(opts);
  opts.tree.reject(2, "withdraw");
  expect((await pending).reasons).toEqual(["version_rejected"]);
  expect(opts.tree.current().version).toBe(1);
});
it("keeps the override proof independent of both inputs and returned regressions", async () => {
  const opts = await pair();
  opts.baseline = opts.challenger;
  opts.challenger = await measure(opts.tree.commit(2, { x: "0" }));
  const override = {
    approved_by: "user",
    approved_at: "today",
    reason: "reviewed",
    acknowledged_regressions: ["c"],
  };
  const pending = update({ ...opts, override });
  opts.runtime.model_id = "other";
  override.reason = "other";
  const { proof, regressions } = await pending;
  opts.baseline.metrics!.score = 0;
  opts.challenger.metrics!.tokens.input = 1;
  override.acknowledged_regressions.length = 0;
  regressions[0]!.case_id = "other";
  expect.soft(proof?.runtime).toEqual(runtime);
  expect.soft(proof?.override?.reason).toBe("reviewed");
  expect(await verifyProofIntegrity(proof!)).toBe(true);
});
it("rejects a sparse scores array without consuming the version", async () => {
  const opts = await pair();
  const before = opts.tree.toJSON();
  const scores = opts.challenger.per_case[0]!.scores;
  scores[0] = 2;
  delete scores[1];
  expect((await update(opts)).reasons).toEqual(["invalid_score"]);
  expect(opts.tree.toJSON()).toEqual(before);
});
it("rejects an explicit null run count", async () => {
  const record = await evaluate({
    benchmark,
    candidate: new CandidateTree({}).current(),
    rollout,
    evaluator,
    runs_per_case: null as never,
  });
  expect(record.failure_code).toBe("invalid_request");
});
for (const bad of ["runtime", "override", "policy"]) {
  it(`refuses malformed ${bad} without consuming the version`, async () => {
    const opts = await pair();
    const before = opts.tree.toJSON();
    const extra =
      bad === "runtime"
        ? { runtime: { provider: "mock" } }
        : bad === "policy"
          ? { gate_policy: "unknown" }
          : {
              override: {
                approved_by: true,
                approved_at: "today",
                reason: "ok",
                acknowledged_regressions: [],
              },
            };
    const result = await update({ ...opts, ...extra } as Parameters<typeof update>[0]);
    expect(result.approved).toBe(false);
    expect(opts.tree.toJSON()).toEqual(before);
    expect((await update(opts)).approved).toBe(true);
  });
}
const invalid: [string, string, unknown?][] = JSON.parse(
  readFileSync(new URL("./invalid-records.json", import.meta.url), "utf8"),
);
it.each(invalid)(
  "refuses malformed %s (%s, %s) without touching the tree",
  async (path, reason, value) => {
    const opts = await pair();
    const before = opts.tree.toJSON();
    for (const side of ["challenger", "baseline"] as const) {
      const record = structuredClone(opts[side]);
      const keys = path.split(".");
      const last = keys.pop()!;
      let target: Record<string, unknown> = record as unknown as Record<string, unknown>;
      for (const key of keys) target = target[key] as Record<string, unknown>;
      if (value === undefined) delete target[last];
      else target[last] = value;
      expect((await update({ ...opts, [side]: record })).reasons).toEqual([reason]);
      expect(opts.tree.toJSON()).toEqual(before);
    }
  },
);
