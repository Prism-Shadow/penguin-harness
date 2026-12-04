/**
 * Ed25519 ProofKeyStore, VerificationProof issuer, and official Benchmark + PR #48 converter:
 * - Given a dataDir, ProofKeyStore persists Ed25519 keys, reloads them across restarts, supports
 *   key rotation while retaining older public keys, and exposes public keys read-only via
 *   GET /admin/v1/proof-keys without leaking private keys.
 * - Given symmetric high-scoring evaluations with full 5-domain coverage and runs_per_case >= 2,
 *   issueVerificationProof issues an Ed25519-signed approved Proof verified by rsi-protocol;
 *   draft benchmarks, runs < 2, asymmetric sessions/domains, missing per-case runs, incomplete
 *   runtime, incomplete coverage, and unacknowledged regressions are refused, while a complete
 *   override issues override_by_user.
 * - Given an official Benchmark package or a PR #48 legacy package (0..1 scale), BenchmarkStore
 *   stores official benchmark_config.toml + CASE-* + scoreboard.yaml (0..100), writes .rsi/
 *   sidecars without changing computeBenchmarkContentSha256, and forbids executable scripts
 *   like eval/run_eval.mjs.
 * - Benchmark case detail returns initial workspace content as UTF-8 or base64 with byte counts,
 *   marking files over the per-file/total cap as truncated.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DOMAIN_NAMES,
  verifyVerificationProof,
  type ProofDataCoverage,
} from "@prismshadow/rsi-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { BenchmarkError, hashBenchmarkDirectory } from "../src/benchmarks/format.js";
import { BenchmarkStore } from "../src/benchmarks/store.js";
import { issueVerificationProof } from "../src/proof/issuer.js";
import { ProofKeyStore } from "../src/proof/key-store.js";
import { admin, NOW, openStack } from "./helpers.js";

function fullCoverage(sessions: number): ProofDataCoverage {
  const full = { available: sessions, partial: 0, unavailable: 0, unknown: 0 };
  const domains = {} as ProofDataCoverage["domains"];
  for (const d of DOMAIN_NAMES) domains[d] = { ...full };
  return { sessions, excluded_sessions: 0, domains };
}

describe("ProofKeyStore and VerificationProof issuer", () => {
  const dirs: string[] = [];
  const stacks: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (stacks.length > 0) await stacks.pop()!.close();
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("persists signing keys across restarts, rotates keys, and exposes read-only /admin/v1/proof-keys", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-keys-"));
    dirs.push(dir);
    const store1 = ProofKeyStore.loadOrCreate(dir, () => NOW);
    const first = store1.activeKey();
    const store2 = ProofKeyStore.loadOrCreate(dir, () => NOW);
    expect(store2.activeKey().keyId).toBe(first.keyId);
    expect(store2.activeKey().publicKeyBase64Url).toBe(first.publicKeyBase64Url);

    const stack = await openStack(() => NOW, { proofKeys: store2 });
    stacks.push(stack);

    const list1 = await admin(stack.app, "/admin/v1/proof-keys");
    expect(list1.status).toBe(200);
    const list1Text = await list1.text();
    expect(list1Text).not.toContain("PRIVATE KEY");
    expect(JSON.parse(list1Text)).toMatchObject({
      keys: [{ key_id: first.keyId, alg: "ed25519", active: true }],
    });

    const rot = await admin(stack.app, "/admin/v1/proof-keys/rotate", {
      method: "POST",
      body: JSON.stringify({ key_id: "l3-rotated-2" }),
    });
    expect(rot.status).toBe(201);
    const rotJson = (await rot.json()) as {
      key: { key_id: string; active: boolean };
      keys: Array<{ key_id: string; active: boolean }>;
    };
    expect(rotJson.key.key_id).toBe("l3-rotated-2");
    expect(rotJson.keys).toHaveLength(2);
    expect(rotJson.keys.find((k) => k.key_id === first.keyId)?.active).toBe(false);
    expect(rotJson.keys.find((k) => k.key_id === "l3-rotated-2")?.active).toBe(true);
  });

  it("issues signed approved Proofs and enforces coverage, symmetry, status, and override gates", () => {
    const keyStore = ProofKeyStore.createEphemeral(() => NOW);
    const candSha = "a".repeat(64);
    const baseInput = {
      target: { agent_id: "agent-1", source_id: "src-1", harness_type: "penguin" as const },
      benchmark_id: "bench-1",
      benchmark_content_sha256: "b".repeat(64),
      benchmark_status: "published",
      runtime: { provider: "custom", model_id: "test-model", thinking: "medium" },
      eval_environment: "target_harness" as const,
      evaluator: { kind: "rsi_server", version: "1", isolation: "temporary_agent_state" },
      skill_name: "review-helper",
      candidate_bundle_sha256: candSha,
      base_hash: "absent",
      baseline: {
        time: NOW.toISOString(),
        agent_state_version: "v0",
        bundle_sha256: null,
        metrics: {
          score: 60,
          cost_usd: 0.02,
          duration_ms: 2000,
          tokens: { input: 100, output: 50 },
        },
        runs_per_case: 2,
        data_coverage: fullCoverage(2),
        case_runs: { "CASE-001": 2, "CASE-002": 2 },
      },
      candidate: {
        time: NOW.toISOString(),
        agent_state_version: "v1",
        bundle_sha256: candSha,
        metrics: {
          score: 85,
          cost_usd: 0.02,
          duration_ms: 1800,
          tokens: { input: 100, output: 50 },
        },
        runs_per_case: 2,
        data_coverage: fullCoverage(2),
        case_runs: { "CASE-001": 2, "CASE-002": 2 },
      },
      case_scores: [
        { case_id: "CASE-001", baseline_score: 60, candidate_score: 85 },
        { case_id: "CASE-002", baseline_score: 60, candidate_score: 85 },
      ],
      gate_policy: "score_strict" as const,
    };

    const approved = issueVerificationProof(baseInput, keyStore);
    expect(approved.ok).toBe(true);
    if (approved.ok) {
      expect(approved.proof.gate_decision).toBe("approved");
      expect(approved.proof.signature?.alg).toBe("ed25519");
      const verdict = verifyVerificationProof(approved.proof, {
        target: baseInput.target,
        skills: [{ name: "review-helper", bundle_sha256: candSha }],
        base_hashes: { "review-helper": "absent" },
        trusted_keys: keyStore.publicKeyMap(),
        require_signature: true,
      });
      expect(verdict).toEqual({ ok: true });
    }

    // Draft benchmark refused
    expect(
      issueVerificationProof({ ...baseInput, benchmark_status: "draft" }, keyStore),
    ).toMatchObject({ ok: false });

    // runs_per_case < 2 or asymmetric sessions refused
    expect(
      issueVerificationProof(
        { ...baseInput, candidate: { ...baseInput.candidate, runs_per_case: 1 } },
        keyStore,
      ),
    ).toMatchObject({ ok: false });
    expect(
      issueVerificationProof(
        { ...baseInput, candidate: { ...baseInput.candidate, data_coverage: fullCoverage(3) } },
        keyStore,
      ),
    ).toMatchObject({ ok: false });

    // A side that actually ran fewer times than runs_per_case is refused.
    expect(
      issueVerificationProof(
        {
          ...baseInput,
          baseline: {
            ...baseInput.baseline,
            case_runs: { "CASE-001": 1, "CASE-002": 2 },
          },
        },
        keyStore,
      ),
    ).toMatchObject({
      ok: false,
      reasons: expect.arrayContaining(["baseline:case_runs_mismatch:CASE-001"]),
    });

    // Coverage/run gate reasons remain overrideable.
    const mismatchOverride = issueVerificationProof(
      {
        ...baseInput,
        baseline: {
          ...baseInput.baseline,
          case_runs: { "CASE-001": 1, "CASE-002": 2 },
        },
        override: {
          approved_by: "owner-1",
          approved_at: NOW.toISOString(),
          reason: "Accepted missing run",
          acknowledged_regressions: [],
        },
      },
      keyStore,
    );
    expect(mismatchOverride.ok).toBe(true);

    // Per-domain coverage asymmetry is refused even when session totals match.
    const asymCoverage = fullCoverage(2);
    asymCoverage.domains.skill_usage = {
      available: 1,
      partial: 1,
      unavailable: 0,
      unknown: 0,
    };
    expect(
      issueVerificationProof(
        {
          ...baseInput,
          candidate: { ...baseInput.candidate, data_coverage: asymCoverage },
        },
        keyStore,
      ),
    ).toMatchObject({
      ok: false,
      reasons: expect.arrayContaining(["coverage_asymmetric:skill_usage"]),
    });

    // Incomplete runtime metadata cannot be approved.
    expect(
      issueVerificationProof(
        {
          ...baseInput,
          runtime: { provider: "", model_id: "test-model", thinking: "medium" },
        },
        keyStore,
      ),
    ).toMatchObject({
      ok: false,
      reasons: expect.arrayContaining(["runtime_incomplete"]),
    });

    // Partial messages domain refused for automatic approval
    const partialCov = fullCoverage(2);
    partialCov.domains.messages = { available: 1, partial: 1, unavailable: 0, unknown: 0 };
    expect(
      issueVerificationProof(
        { ...baseInput, baseline: { ...baseInput.baseline, data_coverage: partialCov } },
        keyStore,
      ),
    ).toMatchObject({ ok: false });

    // Regression refuses automatic approval, succeeds when override acknowledges the regression
    const regressed = {
      ...baseInput,
      case_scores: [
        { case_id: "CASE-001", baseline_score: 80, candidate_score: 70 },
        { case_id: "CASE-002", baseline_score: 40, candidate_score: 100 },
      ],
    };
    expect(issueVerificationProof(regressed, keyStore)).toMatchObject({
      ok: false,
      regressions: [{ case_id: "CASE-001", baseline_score: 80, candidate_score: 70 }],
    });
    const overridden = issueVerificationProof(
      {
        ...regressed,
        override: {
          approved_by: "owner-1",
          approved_at: NOW.toISOString(),
          reason: "Accepted minor regression on CASE-001",
          acknowledged_regressions: ["CASE-001"],
        },
      },
      keyStore,
    );
    expect(overridden.ok).toBe(true);
    if (overridden.ok) {
      expect(overridden.proof.gate_decision).toBe("override_by_user");
    }
  });
});

describe("official BenchmarkStore and PR #48 converter", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("converts PR #48 0..1 benchmarks into official format, preserves content SHA across .rsi/ sidecar edits, and forbids run_eval.mjs", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-bench-"));
    dirs.push(dir);
    const store = new BenchmarkStore(dir);

    const summary = await store.importBenchmark(
      "p1",
      {
        format: "pr48_legacy",
        benchmark: { id: "pr48-demo", title: "PR48 Demo", runs: 1 },
        cases: [
          {
            id: "summary-1",
            title: "File summary",
            statement: "Read notes.txt and write summary.md.",
            rubric: {
              criteria: [
                { criterion: "Concise", weight: 0.4 },
                { criterion: "Accurate", weight: 0.6 },
              ],
            },
            workspace_files: [{ rel_path: "notes.txt", content: "fact 1\n" }],
          },
          {
            id: "cleanup-2",
            title: "Cleanup",
            statement: "Clean input.csv.",
            rubric: "Award 100 pts for valid CSV.",
          },
        ],
      },
      NOW.toISOString(),
      () => false,
    );

    expect(summary.benchmark_id).toBe("pr48-demo");
    expect(summary.manifest.runs).toBe(2);
    expect(summary.case_ids).toEqual(["CASE-001-summary-1", "CASE-002-cleanup-2"]);
    expect(summary.split.diagnostic).toHaveLength(1);
    expect(summary.split.holdout).toHaveLength(1);

    const detail = await store.getBenchmarkDetail("p1", "pr48-demo");
    expect(detail.cases[0]?.rubric).toContain("40 pts: Concise");
    expect(detail.cases[0]?.rubric).toContain("60 pts: Accurate");

    // Mutate .rsi/ sidecar & scoreboard.yaml and confirm benchmark content_sha256 stays identical.
    await store.updateSplit(
      "p1",
      "pr48-demo",
      { diagnostic: ["CASE-002-cleanup-2"], holdout: ["CASE-001-summary-1"] },
      NOW.toISOString(),
    );
    await store.writeExperimentSidecar("p1", "pr48-demo", "exp-1", { status: "running" });
    await store.appendEvaluation("p1", "pr48-demo", {
      time: NOW.toISOString(),
      agentId: "agent-1",
      version: "v0",
      provider: "custom",
      modelId: "test-model",
      thinkingLevel: "medium",
      score: 72,
      cost: 0.01,
      durationMs: 1000,
      cases: [],
    });

    const benchDir = path.join(dir, "benchmarks", "p1", "pr48-demo");
    const afterHash = await hashBenchmarkDirectory(benchDir);
    expect(afterHash).toBe(summary.content_sha256);
    expect(await readFile(path.join(benchDir, "scoreboard.yaml"), "utf8")).toContain("score: 72");

    // Reject executable evaluators on both official and pr48_legacy imports.
    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "pr48_legacy",
          benchmark: { id: "bad-exec", title: "Bad" },
          cases: [
            {
              id: "c1",
              statement: "hi",
              files: [{ rel_path: "eval/run_eval.mjs", content: "process.exit(0)" }],
            },
          ],
        },
        NOW.toISOString(),
        () => false,
      ),
    ).rejects.toMatchObject({ code: "executable_evaluator_forbidden", status: 400 });

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bad-official",
          files: [
            {
              rel_path: "benchmark_config.toml",
              content: 'id = "bad-official"\ntitle = "Bad"\nstatus = "published"\n',
            },
            { rel_path: "CASE-001-one/eval/scorer.js", content: "module.exports = () => 100" },
          ],
        },
        NOW.toISOString(),
        () => false,
      ),
    ).rejects.toBeInstanceOf(BenchmarkError);
  });

  it("returns initial workspace files with encoding, binary fallback, and caps", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-bench-"));
    dirs.push(dir);
    const store = new BenchmarkStore(dir);
    const binary = Buffer.from([0xff, 0x00, 0xfe]).toString("base64");
    const large = "x".repeat(300 * 1024);
    await store.importBenchmark(
      "p1",
      {
        format: "official",
        benchmark_id: "bench-workspace",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content:
              'id = "bench-workspace"\ntitle = "Workspace"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "Task\n" },
          { rel_path: "CASE-001-a/workspace/notes.txt", content: "hello\n" },
          { rel_path: "CASE-001-a/workspace/blob.bin", encoding: "base64", content: binary },
          { rel_path: "CASE-001-a/workspace/large.txt", content: large },
        ],
      },
      NOW.toISOString(),
      () => false,
    );

    const detail = await store.getCaseDetail("p1", "bench-workspace", "CASE-001-a");
    expect(detail.workspace).toContainEqual({
      rel_path: "notes.txt",
      encoding: "utf8",
      content: "hello\n",
      bytes: 6,
    });
    expect(detail.workspace).toContainEqual({
      rel_path: "blob.bin",
      encoding: "base64",
      content: binary,
      bytes: 3,
    });
    expect(detail.workspace).toContainEqual({
      rel_path: "large.txt",
      encoding: null,
      content: "",
      bytes: 300 * 1024,
      truncated: true,
    });
  });

  it("rejects invalid official file content, encoding, and too many files", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-bench-"));
    dirs.push(dir);
    const store = new BenchmarkStore(dir);
    const now = NOW.toISOString();

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bad-content",
          files: [{ rel_path: "benchmark_config.toml" }],
        },
        now,
        () => false,
      ),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bad-encoding",
          files: [
            {
              rel_path: "benchmark_config.toml",
              content: 'id = "bad-encoding"\ntitle = "Bad"\nstatus = "published"\n',
              encoding: "binary",
            },
          ],
        },
        now,
        () => false,
      ),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bad-path",
          files: [{ rel_path: "../escape", content: "x" }],
        },
        now,
        () => false,
      ),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bad-base64",
          files: [
            {
              rel_path: "benchmark_config.toml",
              encoding: "base64",
              content: "***",
            },
          ],
        },
        now,
        () => false,
      ),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });

    await expect(
      store.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "too-many",
          files: Array.from({ length: 501 }, (_, index) => ({
            rel_path: `CASE-${index}/statement/README.md`,
            content: "x",
          })),
        },
        now,
        () => false,
      ),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
  });
});
