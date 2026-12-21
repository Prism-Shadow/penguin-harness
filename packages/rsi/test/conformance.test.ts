/**
 * Cross-SDK conformance (test/vectors.json, shared with python/tests).
 *
 * - Given the frozen vectors, When every digest is recomputed, Then each matches: JCS
 *   canonical forms, SHA-256, domain hashes, the mulberry32 stream, the evaluation ID and
 *   the proof integrity hash.
 * - Given the frozen synthetic OPRO trajectory, When the search replays from the vectors'
 *   own benchmark, script and seed, Then the report and the tree match the freeze exactly.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  canonicalize,
  domainHash,
  evaluationId,
  mulberry32,
  oproSearch,
  proofSha256,
  sha256Hex,
} from "../src/index.js";
import type { Benchmark, MutationPort, Runtime } from "../src/index.js";

interface Vectors {
  benchmark: Benchmark;
  benchmark_content_sha256: string;
  canonical: Array<{ value: unknown; canonical: string }>;
  sha256: Array<{ input: string; hex: string }>;
  domain: Array<{ domain: string; payload: string; hex: string }>;
  rng: { seed: number; values: number[] };
  evaluation_id: { input: Parameters<typeof evaluationId>[0]; hex: string };
  proof: { unsigned: Parameters<typeof proofSha256>[0]; hex: string };
  opro_trajectory: {
    options: {
      rounds: number;
      candidates_per_round: number;
      runs_per_case: number;
      concurrency: number;
      seed: number;
    };
    root_files: Record<string, string>;
    mutation_script: string[][];
    runtime: Runtime;
    expected_report: unknown;
    expected_tree: unknown;
  };
}

const vectors = JSON.parse(
  readFileSync(new URL("./vectors.json", import.meta.url), "utf8"),
) as Vectors;

describe("frozen digests", () => {
  it("recomputes every canonical form, hash and RNG draw", async () => {
    for (const { value, canonical } of vectors.canonical) {
      expect(canonicalize(value)).toBe(canonical);
    }
    for (const { input, hex } of vectors.sha256) expect(await sha256Hex(input)).toBe(hex);
    for (const { domain, payload, hex } of vectors.domain) {
      expect(await domainHash(domain, payload)).toBe(hex);
    }
    const rng = mulberry32(vectors.rng.seed);
    expect(vectors.rng.values.map(() => rng())).toEqual(vectors.rng.values);
    expect(await evaluationId(vectors.evaluation_id.input)).toBe(vectors.evaluation_id.hex);
    expect(await proofSha256(vectors.proof.unsigned)).toBe(vectors.proof.hex);
  });
});

describe("frozen OPRO trajectory", () => {
  it("replays the identical report and tree from the vectors' environment", async () => {
    const t = vectors.opro_trajectory;
    let call = 0;
    const mutation: MutationPort = {
      async propose(input) {
        const round = t.mutation_script[input.round - 1] ?? [];
        const content = round[call % Math.max(1, round.length)] ?? "";
        call += 1;
        return { "AGENTS.md": content };
      },
    };
    const tree = new CandidateTree(t.root_files);
    const report = await oproSearch({
      tree,
      bank: new ExperienceBank(),
      benchmark: vectors.benchmark,
      mutation,
      rollout: {
        async run(input) {
          const output = input.files["AGENTS.md"] ?? "";
          return {
            output,
            cost_usd: 0.001 * output.length,
            duration_ms: 10,
            tokens: { input: 100, output: 20 },
          };
        },
      },
      evaluator: {
        async judge(input) {
          const good = input.case_id === "CASE-001" ? "RSI-GOOD-A" : "RSI-GOOD-B";
          return {
            score: input.output.includes(good) ? 100 : input.output.includes("RSI-OK") ? 50 : 0,
          };
        },
      },
      runtime: t.runtime,
      ...t.options,
    });
    expect(report).toEqual(t.expected_report);
    expect(tree.toJSON()).toEqual(t.expected_tree);
  });
});
