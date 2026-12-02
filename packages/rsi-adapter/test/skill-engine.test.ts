/**
 * The Skill engine's observable contract:
 * - Given an invalid, unsigned, untrusted, or tampered VerificationProof when trusted keys are
 *   configured, push refuses with 422 verification_gate_failed and leaves the disk untouched.
 * - Given trustedProofKeys with requireProofSignature=false, push accepts unsigned or validly
 *   signed proofs while still rejecting invalid signatures.
 * - Given stale base_hashes, push refuses with 409 skill_conflict_detected; given a new Skill
 *   addressed as absent, push writes atomically and replays/conflicts on request_id across
 *   database reopens.
 * - Given dry_run=true, push previews diffs without mutating disk or consuming request_id.
 * - Given backups and locks isolated to <stateDir>, neither .rsi-backups nor .rsi-locks is
 *   created inside skillsDir, and two agents sharing a skill name remain isolated.
 * - Given a tampered or symlinked backup directory, rollback refuses with rollback_failed before
 *   touching the installed Skill.
 * - Given a crash before, mid-way through, or after rollback disk swap (simulated via persisted
 *   pending rollback intents), reconcile() and subsequent push/rollback recover deterministically.
 * - Given a push that crashed after its rename or before it (simulated via persisted pending push
 *   intents), reconcile() and retries finalize or abort the intent so backup_id is not lost.
 */
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeEvaluationId,
  computeProofSha256,
  computeSkillBundleSha256,
  generateProofKeyPair,
  signVerificationProof,
  type SkillBundle,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { createSkillEngine, payloadSha256, type SkillEngine } from "../src/skills/engine.js";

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
    engine = createSkillEngine({ db, stateDir, sourceId: SOURCE, harnessType: "penguin" });
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  const filesOf = (name: string, body = "hello") => ({ "SKILL.md": skillMd(name, body) });

  async function install(
    name: string,
    files: Record<string, string>,
    dir = skillsDir,
  ): Promise<void> {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(dir, name, ...rel.split("/"));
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

  /**
   * Recreates what a push leaves behind when the process dies after the intent is durable:
   * the backup on disk, the crash-time staging root, and the pending intent row. `layout`
   * selects the crash window: after `rename(stagingDir, targetDir)` ("renamed"), before
   * `rename(targetDir, displacedDir)` ("staged"), or between the two renames
   * ("between-renames", where the target is missing).
   */
  async function stagePushCrash(args: {
    name: string;
    before: Record<string, string>;
    after: Record<string, string>;
    backupId: string;
    requestId: string;
    intentId: string;
    body: ReturnType<typeof request>;
    layout: "renamed" | "staged" | "between-renames";
  }): Promise<void> {
    const { name, before, after, backupId } = args;
    const previousHash = hashOf(before);
    const appliedHash = hashOf(after);
    const stagingRoot = path.join(skillsDir, ".rsi-staging", backupId);
    await install(name, before, path.join(stateDir, "backups", backupId));
    if (args.layout === "renamed") {
      await install(name, after);
      await install(name, before, path.join(stagingRoot, "__displaced__"));
    } else if (args.layout === "between-renames") {
      await install(name, after, stagingRoot);
      await install(name, before, path.join(stagingRoot, "__displaced__"));
    } else {
      await install(name, after, stagingRoot);
    }
    db.skills.beginPushIntent({
      intentId: args.intentId,
      sourceId: SOURCE,
      agentId: AGENT,
      requestId: args.requestId,
      epoch: db.skills.epoch(SOURCE, AGENT),
      payloadSha256: payloadSha256({
        agent_id: AGENT,
        mode: "merge",
        skills: [{ name, content_sha256: appliedHash }],
        base_hashes: { [name]: previousHash },
        verification_sha256: args.body.verification.proof_sha256,
        rollout_stage: "canary",
      }),
      skillsDir,
      backupId,
      manifest: [
        {
          name,
          existedBefore: true,
          previousHash,
          appliedHash,
          backupDirRel: `backups/${backupId}/${name}`,
          backupRoot: "state_dir",
        },
      ],
      response: {
        backup_id: backupId,
        applied: [name],
        skipped: [],
        conflicts: [],
        diffs: [],
        bundle_hashes: { [name]: appliedHash },
        trust_state: "active",
      },
      createdAt: "2026-12-03T00:00:00.000Z",
    });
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

  it("enforces Ed25519 signatures when trustedProofKeys are configured", async () => {
    const key1 = generateProofKeyPair();
    const key2 = generateProofKeyPair();
    const other = generateProofKeyPair();
    const key1Id = "k-2026-01";
    const key2Id = "k-2026-02";
    const otherId = "k-rogue";
    const signedEngine = createSkillEngine({
      db,
      stateDir,
      sourceId: SOURCE,
      harnessType: "penguin",
      trustedProofKeys: {
        [key1Id]: key1.publicKeyBase64Url,
        [key2Id]: key2.publicKeyPem,
      },
    });

    const name = "review-helper";
    const v1 = filesOf(name, "v1");
    const unsignedProof = proofFor({ name, base: "absent", candidate: hashOf(v1) });

    await expect(
      signedEngine.push(
        skillsDir,
        AGENT,
        request(name, v1, "absent", { verification: unsignedProof }),
      ),
    ).rejects.toMatchObject({
      code: "verification_gate_failed",
      status: 422,
      details: { step: "2", reason: "proof_signature_missing" },
    });

    const rogueProof = signVerificationProof(unsignedProof, {
      key_id: otherId,
      privateKey: other.privateKeyPem,
    });
    await expect(
      signedEngine.push(
        skillsDir,
        AGENT,
        request(name, v1, "absent", { verification: rogueProof }),
      ),
    ).rejects.toMatchObject({
      code: "verification_gate_failed",
      status: 422,
      details: { step: "2", reason: "proof_key_untrusted" },
    });

    const validProof1 = signVerificationProof(unsignedProof, {
      key_id: key1Id,
      privateKey: key1.privateKeyPem,
    });
    const tamperedBytes = Buffer.from(validProof1.signature!.value, "base64url");
    tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 0xff;
    const tamperedProof: VerificationProof = {
      ...validProof1,
      signature: { ...validProof1.signature!, value: tamperedBytes.toString("base64url") },
    };
    await expect(
      signedEngine.push(
        skillsDir,
        AGENT,
        request(name, v1, "absent", { verification: tamperedProof }),
      ),
    ).rejects.toMatchObject({
      code: "verification_gate_failed",
      status: 422,
      details: { step: "2", reason: "proof_signature_invalid" },
    });
    await expect(readFile(path.join(skillsDir, name, "SKILL.md"))).rejects.toThrow();

    const first = await signedEngine.push(
      skillsDir,
      AGENT,
      request(name, v1, "absent", { request_id: "req-k1", verification: validProof1 }),
    );
    expect(first.applied).toEqual([name]);

    const v2 = filesOf(name, "v2");
    const validProof2 = signVerificationProof(
      proofFor({ name, base: hashOf(v1), candidate: hashOf(v2) }),
      { key_id: key2Id, privateKey: key2.privateKeyPem },
    );
    const second = await signedEngine.push(
      skillsDir,
      AGENT,
      request(name, v2, hashOf(v1), { request_id: "req-k2", verification: validProof2 }),
    );
    expect(second.applied).toEqual([name]);
  });

  it("supports soft rollout (requireProofSignature=false) and fails closed with empty trusted keys", async () => {
    const trusted = generateProofKeyPair();
    const rogue = generateProofKeyPair();
    const trustedId = "k-soft";
    const rogueId = "k-rogue";
    const softEngine = createSkillEngine({
      db,
      stateDir,
      sourceId: SOURCE,
      harnessType: "penguin",
      trustedProofKeys: { [trustedId]: trusted.publicKeyBase64Url },
      requireProofSignature: false,
    });

    const name = "soft-skill";
    const v1 = filesOf(name, "v1");
    await expect(
      softEngine.push(
        skillsDir,
        AGENT,
        request(name, v1, "absent", { request_id: "req-unsigned" }),
      ),
    ).resolves.toMatchObject({ applied: [name] });

    const v2 = filesOf(name, "v2");
    const rogueSigned = signVerificationProof(
      proofFor({ name, base: hashOf(v1), candidate: hashOf(v2) }),
      { key_id: rogueId, privateKey: rogue.privateKeyPem },
    );
    await expect(
      softEngine.push(
        skillsDir,
        AGENT,
        request(name, v2, hashOf(v1), { request_id: "req-rogue", verification: rogueSigned }),
      ),
    ).rejects.toMatchObject({
      code: "verification_gate_failed",
      status: 422,
      details: { reason: "proof_key_untrusted" },
    });

    const trustedSigned = signVerificationProof(
      proofFor({ name, base: hashOf(v1), candidate: hashOf(v2) }),
      { key_id: trustedId, privateKey: trusted.privateKeyPem },
    );
    await expect(
      softEngine.push(
        skillsDir,
        AGENT,
        request(name, v2, hashOf(v1), { request_id: "req-trusted", verification: trustedSigned }),
      ),
    ).resolves.toMatchObject({ applied: [name] });

    const strictEmptyEngine = createSkillEngine({
      db,
      stateDir,
      sourceId: SOURCE,
      harnessType: "penguin",
      trustedProofKeys: {},
      requireProofSignature: true,
    });
    const v3 = filesOf(name, "v3");
    await expect(
      strictEmptyEngine.push(
        skillsDir,
        AGENT,
        request(name, v3, hashOf(v2), { request_id: "req-empty-keys" }),
      ),
    ).rejects.toMatchObject({
      code: "verification_gate_failed",
      status: 422,
      details: { reason: "proof_signature_missing" },
    });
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
    engine = createSkillEngine({ db, stateDir, sourceId: SOURCE, harnessType: "penguin" });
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

  it("stores backups and locks in stateDir rather than skillsDir, isolates agents, and restores bytes", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    const otherSkillsDir = path.join(root, "skills-agent-2");
    await mkdir(otherSkillsDir, { recursive: true });
    await install(name, before);
    await install(name, before, otherSkillsDir);

    const [pushed1, pushed2] = await Promise.all([
      engine.push(skillsDir, AGENT, request(name, after, hashOf(before), { request_id: "req-a1" })),
      engine.push(
        otherSkillsDir,
        "agent-2",
        request(name, after, hashOf(before), {
          request_id: "req-a2",
          verification: proofFor({
            name,
            base: hashOf(before),
            candidate: hashOf(after),
            agentId: "agent-2",
          }),
        }),
      ),
    ]);
    expect(pushed1.applied).toEqual([name]);
    expect(pushed2.applied).toEqual([name]);
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
    expect(await readFile(path.join(otherSkillsDir, name, "SKILL.md"), "utf8")).toBe(
      after["SKILL.md"],
    );

    const backup = await readFile(
      path.join(stateDir, "backups", pushed1.backup_id!, name, "SKILL.md"),
      "utf8",
    );
    expect(backup).toBe(before["SKILL.md"]);
    await expect(lstat(path.join(skillsDir, ".rsi-backups"))).rejects.toThrow();
    await expect(lstat(path.join(skillsDir, ".rsi-locks"))).rejects.toThrow();
    expect((await lstat(path.join(stateDir, "locks"))).isDirectory()).toBe(true);

    await engine.rollback(
      { backup_id: pushed1.backup_id, expected_current_hashes: { [name]: hashOf(after) } },
      async () => skillsDir,
      AGENT,
    );
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
    await expect(lstat(path.join(stateDir, "backups", pushed1.backup_id!))).rejects.toThrow();
  });

  it("refuses rollback cleanly if backup bytes were tampered with or replaced by a symlink", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const pushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, after, hashOf(before), { request_id: "req-tamper" }),
    );
    const backupSkillDir = path.join(stateDir, "backups", pushed.backup_id!, name);
    await writeFile(path.join(backupSkillDir, "SKILL.md"), skillMd(name, "tampered"));

    await expect(
      engine.rollback(
        { backup_id: pushed.backup_id, expected_current_hashes: { [name]: hashOf(after) } },
        async () => skillsDir,
        AGENT,
      ),
    ).rejects.toMatchObject({ code: "rollback_failed", status: 500 });
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);

    const outsideDir = path.join(root, "outside");
    await mkdir(outsideDir, { recursive: true });
    await writeFile(path.join(outsideDir, "SKILL.md"), before["SKILL.md"]);
    await rm(backupSkillDir, { recursive: true, force: true });
    await symlink(outsideDir, backupSkillDir, process.platform === "win32" ? "junction" : "dir");

    await expect(
      engine.rollback(
        { backup_id: pushed.backup_id, expected_current_hashes: { [name]: hashOf(after) } },
        async () => skillsDir,
        AGENT,
      ),
    ).rejects.toMatchObject({ code: "rollback_failed", status: 500 });
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
  });

  it("reconciles a rollback that crashed after disk swap before DB commit", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const pushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, after, hashOf(before), { request_id: "req-crash-after" }),
    );
    const intentId = "rbi_crash_after";
    const parkingDir = path.join(skillsDir, ".rsi-staging", `rb-${intentId}`);
    await mkdir(path.join(parkingDir, "__parked__", name), { recursive: true });
    db.skills.beginRollbackIntent({
      intentId,
      backupId: pushed.backup_id!,
      sourceId: SOURCE,
      agentId: AGENT,
      skillsDir,
      names: [name],
      expectedHashes: { [name]: hashOf(after) },
      parkingDir,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    // Simulate completed disk swap without DB commit.
    await writeFile(path.join(skillsDir, name, "SKILL.md"), before["SKILL.md"]);

    db.close();
    db = openAdapterDatabase(stateDir);
    engine = createSkillEngine({ db, stateDir, sourceId: SOURCE, harnessType: "penguin" });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [intentId], aborted: [], failed: [] });
    expect(db.skills.rollbackIntent(intentId)?.status).toBe("completed");
    expect(db.skills.backup(pushed.backup_id!)?.restoredAt).not.toBeNull();
    expect(db.skills.epoch(SOURCE, AGENT)).toBe(1);
    await expect(lstat(parkingDir)).rejects.toThrow();
    await expect(lstat(path.join(stateDir, "backups", pushed.backup_id!))).rejects.toThrow();

    const replay = await engine.rollback(
      { backup_id: pushed.backup_id, expected_current_hashes: { [name]: hashOf(after) } },
      async () => skillsDir,
      AGENT,
    );
    expect(replay.already_restored).toBe(true);

    const repushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, after, hashOf(before), { request_id: "req-crash-after" }),
    );
    expect(repushed.applied).toEqual([name]);
    expect(repushed.already_applied).toBeUndefined();
  });

  it("reconciles a mid-swap crash where the current Skill was parked and commits on restart", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const pushed = await engine.push(
      skillsDir,
      AGENT,
      request(name, after, hashOf(before), { request_id: "req-mid-swap" }),
    );
    const intentId = "rbi_mid_swap";
    const parkingDir = path.join(skillsDir, ".rsi-staging", `rb-${intentId}`);
    const parkedSkill = path.join(parkingDir, "__parked__", name);
    await mkdir(parkedSkill, { recursive: true });
    await writeFile(path.join(parkedSkill, "SKILL.md"), after["SKILL.md"]);
    db.skills.beginRollbackIntent({
      intentId,
      backupId: pushed.backup_id!,
      sourceId: SOURCE,
      agentId: AGENT,
      skillsDir,
      names: [name],
      expectedHashes: { [name]: hashOf(after) },
      parkingDir,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    // Simulate crash right after targetDir was parked and before backup was moved in.
    await rm(path.join(skillsDir, name), { recursive: true, force: true });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [intentId], aborted: [], failed: [] });
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
    expect(db.skills.rollbackIntent(intentId)?.status).toBe("completed");
    await expect(lstat(parkingDir)).rejects.toThrow();
  });

  it("reconciles an absent-skill deletion crash after removal and aborts a pre-swap crash automatically before push", async () => {
    const newSkill = "fresh-skill";
    const freshFiles = filesOf(newSkill, "fresh");
    const pushedNew = await engine.push(
      skillsDir,
      AGENT,
      request(newSkill, freshFiles, "absent", { request_id: "req-del-crash" }),
    );
    const delIntentId = "rbi_del_after";
    const delParking = path.join(skillsDir, ".rsi-staging", `rb-${delIntentId}`);
    await mkdir(delParking, { recursive: true });
    db.skills.beginRollbackIntent({
      intentId: delIntentId,
      backupId: pushedNew.backup_id!,
      sourceId: SOURCE,
      agentId: AGENT,
      skillsDir,
      names: [newSkill],
      expectedHashes: { [newSkill]: hashOf(freshFiles) },
      parkingDir: delParking,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    await rm(path.join(skillsDir, newSkill), { recursive: true, force: true });

    const reconciledDel = await engine.reconcile();
    expect(reconciledDel).toEqual({ completed: [delIntentId], aborted: [], failed: [] });
    expect(db.skills.rollbackIntent(delIntentId)?.status).toBe("completed");

    // Pre-swap crash on another skill: push triggers auto-reconcile and aborts without losing backup.
    const kept = "kept-skill";
    const before = filesOf(kept, "before");
    const after = filesOf(kept, "after");
    await install(kept, before);
    const pushedKept = await engine.push(
      skillsDir,
      AGENT,
      request(kept, after, hashOf(before), { request_id: "req-preswap" }),
    );
    const abortIntentId = "rbi_pre_swap";
    const abortParking = path.join(skillsDir, ".rsi-staging", `rb-${abortIntentId}`);
    await mkdir(abortParking, { recursive: true });
    db.skills.beginRollbackIntent({
      intentId: abortIntentId,
      backupId: pushedKept.backup_id!,
      sourceId: SOURCE,
      agentId: AGENT,
      skillsDir,
      names: [kept],
      expectedHashes: { [kept]: hashOf(after) },
      parkingDir: abortParking,
      createdAt: "2026-12-02T00:00:01.000Z",
    });

    // Without calling reconcile() manually, a subsequent push or rollback clears the pre-swap intent.
    const pushedThird = await engine.push(
      skillsDir,
      AGENT,
      request("other-skill", filesOf("other-skill"), "absent", { request_id: "req-other" }),
    );
    expect(pushedThird.applied).toEqual(["other-skill"]);
    expect(db.skills.rollbackIntent(abortIntentId)?.status).toBe("aborted");
    await expect(lstat(abortParking)).rejects.toThrow();

    // Backup from pushedKept is still intact so a subsequent rollback succeeds.
    const rolledKept = await engine.rollback(
      { backup_id: pushedKept.backup_id, expected_current_hashes: { [kept]: hashOf(after) } },
      async () => skillsDir,
      AGENT,
    );
    expect(rolledKept.restored).toEqual([kept]);
    expect(await readFile(path.join(skillsDir, kept, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
  });

  it("finalizes a push intent left by a crash after rename when the same request_id retries", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const backupId = "bak_after_rename";
    const requestId = "req-after-rename";
    const intentId = "psi_after_rename";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "renamed",
    });

    const retried = await engine.push(skillsDir, AGENT, body);
    expect(retried).toEqual({
      backup_id: backupId,
      applied: [name],
      skipped: [],
      conflicts: [],
      diffs: [],
      bundle_hashes: { [name]: hashOf(after) },
      trust_state: "active",
      already_applied: true,
    });
    expect(db.skills.pushIntent(intentId)?.status).toBe("completed");
    expect(
      db.skills.receipt(SOURCE, AGENT, requestId, db.skills.epoch(SOURCE, AGENT))?.response
        .backup_id,
    ).toBe(backupId);
  });

  it("reconciles a crashed push intent at startup and the later replay keeps its backup_id", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const backupId = "bak_startup_reconcile";
    const requestId = "req-startup-reconcile";
    const intentId = "psi_startup_reconcile";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "renamed",
    });

    db.close();
    db = openAdapterDatabase(stateDir);
    engine = createSkillEngine({ db, stateDir, sourceId: SOURCE, harnessType: "penguin" });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [intentId], aborted: [], failed: [] });
    expect(db.skills.pushIntent(intentId)?.status).toBe("completed");
    expect(
      db.skills.receipt(SOURCE, AGENT, requestId, db.skills.epoch(SOURCE, AGENT))?.response
        .backup_id,
    ).toBe(backupId);
    await expect(lstat(path.join(skillsDir, ".rsi-staging", backupId))).rejects.toThrow();

    const replay = await engine.push(skillsDir, AGENT, body);
    expect(replay.already_applied).toBe(true);
    expect(replay.backup_id).toBe(backupId);
    expect(replay.applied).toEqual([name]);
  });

  it("aborts a push intent whose rename never happened so a retry applies with a fresh backup", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    await install(name, before);
    const backupId = "bak_pre_rename";
    const requestId = "req-pre-rename";
    const intentId = "psi_pre_rename";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "staged",
    });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [], aborted: [intentId], failed: [] });
    expect(db.skills.pushIntent(intentId)?.status).toBe("aborted");
    await expect(lstat(path.join(skillsDir, ".rsi-staging", backupId))).rejects.toThrow();
    await expect(lstat(path.join(stateDir, "backups", backupId))).rejects.toThrow();
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);

    const retried = await engine.push(skillsDir, AGENT, body);
    expect(retried.already_applied).toBeUndefined();
    expect(retried.applied).toEqual([name]);
    expect(retried.backup_id).toMatch(/^bak_/);
    expect(retried.backup_id).not.toBe(backupId);
    expect(db.skills.pendingPushIntents()).toEqual([]);
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
  });

  it("finishes a push that crashed between displacing the old Skill and moving the candidate in", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    const backupId = "bak_between_renames";
    const requestId = "req-between-renames";
    const intentId = "psi_between_renames";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "between-renames",
    });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [intentId], aborted: [], failed: [] });
    expect(db.skills.pushIntent(intentId)?.status).toBe("completed");
    expect(
      db.skills.receipt(SOURCE, AGENT, requestId, db.skills.epoch(SOURCE, AGENT))?.response
        .backup_id,
    ).toBe(backupId);
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(after["SKILL.md"]);
    await expect(lstat(path.join(skillsDir, ".rsi-staging", backupId))).rejects.toThrow();
  });

  it("undoes a mid-swap push crash when only the displaced previous bytes survived", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    const backupId = "bak_between_undo";
    const requestId = "req-between-undo";
    const intentId = "psi_between_undo";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "between-renames",
    });
    await rm(path.join(skillsDir, ".rsi-staging", backupId, name), {
      recursive: true,
      force: true,
    });

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({ completed: [], aborted: [intentId], failed: [] });
    expect(db.skills.pushIntent(intentId)?.status).toBe("aborted");
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(before["SKILL.md"]);
    await expect(lstat(path.join(skillsDir, ".rsi-staging", backupId))).rejects.toThrow();
    await expect(lstat(path.join(stateDir, "backups", backupId))).rejects.toThrow();
  });

  it("refuses a mid-swap push crash when the target holds unexpected bytes", async () => {
    const name = "review-helper";
    const before = filesOf(name, "before");
    const after = filesOf(name, "after");
    const unexpected = filesOf(name, "someone-else");
    const backupId = "bak_between_conflict";
    const requestId = "req-between-conflict";
    const intentId = "psi_between_conflict";
    const body = request(name, after, hashOf(before), { request_id: requestId });
    await stagePushCrash({
      name,
      before,
      after,
      backupId,
      requestId,
      intentId,
      body,
      layout: "between-renames",
    });
    await install(name, unexpected);

    const reconciled = await engine.reconcile();
    expect(reconciled).toEqual({
      completed: [],
      aborted: [],
      failed: [{ intentId, backupId, reason: "conflict" }],
    });
    expect(db.skills.pushIntent(intentId)?.status).toBe("pending");
    expect(await readFile(path.join(skillsDir, name, "SKILL.md"), "utf8")).toBe(
      unexpected["SKILL.md"],
    );
  });

  it("leaves no pending push intent and a receipt with backup_id after a normal push", async () => {
    const name = "review-helper";
    const files = filesOf(name);
    const requestId = "req-normal-intent";
    const written = await engine.push(
      skillsDir,
      AGENT,
      request(name, files, "absent", { request_id: requestId }),
    );
    expect(written.applied).toEqual([name]);
    expect(written.backup_id).toMatch(/^bak_/);
    expect(db.skills.pendingPushIntents()).toEqual([]);
    expect(db.skills.pendingPushIntents({ sourceId: SOURCE, agentId: AGENT })).toEqual([]);
    const epoch = db.skills.epoch(SOURCE, AGENT);
    expect(db.skills.receipt(SOURCE, AGENT, requestId, epoch)?.response.backup_id).toBe(
      written.backup_id,
    );
    const intent = db.skills.pushIntentFor(SOURCE, AGENT, requestId, epoch);
    expect(intent?.status).toBe("completed");
    expect(intent?.backupId).toBe(written.backup_id);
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
