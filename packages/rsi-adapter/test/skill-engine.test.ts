/**
 * The Skill engine's observable contract: a proof that does not verify writes nothing, a stale
 * base_hashes is a conflict, a new Skill uses "absent", a request_id replays or conflicts, a
 * dry run leaves the disk and the ledger alone, and a rollback restores bytes and retires the
 * request_id.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeEvaluationId,
  computeProofSha256,
  computeSkillBundleSha256,
  type SkillBundle,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { createSkillEngine, type SkillEngine } from "../src/skills/engine.js";

const SOURCE = "src-test";
const AGENT = "agent-1";

const COVERAGE = {
  sessions: 1,
  excluded_sessions: 0,
  domains: {
    messages: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    tool_calls: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    skill_usage: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    subagents: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    raw_log: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
  },
};

function skillMd(name: string, body = "hello"): string {
  return `---\nname: ${name}\ndescription: demo\n---\n\n# ${name}\n\n${body}\n`;
}

function hashOf(files: Record<string, string>): string {
  return computeSkillBundleSha256(
    Object.entries(files).map(([rel_path, content]) => ({
      rel_path,
      bytes: Buffer.from(content, "utf8"),
    })),
  );
}

function bundleOf(name: string, files: Record<string, string>): SkillBundle {
  return {
    name,
    kind: "skill",
    content_sha256: hashOf(files),
    files: Object.entries(files).map(([rel_path, content]) => ({
      rel_path,
      encoding: "utf8" as const,
      content,
    })),
  };
}

function proofFor(args: {
  name: string;
  base: string;
  candidate: string;
  agentId?: string;
  sourceId?: string;
}): VerificationProof {
  const benchmark = "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f";
  const side = (bundle: string | null, version: string, score: number) => {
    const metrics = { score, cost_usd: 0.01, duration_ms: 1000, tokens: { input: 10, output: 5 } };
    return {
      evaluation_id: computeEvaluationId({
        benchmark_content_sha256: benchmark,
        bundle_sha256: bundle,
        agent_state_version: version,
        runs_per_case: 2,
        metrics,
      }),
      time: "2026-11-26T16:02:00.000Z",
      agent_state_version: version,
      benchmark_content_sha256: benchmark,
      bundle_sha256: bundle,
      metrics,
      runs_per_case: 2,
      data_coverage: COVERAGE,
    };
  };
  const unsigned = {
    proof_version: "1" as const,
    target: {
      agent_id: args.agentId ?? AGENT,
      source_id: args.sourceId ?? SOURCE,
      harness_type: "penguin" as const,
    },
    benchmark_id: "bench-1",
    benchmark_content_sha256: benchmark,
    benchmark_status: "published",
    comparison_basis: "same_model_same_runs" as const,
    runtime: { provider: "custom", model_id: "test-model", thinking: "medium" },
    eval_environment: "target_harness" as const,
    evaluator: { kind: "penguin_eval", version: "1", isolation: "temporary_agent_state" },
    baseline: side(args.base === "absent" ? null : args.base, "as-1", 50),
    candidate: side(args.candidate, "as-2", 80),
    delta: { score: 30, cost_usd: 0, duration_ms: 0 },
    gate_policy: "score_strict" as const,
    pareto_improved: true,
    regressions: [] as [],
    gate_decision: "approved" as const,
    override: null,
    candidate_hashes: { [args.name]: args.candidate },
  };
  return { ...unsigned, proof_sha256: computeProofSha256(unsigned) };
}

describe("skill write-back", () => {
  let root: string;
  let skillsDir: string;
  let stateDir: string;
  let db: AdapterDatabase;
  let engine: SkillEngine;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-skill-"));
    skillsDir = path.join(root, "skills");
    stateDir = path.join(root, "state");
    await mkdir(skillsDir, { recursive: true });
    db = openAdapterDatabase(stateDir);
    engine = createSkillEngine({ db, sourceId: SOURCE, harnessType: "penguin" });
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  const filesOf = (name: string, body = "hello") => ({ "SKILL.md": skillMd(name, body) });

  async function install(name: string, files: Record<string, string>): Promise<void> {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(skillsDir, name, ...rel.split("/"));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }
  }

  function request(
    name: string,
    files: Record<string, string>,
    base: string,
    over: Record<string, unknown> = {},
  ) {
    return {
      mode: "merge",
      skills: [bundleOf(name, files)],
      base_hashes: { [name]: base },
      request_id: `req-${name}`,
      verification: proofFor({ name, base, candidate: hashOf(files) }),
      rollout_stage: "canary",
      backup_before_write: true,
      ...over,
    };
  }

  it("refuses a proof that does not verify and leaves the disk untouched", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const proof = proofFor({ name, base: "absent", candidate: hashOf(files) });
    proof.proof_sha256 = "0".repeat(64);
    await expect(
      engine.push(skillsDir, AGENT, request(name, files, "absent", { verification: proof })),
    ).rejects.toMatchObject({ code: "verification_gate_failed", status: 422 });
    await expect(readFile(path.join(skillsDir, name, "SKILL.md"))).rejects.toThrow();
  });

  it("refuses a push whose base_hashes no longer describe the disk", async () => {
    const name = "review-helper";
    const current = filesOf(name, "on-disk");
    await install(name, current);
    const next = filesOf(name, "incoming");
    await expect(
      engine.push(skillsDir, AGENT, request(name, next, "absent")),
    ).rejects.toMatchObject({
      code: "skill_conflict_detected",
      status: 409,
    });
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(
      current["SKILL.md"],
    );
  });

  it("writes a new Skill addressed as absent, then replays or conflicts on request_id", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const body = request(name, files, "absent", { request_id: "req-1" });
    const written = await engine.push(skillsDir, AGENT, body);
    expect(written.applied).toEqual([name]);
    expect(written.backup_id).toMatch(/^bak_/);
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);

    const replay = await engine.push(skillsDir, AGENT, body);
    expect(replay.already_applied).toBe(true);
    expect(replay.backup_id).toBe(written.backup_id);

    const other = filesOf(name, "different");
    await expect(
      engine.push(skillsDir, AGENT, request(name, other, hashOf(files), { request_id: "req-1" })),
    ).rejects.toMatchObject({ code: "request_id_conflict", status: 409 });
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
  });

  it("replies with the stored receipt after the process reopens the same state.db", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const body = request(name, files, "absent", { request_id: "req-restart" });
    const written = await engine.push(skillsDir, AGENT, body);
    db.close();
    db = openAdapterDatabase(stateDir);
    engine = createSkillEngine({ db, sourceId: SOURCE, harnessType: "penguin" });
    const replay = await engine.push(skillsDir, AGENT, body);
    expect(replay.already_applied).toBe(true);
    expect(replay.backup_id).toBe(written.backup_id);
  });

  it("previews a dry run without writing the Skill or consuming the request_id", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const body = request(name, files, "absent", { request_id: "req-dry", dry_run: true });
    const preview = await engine.push(skillsDir, AGENT, body);
    expect(preview.applied).toEqual([name]);
    expect(preview.backup_id).toBeUndefined();
    expect(preview.diffs[0]?.added).toContain("SKILL.md");
    await expect(readFile(path.join(skillsDir, name, "SKILL.md"))).rejects.toThrow();

    const written = await engine.push(skillsDir, AGENT, { ...body, dry_run: false });
    expect(written.applied).toEqual([name]);
    expect(written.backup_id).toMatch(/^bak_/);
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
  });

  it("rolls a new Skill back, replays already_restored, and frees the request_id", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const pushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, files, "absent", { request_id: "req-rb" }),
    );
    const rolled = await engine.rollback(
      {
        backup_id: pushed.backup_id,
        expected_current_hashes: { [name]: hashOf(files) },
      },
      async () => skillsDir,
      AGENT,
    );
    expect(rolled.removed).toEqual([name]);
    expect(rolled.current_hashes[name]).toBe("absent");
    await expect(readFile(path.join(skillsDir, name, "SKILL.md"))).rejects.toThrow();

    const again = await engine.rollback(
      { backup_id: pushed.backup_id, expected_current_hashes: { [name]: "not-the-bytes" } },
      async () => skillsDir,
      AGENT,
    );
    expect(again.already_restored).toBe(true);

    const rewritten = await engine.push(
      skillsDir,
      AGENT,
      request(name, files, "absent", { request_id: "req-rb" }),
    );
    expect(rewritten.applied).toEqual([name]);
    expect(rewritten.already_applied).toBeUndefined();
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(files["SKILL.md"]);
  });

  it("restores the previous bytes of a Skill the push replaced", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const pushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, after, hashOf(before), { request_id: "req-replace" }),
    );
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
    const backup = await readFile(
      path.join(skillsDir, ".rsi-backups", pushed.backup_id!, name, "SKILL.md"),
      "utf8",
    );
    expect(backup).toBe(before["SKILL.md"]);

    await engine.rollback(
      { backup_id: pushed.backup_id, expected_current_hashes: { [name]: hashOf(after) } },
      async () => skillsDir,
      AGENT,
    );
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
  });

  it("pulls installed Skills and skips dot directories", async () => {
    const name = "review-helper";
    await install(name, filesOf(name));
    await install(".rsi-staging", { "SKILL.md": skillMd("hidden") });
    const pulled = await engine.pull(skillsDir, {});
    expect(pulled.skills.map((skill) => skill.name)).toEqual([name]);
    expect(pulled.skills[0]?.content_sha256).toBe(hashOf(filesOf(name)));
  });
});
