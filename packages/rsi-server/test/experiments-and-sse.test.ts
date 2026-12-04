/**
 * Four-stage experiment orchestration, SSE streaming, ETag caching, writeback/rollback gates, and
 * push-only proof-bundle export:
 * - Given an imported official Benchmark and bidirectional Source, POST /stages/auto/run returns
 *   202 + run_id, streams SSE events through run.completed, locks split (409 on subsequent PATCH),
 *   and serves lightweight overview with ETag / 304 without embedding full AMSP records.
 * - Given an experiment whose active run appears, GET /experiments/:id returns a new ETag and only
 *   then answers 304 for the new validator.
 * - Given two experiments on one Benchmark, each PATCHed split is stored per experiment; empty
 *   splits and one-case benchmarks are rejected, and split/deploy are refused during a run.
 * - Given an experiment referencing a Benchmark, re-importing the same id is refused with 409
 *   benchmark_in_use while an unreferenced Benchmark may be overwritten.
 * - Given a Benchmark changed on disk after experiment creation, stage runs, deploy, and
 *   proof-bundle export return 409 benchmark_drift, and an auto run stops between stages.
 * - Given an approved round, POST /deploy validates candidate_hash, calls L2 /v1/skills/push with
 *   an Ed25519-signed VerificationProof verified using GET /admin/v1/proof-keys, records audit log,
 *   and POST /sources/:id/skills/rollback restores via L2 and audits.
 * - Given regressions on holdout evaluation, deploy with skills:deploy_approved is refused (422)
 *   until a token with skills:override supplies an override reason.
 * - Given a denied deploy/override and a failed rollback, audit rows record denied/failed with the
 *   error code and override details; a successful override records its reason and acknowledged
 *   regressions, and run events carry the acting actor and token id.
 * - Given a push-only Source, deploy and rollback return 409 push_only_source, rollback is audited
 *   as denied, and POST /proof-bundle exports a signed SkillBundle + VerificationProof package.
 * - Given another Project's or another Agent's console token, reading experiment overview, SSE, or
 *   triggering deploy is denied (404 / 403).
 */
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
  computeSkillBundleSha256,
  DOMAIN_NAMES,
  RsiError,
  verifyVerificationProof,
  type ProofDataCoverage,
  type SkillBundle,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { hashBenchmarkDirectory } from "../src/benchmarks/format.js";
import type { AdapterClient } from "../src/client/adapter-client.js";
import type { ExperimentDrivers } from "../src/experiments/engine.js";
import { ProofKeyStore } from "../src/proof/key-store.js";
import {
  admin,
  fakeExperimentDrivers,
  NOW,
  openStack,
  recordsOf,
  snapshotPush,
} from "./helpers.js";

function bearer(token: string, json = false): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}

function makeSkillBundle(name: string, body: string): SkillBundle {
  const md = `---\nname: ${name}\ndescription: test\n---\n\n${body}\n`;
  return {
    name,
    kind: "skill",
    content_sha256: computeSkillBundleSha256([
      { rel_path: "SKILL.md", bytes: Buffer.from(md, "utf8") },
    ]),
    files: [{ rel_path: "SKILL.md", encoding: "utf8", content: md }],
  };
}

async function readSse(
  res: Response,
): Promise<Array<{ id: string; event: string; data: Record<string, unknown> }>> {
  const text = await res.text();
  const events: Array<{ id: string; event: string; data: Record<string, unknown> }> = [];
  for (const block of text.split("\n\n")) {
    const trimmed = block.trim();
    if (trimmed === "") continue;
    let id = "";
    let event = "";
    let data = "{}";
    for (const line of trimmed.split("\n")) {
      if (line.startsWith("id:")) id = line.slice(3).trim();
      else if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data = line.slice(5).trim();
    }
    events.push({ id, event, data: JSON.parse(data) as Record<string, unknown> });
  }
  return events;
}

describe("experiments, SSE, writeback gates, and multi-tenant isolation", () => {
  const stacks: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (stacks.length > 0) await stacks.pop()!.close();
  });

  const guardPayload = {
    format: "official",
    benchmark_id: "bench-guard",
    files: [
      {
        rel_path: "benchmark_config.toml",
        content: 'id = "bench-guard"\ntitle = "Guard"\nstatus = "published"\nruns = 2\n',
      },
      { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
      { rel_path: "CASE-002-b/statement/README.md", content: "B\n" },
    ],
  };

  async function openGuardStack(drivers?: Partial<ExperimentDrivers>) {
    const stack = await openStack(
      () => NOW,
      drivers === undefined ? {} : { experimentDrivers: drivers },
    );
    stacks.push(stack);
    await admin(stack.app, "/admin/v1/sources", {
      method: "POST",
      body: JSON.stringify({
        source_id: "src-guard",
        project_id: "p1",
        harness_type: "codex",
        connection_modes: ["push"],
      }),
    });
    const conRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", name: "guard-console" }),
    });
    const con = ((await conRes.json()) as { secret: string }).secret;
    return { stack, con };
  }

  function importGuardBenchmark(stack: Awaited<ReturnType<typeof openStack>>, con: string) {
    return stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify(guardPayload),
    });
  }

  async function readGuardBenchmark(stack: Awaited<ReturnType<typeof openStack>>, con: string) {
    const res = await stack.app.request("/console/v1/benchmarks/bench-guard", {
      headers: bearer(con),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as { benchmark: { content_sha256: string } };
  }

  async function createGuardExperiment(stack: Awaited<ReturnType<typeof openStack>>, con: string) {
    const res = await stack.app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        source_id: "src-guard",
        benchmark_id: "bench-guard",
        skill_name: "helper",
      }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { experiment: { exp_id: string } }).experiment.exp_id;
  }

  it("runs full 4-stage auto loop via SSE, enforces ETag/split lock, verifies L2 push & rollback end-to-end, and isolates tenants", async () => {
    const proofKeys = ProofKeyStore.createEphemeral(() => NOW);
    const trustedPublicKeys = proofKeys.publicKeyMap();
    const baseBundle = makeSkillBundle("review-helper", "baseline skill");
    const pushedRecords: Array<{ verification: VerificationProof; request_id: string }> = [];
    const rolledBackIds: string[] = [];

    // Mock L2 adapter enforcing Ed25519 signature verification using L3's public keys.
    const l2Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        if (req.headers.authorization !== "Bearer l2-secret") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: {
                code: "unauthorized",
                message: "bad token",
                phase: "discovery",
                retryable: false,
                repair_hint: "token",
              },
            }),
          );
          return;
        }
        const raw = Buffer.concat(chunks).toString("utf8");
        const body = raw === "" ? {} : (JSON.parse(raw) as Record<string, unknown>);
        if (req.url === "/v1/info") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ source_id: "src-bi" }));
          return;
        }
        if (req.url === "/v1/skills/pull") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ pulled_at: NOW.toISOString(), skills: [baseBundle] }));
          return;
        }
        if (req.url === "/v1/skills/push") {
          const skills = body.skills as SkillBundle[];
          const verification = body.verification as VerificationProof;
          const verdict = verifyVerificationProof(verification, {
            target: { agent_id: "agent-1", source_id: "src-bi", harness_type: "penguin" },
            skills: [{ name: skills[0]!.name, bundle_sha256: skills[0]!.content_sha256 }],
            base_hashes: body.base_hashes as Record<string, string>,
            trusted_keys: trustedPublicKeys,
            require_signature: true,
          });
          if (!verdict.ok) {
            res.writeHead(422, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                error: {
                  code: "verification_gate_failed",
                  message: verdict.reason,
                  phase: "push",
                  retryable: false,
                  repair_hint: "proof",
                },
              }),
            );
            return;
          }
          pushedRecords.push({
            verification,
            request_id: String(body.request_id),
          });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              backup_id: "bak_e2e_1",
              applied: [skills[0]!.name],
              skipped: [],
              conflicts: [],
              diffs: [],
              bundle_hashes: { [skills[0]!.name]: skills[0]!.content_sha256 },
              trust_state: "active",
            }),
          );
          return;
        }
        if (req.url === "/v1/skills/rollback") {
          if (body.backup_id === "missing-backup") {
            res.writeHead(404, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                error: {
                  code: "backup_not_found",
                  message: "No such backup.",
                  phase: "rollback",
                  retryable: false,
                  repair_hint: "backup",
                },
              }),
            );
            return;
          }
          rolledBackIds.push(String(body.backup_id));
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              restored: ["review-helper"],
              removed: [],
              current_hashes: { "review-helper": baseBundle.content_sha256 },
              trust_state: "active",
            }),
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    await new Promise<void>((resolve) => l2Server.listen(0, "127.0.0.1", resolve));
    const l2Port = (l2Server.address() as AddressInfo).port;

    try {
      const stack = await openStack(() => NOW, { proofKeys });
      stacks.push(stack);

      // Register source src-bi in p1 / agent-1, plus a push-only source src-push in p1 / agent-1.
      expect(
        (
          await admin(stack.app, "/admin/v1/sources", {
            method: "POST",
            body: JSON.stringify({
              source_id: "src-bi",
              project_id: "p1",
              agent_id: "agent-1",
              harness_type: "penguin",
              access_level: "white_box",
              connection_modes: ["push", "pull"],
              endpoint_url: `http://127.0.0.1:${l2Port}`,
              control_token: "l2-secret",
            }),
          })
        ).status,
      ).toBe(201);

      // Import a real session (must NOT appear inside experiment overview response).
      await admin(stack.app, "/admin/v1/sessions/import", {
        method: "POST",
        body: JSON.stringify(
          snapshotPush(recordsOf("secret-amsp-transcript-marker"), {
            source_id: "src-bi",
            session_id: "sess-1",
          }),
        ),
      });

      const con1Res = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({ project_id: "p1", agent_id: "agent-1", name: "con-1" }),
      });
      const con1Body = (await con1Res.json()) as {
        secret: string;
        token: { token_id: string };
      };
      const con1 = con1Body.secret;
      const con1TokenId = con1Body.token.token_id;

      const conOverrideRes = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({
          project_id: "p1",
          agent_id: "agent-1",
          name: "con-override",
          scopes: [
            "experiment:read",
            "experiment:run",
            "skills:deploy_approved",
            "skills:override",
          ],
        }),
      });
      const conOverrideBody = (await conOverrideRes.json()) as {
        secret: string;
        token: { token_id: string };
      };
      const conOverride = conOverrideBody.secret;
      const conOverrideTokenId = conOverrideBody.token.token_id;

      const conReadOnlyRes = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({
          project_id: "p1",
          agent_id: "agent-1",
          name: "con-read-only",
          scopes: ["experiment:read"],
        }),
      });
      const conReadOnlyBody = (await conReadOnlyRes.json()) as {
        secret: string;
        token: { token_id: string };
      };
      const conReadOnly = conReadOnlyBody.secret;
      const conReadOnlyTokenId = conReadOnlyBody.token.token_id;

      const conOtherProjRes = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({ project_id: "p2", name: "con-p2" }),
      });
      const conOtherProj = ((await conOtherProjRes.json()) as { secret: string }).secret;

      const conOtherAgentRes = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({ project_id: "p1", agent_id: "agent-2", name: "con-a2" }),
      });
      const conOtherAgent = ((await conOtherAgentRes.json()) as { secret: string }).secret;

      // Import official 2-case benchmark.
      const benchmarkPayload = {
        format: "official",
        benchmark_id: "bench-e2e",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-e2e"\ntitle = "E2E Bench"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "Task A\n" },
          { rel_path: "CASE-001-a/rubric/README.md", content: "100 pts: A\n" },
          { rel_path: "CASE-002-b/statement/README.md", content: "Task B\n" },
          { rel_path: "CASE-002-b/rubric/README.md", content: "100 pts: B\n" },
        ],
      };
      const importRes = await stack.app.request("/console/v1/benchmarks/import", {
        method: "POST",
        headers: bearer(con1, true),
        body: JSON.stringify(benchmarkPayload),
      });
      expect(importRes.status).toBe(201);

      const caseRes = await stack.app.request("/console/v1/benchmarks/bench-e2e/cases/CASE-001-a", {
        headers: bearer(con1),
      });
      expect(caseRes.status).toBe(200);
      expect(await caseRes.json()).toMatchObject({
        benchmark_id: "bench-e2e",
        case: { case_id: "CASE-001-a", statement: "Task A\n" },
      });

      // Create experiment and trigger auto 4-stage run (202 Accepted).
      const expRes = await stack.app.request("/console/v1/experiments", {
        method: "POST",
        headers: bearer(con1, true),
        body: JSON.stringify({
          source_id: "src-bi",
          benchmark_id: "bench-e2e",
          skill_name: "review-helper",
          runs_per_case: 2,
        }),
      });
      expect(expRes.status).toBe(201);
      const expId = ((await expRes.json()) as { experiment: { exp_id: string } }).experiment.exp_id;

      const runRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
        { method: "POST", headers: bearer(con1) },
      );
      expect(runRes.status).toBe(202);
      const { run_id: runId } = (await runRes.json()) as { run_id: string; status: string };

      // Subscribe to SSE stream until run.completed finishes.
      const sseRes = await stack.app.request(`/console/v1/runs/${runId}/events`, {
        headers: bearer(con1),
      });
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
      const sseEvents = await readSse(sseRes);
      const names = sseEvents.map((e) => e.event);
      expect(names).toContain("run.started");
      expect(names).toContain("proof.issued");
      expect(names.at(-1)).toBe("run.completed");
      expect(sseEvents.find((e) => e.event === "run.started")?.data).toMatchObject({
        actor: `token:${con1TokenId}`,
        token_id: con1TokenId,
      });

      // Lightweight overview supports ETag + 304 and excludes full AMSP records.
      const ovRes = await stack.app.request(`/console/v1/experiments/${expId}`, {
        headers: bearer(con1),
      });
      expect(ovRes.status).toBe(200);
      const etag = ovRes.headers.get("etag")!;
      expect(etag).toBeTruthy();
      const ovText = await ovRes.text();
      expect(ovText).not.toContain("secret-amsp-transcript-marker");
      const ovJson = JSON.parse(ovText) as {
        experiment: {
          split_locked: boolean;
          rounds: Array<{ candidate_hash: string; gate_status: string; proof_sha256: string }>;
        };
      };
      expect(ovJson.experiment.split_locked).toBe(true);
      expect(ovJson.experiment.rounds[0]?.gate_status).toBe("approved");
      const candidateHash = ovJson.experiment.rounds[0]!.candidate_hash;

      const notMod = await stack.app.request(`/console/v1/experiments/${expId}`, {
        headers: { ...bearer(con1), "if-none-match": etag },
      });
      expect(notMod.status).toBe(304);

      // Split is locked once Stage 1 has run.
      const lockedSplit = await stack.app.request(`/console/v1/experiments/${expId}/split`, {
        method: "PATCH",
        headers: bearer(con1, true),
        body: JSON.stringify({ diagnostic: ["CASE-002-b"], holdout: ["CASE-001-a"] }),
      });
      expect(lockedSplit.status).toBe(409);

      // Multi-tenant isolation checks on experiment & SSE routes.
      expect(
        (
          await stack.app.request(`/console/v1/experiments/${expId}`, {
            headers: bearer(conOtherProj),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await stack.app.request(`/console/v1/experiments/${expId}`, {
            headers: bearer(conOtherAgent),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await stack.app.request(`/console/v1/runs/${runId}/events`, {
            headers: bearer(conOtherAgent),
          })
        ).status,
      ).toBe(403);

      // Mismatched candidate_hash refuses deploy; matching hash verifies on L2 and audits.
      const badDeploy = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(con1, true),
          body: JSON.stringify({ candidate_hash: "0".repeat(64) }),
        },
      );
      expect(badDeploy.status).toBe(409);

      // A token without skills:override is refused and the attempt is audited.
      const deniedOverride = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(con1, true),
          body: JSON.stringify({
            candidate_hash: candidateHash,
            override: { reason: "force" },
          }),
        },
      );
      expect(deniedOverride.status).toBe(403);

      const missingDeployScope = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(conReadOnly, true),
          body: JSON.stringify({ candidate_hash: candidateHash }),
        },
      );
      expect(missingDeployScope.status).toBe(403);

      const missingRollbackScope = await stack.app.request(
        "/console/v1/sources/src-bi/skills/rollback",
        {
          method: "POST",
          headers: bearer(conReadOnly, true),
          body: JSON.stringify({
            backup_id: "bak_e2e_1",
            expected_current_hashes: { "review-helper": candidateHash },
          }),
        },
      );
      expect(missingRollbackScope.status).toBe(403);

      const malformedDeploy = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(con1, true),
          body: JSON.stringify({}),
        },
      );
      expect(malformedDeploy.status).toBe(400);

      const malformedRollback = await stack.app.request(
        "/console/v1/sources/src-bi/skills/rollback",
        {
          method: "POST",
          headers: bearer(con1, true),
          body: JSON.stringify({}),
        },
      );
      expect(malformedRollback.status).toBe(400);

      const crossAgentDeploy = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(conOtherAgent, true),
          body: JSON.stringify({ candidate_hash: candidateHash }),
        },
      );
      expect(crossAgentDeploy.status).toBe(403);

      const crossProjectDeploy = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(conOtherProj, true),
          body: JSON.stringify({ candidate_hash: candidateHash }),
        },
      );
      expect(crossProjectDeploy.status).toBe(404);

      const deployRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(con1, true),
          body: JSON.stringify({ candidate_hash: candidateHash, rollout_stage: "canary" }),
        },
      );
      expect(deployRes.status).toBe(200);
      expect(await deployRes.json()).toMatchObject({
        gate_decision: "approved",
        push: { backup_id: "bak_e2e_1", applied: ["review-helper"] },
      });
      expect(pushedRecords).toHaveLength(1);
      expect(pushedRecords[0]?.verification.signature?.alg).toBe("ed25519");

      const overrideDeploy = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/deploy`,
        {
          method: "POST",
          headers: bearer(conOverride, true),
          body: JSON.stringify({
            candidate_hash: candidateHash,
            rollout_stage: "full",
            override: {
              reason: "approved-risk",
              acknowledged_regressions: ["CASE-002-b"],
            },
          }),
        },
      );
      expect(overrideDeploy.status).toBe(200);

      // Rollback proxies through L2 and records audit log.
      const rbRes = await stack.app.request("/console/v1/sources/src-bi/skills/rollback", {
        method: "POST",
        headers: bearer(con1, true),
        body: JSON.stringify({
          backup_id: "bak_e2e_1",
          expected_current_hashes: { "review-helper": candidateHash },
        }),
      });
      expect(rbRes.status).toBe(200);
      expect(rolledBackIds).toEqual(["bak_e2e_1"]);

      const failedRollback = await stack.app.request("/console/v1/sources/src-bi/skills/rollback", {
        method: "POST",
        headers: bearer(con1, true),
        body: JSON.stringify({
          backup_id: "missing-backup",
          expected_current_hashes: { "review-helper": candidateHash },
        }),
      });
      expect(failedRollback.status).toBe(404);

      const auditRes = await admin(stack.app, "/admin/v1/audit-logs?project_id=p1");
      const auditJson = (await auditRes.json()) as {
        audit_logs: Array<{
          action: string;
          result: string;
          actor: string;
          token_id: string | null;
          details: Record<string, unknown> | null;
        }>;
      };
      const actions = auditJson.audit_logs.map((a) => a.action);
      expect(actions).toContain("experiment.deploy");
      expect(actions).toContain("skill.rollback");
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "skill.rollback",
          result: "failed",
          token_id: con1TokenId,
          details: expect.objectContaining({ code: "backup_not_found" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "denied",
          token_id: con1TokenId,
          details: expect.objectContaining({ code: "candidate_hash_mismatch" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.override",
          result: "denied",
          token_id: con1TokenId,
          details: expect.objectContaining({ override_reason: "force" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "denied",
          token_id: conReadOnlyTokenId,
          details: expect.objectContaining({ scope: "skills:deploy_approved" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "skill.rollback",
          result: "denied",
          token_id: conReadOnlyTokenId,
          details: expect.objectContaining({ scope: "skills:rollback" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "denied",
          token_id: con1TokenId,
          details: expect.objectContaining({ code: "invalid_request" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "skill.rollback",
          result: "denied",
          token_id: con1TokenId,
          details: expect.objectContaining({ code: "invalid_request" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "denied",
          details: expect.objectContaining({
            code: "permission_denied",
            exp_id: expId,
          }),
        }),
      );

      const p2Audit = (await (
        await admin(stack.app, "/admin/v1/audit-logs?project_id=p2")
      ).json()) as {
        audit_logs: Array<{
          action: string;
          result: string;
          details: Record<string, unknown> | null;
        }>;
      };
      expect(p2Audit.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "denied",
          details: expect.objectContaining({ code: "experiment_not_found" }),
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.deploy",
          result: "deployed",
          actor: `token:${con1TokenId}`,
          token_id: con1TokenId,
        }),
      );
      expect(auditJson.audit_logs).toContainEqual(
        expect.objectContaining({
          action: "experiment.override",
          result: "deployed",
          actor: `token:${conOverrideTokenId}`,
          token_id: conOverrideTokenId,
          details: expect.objectContaining({
            override_reason: "approved-risk",
            acknowledged_regressions: ["CASE-002-b"],
            rollout_stage: "full",
          }),
        }),
      );
    } finally {
      await new Promise<void>((resolve, reject) =>
        l2Server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("blocks unapproved regression deploys unless override scope is held, and exports proof-bundle on push-only sources", async () => {
    const stack = await openStack(() => NOW, {
      // src-reg has an unreachable endpoint: model an adapter whose baseline skill is absent and
      // whose push fails, so the regression run itself still completes.
      adapterClient: {
        async pullSkills() {
          return { pulled_at: NOW.toISOString(), skills: [] };
        },
        async pushSkills() {
          throw new RsiError("source_unavailable", "adapter unreachable", { phase: "push" });
        },
      } as unknown as AdapterClient,
      experimentDrivers: {
        // Inject a holdout regression on CASE-002-b so automatic gate rejects.
        async evaluateSide({ round, splitName, side, cases }) {
          const runs = cases.map((c) => {
            const score =
              splitName === "holdout" && side === "candidate" && c.case_id === "CASE-002-b"
                ? 40
                : side === "baseline"
                  ? 60
                  : 90;
            return {
              case_id: c.case_id,
              score,
              cost: 0.01,
              duration_ms: 500,
              runs: [
                { score, cost: 0.01, duration_ms: 500, session_id: `s-${splitName}-${side}-1` },
                { score, cost: 0.01, duration_ms: 500, session_id: `s-${splitName}-${side}-2` },
              ],
            };
          });
          const avg = runs.reduce((a, b) => a + b.score, 0) / runs.length;
          return {
            agent_state_version: `r${round}-${side}`,
            case_scores: runs,
            metrics: {
              score: avg,
              cost_usd: 0.02,
              duration_ms: 500,
              tokens: { input: 100, output: 40 },
            },
            data_coverage: {
              sessions: cases.length,
              excluded_sessions: 0,
              domains: {
                messages: { available: cases.length, partial: 0, unavailable: 0, unknown: 0 },
                tool_calls: { available: cases.length, partial: 0, unavailable: 0, unknown: 0 },
                skill_usage: { available: cases.length, partial: 0, unavailable: 0, unknown: 0 },
                subagents: { available: cases.length, partial: 0, unavailable: 0, unknown: 0 },
                raw_log: { available: cases.length, partial: 0, unavailable: 0, unknown: 0 },
              },
            },
          };
        },
      },
    });
    stacks.push(stack);

    await admin(stack.app, "/admin/v1/sources", {
      method: "POST",
      body: JSON.stringify({
        source_id: "src-push-only",
        project_id: "p1",
        harness_type: "codex",
        access_level: "gray_box",
        connection_modes: ["push"],
      }),
    });
    await admin(stack.app, "/admin/v1/sources", {
      method: "POST",
      body: JSON.stringify({
        source_id: "src-reg",
        project_id: "p1",
        harness_type: "codex",
        access_level: "white_box",
        connection_modes: ["push", "pull"],
        endpoint_url: "https://example.invalid",
      }),
    });

    const conRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", name: "default-wb" }),
    });
    const con = ((await conRes.json()) as { secret: string }).secret;

    const conOverrideRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({
        project_id: "p1",
        name: "override-admin",
        scopes: ["experiment:read", "experiment:run", "skills:deploy_approved", "skills:override"],
      }),
    });
    const conOverride = ((await conOverrideRes.json()) as { secret: string }).secret;

    await stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        format: "official",
        benchmark_id: "bench-reg",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-reg"\ntitle = "Reg Bench"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
          { rel_path: "CASE-002-b/statement/README.md", content: "B\n" },
        ],
      }),
    });

    // Ensure CASE-002-b lands in holdout split.
    const expRegRes = await stack.app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        source_id: "src-reg",
        benchmark_id: "bench-reg",
        skill_name: "helper",
      }),
    });
    const expRegId = ((await expRegRes.json()) as { experiment: { exp_id: string } }).experiment
      .exp_id;

    const runRegRes = await stack.app.request(
      `/console/v1/experiments/${expRegId}/rounds/1/stages/auto/run`,
      { method: "POST", headers: bearer(con) },
    );
    const { run_id: runRegId } = (await runRegRes.json()) as { run_id: string };
    const sseReg = await readSse(
      await stack.app.request(`/console/v1/runs/${runRegId}/events`, { headers: bearer(con) }),
    );
    expect(sseReg.at(-1)?.event).toBe("run.completed");

    const ovReg = (await (
      await stack.app.request(`/console/v1/experiments/${expRegId}`, { headers: bearer(con) })
    ).json()) as {
      experiment: {
        rounds: Array<{ candidate_hash: string; gate_status: string; proof_sha256: string | null }>;
      };
    };
    expect(ovReg.experiment.rounds[0]?.gate_status).toBe(
      "gate_rejected" in ovReg.experiment.rounds[0]! ? "gate_rejected" : "rejected",
    );
    expect(ovReg.experiment.rounds[0]?.proof_sha256).toBeNull();
    const candHash = ovReg.experiment.rounds[0]!.candidate_hash;

    // Default workbench token without approved proof or skills:override gets 422 / 403.
    const blockedDeploy = await stack.app.request(
      `/console/v1/experiments/${expRegId}/rounds/1/deploy`,
      {
        method: "POST",
        headers: bearer(con, true),
        body: JSON.stringify({ candidate_hash: candHash }),
      },
    );
    expect(blockedDeploy.status).toBe(422);

    const deniedOverride = await stack.app.request(
      `/console/v1/experiments/${expRegId}/rounds/1/deploy`,
      {
        method: "POST",
        headers: bearer(con, true),
        body: JSON.stringify({
          candidate_hash: candHash,
          override: { reason: "force", acknowledged_regressions: ["CASE-002-b"] },
        }),
      },
    );
    expect(deniedOverride.status).toBe(403);

    // Override scope passes the gate check cleanly (reaches L2 client at example.invalid, not 403/422).
    const allowedOverride = await stack.app.request(
      `/console/v1/experiments/${expRegId}/rounds/1/deploy`,
      {
        method: "POST",
        headers: bearer(conOverride, true),
        body: JSON.stringify({
          candidate_hash: candHash,
          override: { reason: "Accepted regression", acknowledged_regressions: ["CASE-002-b"] },
        }),
      },
    );
    expect(allowedOverride.status).not.toBe(403);
    expect(allowedOverride.status).not.toBe(422);

    // Now test push-only source: use default clean non-regressing stack.
    const stackPush = await openStack(() => NOW);
    stacks.push(stackPush);
    await admin(stackPush.app, "/admin/v1/sources", {
      method: "POST",
      body: JSON.stringify({
        source_id: "src-push-only",
        project_id: "p1",
        harness_type: "codex",
        access_level: "gray_box",
        connection_modes: ["push"],
      }),
    });
    const conPush = (
      (await (
        await admin(stackPush.app, "/admin/v1/console-tokens", {
          method: "POST",
          body: JSON.stringify({ project_id: "p1", name: "push-wb" }),
        })
      ).json()) as { secret: string }
    ).secret;

    await stackPush.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(conPush, true),
      body: JSON.stringify({
        format: "official",
        benchmark_id: "bench-push",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-push"\ntitle = "Push Bench"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
          { rel_path: "CASE-002-b/statement/README.md", content: "B\n" },
        ],
      }),
    });
    const expPushId = (
      (await (
        await stackPush.app.request("/console/v1/experiments", {
          method: "POST",
          headers: bearer(conPush, true),
          body: JSON.stringify({
            source_id: "src-push-only",
            benchmark_id: "bench-push",
            skill_name: "helper",
            eval_environment: "platform_mirror",
          }),
        })
      ).json()) as { experiment: { exp_id: string } }
    ).experiment.exp_id;

    const runPush = (
      (await (
        await stackPush.app.request(
          `/console/v1/experiments/${expPushId}/rounds/1/stages/auto/run`,
          { method: "POST", headers: bearer(conPush) },
        )
      ).json()) as { run_id: string }
    ).run_id;
    const ssePush = await readSse(
      await stackPush.app.request(`/console/v1/runs/${runPush}/events`, {
        headers: bearer(conPush),
      }),
    );
    expect(ssePush.at(-1)?.event).toBe("run.completed");

    const ovPush = (await (
      await stackPush.app.request(`/console/v1/experiments/${expPushId}`, {
        headers: bearer(conPush),
      })
    ).json()) as { experiment: { rounds: Array<{ candidate_hash: string }> } };

    // Online deploy is refused with 409 push_only_source; /proof-bundle exports the signed package.
    const deployPushRes = await stackPush.app.request(
      `/console/v1/experiments/${expPushId}/rounds/1/deploy`,
      {
        method: "POST",
        headers: bearer(conPush, true),
        body: JSON.stringify({ candidate_hash: ovPush.experiment.rounds[0]!.candidate_hash }),
      },
    );
    expect(deployPushRes.status).toBe(409);

    const pushRollback = await stackPush.app.request(
      "/console/v1/sources/src-push-only/skills/rollback",
      {
        method: "POST",
        headers: bearer(conPush, true),
        body: JSON.stringify({
          backup_id: "missing-backup",
          expected_current_hashes: { helper: "absent" },
        }),
      },
    );
    expect(pushRollback.status).toBe(409);

    const bundleRes = await stackPush.app.request(
      `/console/v1/experiments/${expPushId}/rounds/1/proof-bundle`,
      { method: "POST", headers: bearer(conPush) },
    );
    expect(bundleRes.status).toBe(200);
    const bundleJson = (await bundleRes.json()) as {
      skill_bundle: SkillBundle;
      base_hashes: Record<string, string>;
      verification_proof: VerificationProof;
      proof_public_key: { key_id: string; public_key: string };
    };
    expect(
      verifyVerificationProof(bundleJson.verification_proof, {
        target: { agent_id: "default_agent", source_id: "src-push-only", harness_type: "codex" },
        skills: [
          {
            name: bundleJson.skill_bundle.name,
            bundle_sha256: bundleJson.skill_bundle.content_sha256,
          },
        ],
        base_hashes: bundleJson.base_hashes,
        trusted_keys: {
          [bundleJson.proof_public_key.key_id]: bundleJson.proof_public_key.public_key,
        },
        require_signature: true,
      }),
    ).toEqual({ ok: true });

    const pushAudit = (await (
      await admin(stackPush.app, "/admin/v1/audit-logs?project_id=p1")
    ).json()) as {
      audit_logs: Array<{
        action: string;
        result: string;
        details: Record<string, unknown> | null;
      }>;
    };
    expect(pushAudit.audit_logs).toContainEqual(
      expect.objectContaining({
        action: "skill.rollback",
        result: "denied",
        details: expect.objectContaining({ code: "push_only_source" }),
      }),
    );
  });

  it("overwrites an unreferenced benchmark but refuses one an experiment references", async () => {
    const { stack, con } = await openGuardStack();
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);

    await createGuardExperiment(stack, con);
    const before = await readGuardBenchmark(stack, con);
    const refused = await importGuardBenchmark(stack, con);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "benchmark_in_use" } });
    const after = await readGuardBenchmark(stack, con);
    expect(after.benchmark.content_sha256).toBe(before.benchmark.content_sha256);
  });

  it("refuses stage runs, deploy, and proof-bundle export when the benchmark drifts", async () => {
    const { stack, con } = await openGuardStack();
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expId = await createGuardExperiment(stack, con);
    await writeFile(
      path.join(
        stack.dir,
        "benchmarks",
        "p1",
        "bench-guard",
        "CASE-001-a",
        "statement",
        "README.md",
      ),
      "changed on disk\n",
    );

    const stageRes = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/stages/diagnose_eval/run`,
      { method: "POST", headers: bearer(con) },
    );
    expect(stageRes.status).toBe(409);
    expect(await stageRes.json()).toMatchObject({ error: { code: "benchmark_drift" } });
    expect(stack.repo.listExperimentRuns(expId)).toHaveLength(0);

    const deployRes = await stack.app.request(`/console/v1/experiments/${expId}/rounds/1/deploy`, {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({ candidate_hash: "missing" }),
    });
    expect(deployRes.status).toBe(409);
    expect(await deployRes.json()).toMatchObject({ error: { code: "benchmark_drift" } });

    const bundleRes = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/proof-bundle`,
      { method: "POST", headers: bearer(con) },
    );
    expect(bundleRes.status).toBe(409);
    expect(await bundleRes.json()).toMatchObject({ error: { code: "benchmark_drift" } });
  });

  it("stops an auto run when the benchmark changes between stages", async () => {
    const fake = fakeExperimentDrivers();
    let benchmarkDir = "";
    const { stack, con } = await openGuardStack({
      async evaluateSide(ctx) {
        const out = await fake.evaluateSide(ctx);
        if (ctx.splitName === "diagnostic" && ctx.side === "baseline") {
          await writeFile(
            path.join(benchmarkDir, "CASE-001-a", "statement", "README.md"),
            "changed mid-run\n",
          );
        }
        return out;
      },
    });
    benchmarkDir = path.join(stack.dir, "benchmarks", "p1", "bench-guard");

    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expId = await createGuardExperiment(stack, con);
    const runRes = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
      { method: "POST", headers: bearer(con) },
    );
    expect(runRes.status).toBe(202);
    const { run_id: runId } = (await runRes.json()) as { run_id: string };

    const events = await readSse(
      await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(con) }),
    );
    expect(events.at(-1)?.event).toBe("run.failed");
    expect(events.at(-1)?.data).toMatchObject({ code: "benchmark_drift" });
  });

  it("keeps each experiment's split snapshot independent of the benchmark template", async () => {
    const { stack, con } = await openGuardStack();
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expA = await createGuardExperiment(stack, con);
    const expB = await createGuardExperiment(stack, con);

    const patchA = await stack.app.request(`/console/v1/experiments/${expA}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({ diagnostic: ["CASE-001-a"], holdout: ["CASE-002-b"] }),
    });
    expect(patchA.status).toBe(200);
    const patchB = await stack.app.request(`/console/v1/experiments/${expB}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({ diagnostic: ["CASE-002-b"], holdout: ["CASE-001-a"] }),
    });
    expect(patchB.status).toBe(200);

    const overview = async (expId: string) => {
      const res = await stack.app.request(`/console/v1/experiments/${expId}`, {
        headers: bearer(con),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as {
        experiment: { split: { diagnostic: string[]; holdout: string[] } };
      };
    };
    expect((await overview(expA)).experiment.split).toMatchObject({
      diagnostic: ["CASE-001-a"],
      holdout: ["CASE-002-b"],
    });
    expect((await overview(expB)).experiment.split).toMatchObject({
      diagnostic: ["CASE-002-b"],
      holdout: ["CASE-001-a"],
    });
  });

  it("rejects an empty split side without changing the benchmark template", async () => {
    const { stack, con } = await openGuardStack();
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expId = await createGuardExperiment(stack, con);

    const emptyDiagnostic = await stack.app.request(`/console/v1/experiments/${expId}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({ diagnostic: [], holdout: ["CASE-001-a", "CASE-002-b"] }),
    });
    expect(emptyDiagnostic.status).toBe(400);

    const emptyHoldout = await stack.app.request(`/console/v1/experiments/${expId}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({ diagnostic: ["CASE-001-a", "CASE-002-b"], holdout: [] }),
    });
    expect(emptyHoldout.status).toBe(400);

    const fourCase = await stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        format: "official",
        benchmark_id: "bench-four",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-four"\ntitle = "Four"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
          { rel_path: "CASE-002-b/statement/README.md", content: "B\n" },
          { rel_path: "CASE-003-c/statement/README.md", content: "C\n" },
          { rel_path: "CASE-004-d/statement/README.md", content: "D\n" },
        ],
      }),
    });
    expect(fourCase.status).toBe(201);
    const fourCaseExp = await stack.app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        source_id: "src-guard",
        benchmark_id: "bench-four",
        skill_name: "helper",
      }),
    });
    expect(fourCaseExp.status).toBe(201);
    const fourCaseExpId = ((await fourCaseExp.json()) as { experiment: { exp_id: string } })
      .experiment.exp_id;
    const unbalanced = await stack.app.request(`/console/v1/experiments/${fourCaseExpId}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({
        diagnostic: ["CASE-001-a", "CASE-002-b", "CASE-003-c"],
        holdout: ["CASE-004-d"],
      }),
    });
    expect(unbalanced.status).toBe(400);

    const benchmark = await stack.app.request("/console/v1/benchmarks/bench-guard", {
      headers: bearer(con),
    });
    expect(benchmark.status).toBe(200);
    expect(
      (await benchmark.json()) as {
        benchmark: { split: { diagnostic: string[]; holdout: string[] } };
      },
    ).toMatchObject({
      benchmark: {
        split: { diagnostic: ["CASE-001-a"], holdout: ["CASE-002-b"] },
      },
    });
  });

  it("rejects creating an experiment on a one-case benchmark", async () => {
    const { stack, con } = await openGuardStack();
    const oneCase = await stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        format: "official",
        benchmark_id: "bench-one",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-one"\ntitle = "One"\nstatus = "published"\nruns = 2\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
        ],
      }),
    });
    expect(oneCase.status).toBe(201);
    const tooSmall = await stack.app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        source_id: "src-guard",
        benchmark_id: "bench-one",
        skill_name: "helper",
      }),
    });
    expect(tooSmall.status).toBe(409);
    expect(await tooSmall.json()).toMatchObject({
      error: { code: "benchmark_too_small" },
    });
  });

  it("blocks split changes and deploy while a run is active", async () => {
    const fake = fakeExperimentDrivers();
    let releaseEvaluation!: () => void;
    const evaluationGate = new Promise<void>((resolve) => {
      releaseEvaluation = resolve;
    });
    let enteredEvaluation!: () => void;
    const evaluationStarted = new Promise<void>((resolve) => {
      enteredEvaluation = resolve;
    });
    let blockFirstEvaluation = true;

    const { stack, con } = await openGuardStack({
      async evaluateSide(ctx) {
        if (blockFirstEvaluation) {
          blockFirstEvaluation = false;
          enteredEvaluation();
          await evaluationGate;
        }
        return fake.evaluateSide(ctx);
      },
    });
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expId = await createGuardExperiment(stack, con);
    const runRes = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
      { method: "POST", headers: bearer(con) },
    );
    expect(runRes.status).toBe(202);
    const { run_id: runId } = (await runRes.json()) as { run_id: string };
    await evaluationStarted;

    const lockedSplit = await stack.app.request(`/console/v1/experiments/${expId}/split`, {
      method: "PATCH",
      headers: bearer(con, true),
      body: JSON.stringify({ diagnostic: ["CASE-001-a"], holdout: ["CASE-002-b"] }),
    });
    expect(lockedSplit.status).toBe(409);

    const activeDeploy = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/deploy`,
      {
        method: "POST",
        headers: bearer(con, true),
        body: JSON.stringify({ candidate_hash: "missing" }),
      },
    );
    expect(activeDeploy.status).toBe(409);

    releaseEvaluation();
    await readSse(
      await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(con) }),
    );
  });

  it("recomputes the overview ETag when an active run appears", async () => {
    const fake = fakeExperimentDrivers();
    let releaseEvaluation!: () => void;
    const evaluationGate = new Promise<void>((resolve) => {
      releaseEvaluation = resolve;
    });
    let enteredEvaluation!: () => void;
    const evaluationStarted = new Promise<void>((resolve) => {
      enteredEvaluation = resolve;
    });
    let blockFirstEvaluation = true;

    const { stack, con } = await openGuardStack({
      async evaluateSide(ctx) {
        if (blockFirstEvaluation) {
          blockFirstEvaluation = false;
          enteredEvaluation();
          await evaluationGate;
        }
        return fake.evaluateSide(ctx);
      },
    });
    expect((await importGuardBenchmark(stack, con)).status).toBe(201);
    const expId = await createGuardExperiment(stack, con);

    const first = await stack.app.request(`/console/v1/experiments/${expId}`, {
      headers: bearer(con),
    });
    expect(first.status).toBe(200);
    const firstEtag = first.headers.get("etag")!;
    const firstBody = (await first.json()) as { experiment: { etag: string } };
    expect(firstBody.experiment.etag).toBe(firstEtag);

    const runRes = await stack.app.request(
      `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
      { method: "POST", headers: bearer(con) },
    );
    expect(runRes.status).toBe(202);
    const { run_id: runId } = (await runRes.json()) as { run_id: string };
    await evaluationStarted;

    const second = await stack.app.request(`/console/v1/experiments/${expId}`, {
      headers: { ...bearer(con), "if-none-match": firstEtag },
    });
    expect(second.status).toBe(200);
    const secondEtag = second.headers.get("etag")!;
    expect(secondEtag).not.toBe(firstEtag);
    const secondBody = (await second.json()) as { experiment: { etag: string } };
    expect(secondBody.experiment.etag).toBe(secondEtag);

    releaseEvaluation();
    await readSse(
      await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(con) }),
    );

    const third = await stack.app.request(`/console/v1/experiments/${expId}`, {
      headers: { ...bearer(con), "if-none-match": secondEtag },
    });
    expect(third.status).toBe(200);
    const thirdEtag = third.headers.get("etag")!;
    expect(thirdEtag).not.toBe(secondEtag);

    const fourth = await stack.app.request(`/console/v1/experiments/${expId}`, {
      headers: { ...bearer(con), "if-none-match": thirdEtag },
    });
    expect(fourth.status).toBe(304);
  });

  it("serializes experiment operations per experiment: concurrent stage run and next-round are refused", async () => {
    const fake = fakeExperimentDrivers();
    let releaseEvaluation!: () => void;
    const evaluationGate = new Promise<void>((resolve) => {
      releaseEvaluation = resolve;
    });
    let enteredEvaluation!: () => void;
    const evaluationStarted = new Promise<void>((resolve) => {
      enteredEvaluation = resolve;
    });
    let blockFirstEvaluation = true;

    const stack = await openStack(() => NOW, {
      experimentDrivers: {
        async evaluateSide(ctx) {
          if (blockFirstEvaluation) {
            blockFirstEvaluation = false;
            enteredEvaluation();
            await evaluationGate;
          }
          return fake.evaluateSide(ctx);
        },
      },
    });
    stacks.push(stack);

    try {
      await admin(stack.app, "/admin/v1/sources", {
        method: "POST",
        body: JSON.stringify({
          source_id: "src-lock",
          project_id: "p1",
          harness_type: "codex",
          access_level: "gray_box",
          connection_modes: ["push"],
        }),
      });
      const conRes = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({ project_id: "p1", name: "lock-console" }),
      });
      const con = ((await conRes.json()) as { secret: string }).secret;

      const importRes = await stack.app.request("/console/v1/benchmarks/import", {
        method: "POST",
        headers: bearer(con, true),
        body: JSON.stringify({
          format: "official",
          benchmark_id: "bench-lock",
          files: [
            {
              rel_path: "benchmark_config.toml",
              content: 'id = "bench-lock"\ntitle = "Lock Bench"\nstatus = "published"\nruns = 2\n',
            },
            { rel_path: "CASE-001-a/statement/README.md", content: "Task A\n" },
            { rel_path: "CASE-001-a/rubric/README.md", content: "100 pts: A\n" },
            { rel_path: "CASE-002-b/statement/README.md", content: "Task B\n" },
            { rel_path: "CASE-002-b/rubric/README.md", content: "100 pts: B\n" },
          ],
        }),
      });
      expect(importRes.status).toBe(201);

      const expRes = await stack.app.request("/console/v1/experiments", {
        method: "POST",
        headers: bearer(con, true),
        body: JSON.stringify({
          source_id: "src-lock",
          benchmark_id: "bench-lock",
          skill_name: "lock-helper",
        }),
      });
      expect(expRes.status).toBe(201);
      const expId = ((await expRes.json()) as { experiment: { exp_id: string } }).experiment.exp_id;

      const firstRunRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
        { method: "POST", headers: bearer(con) },
      );
      expect(firstRunRes.status).toBe(202);
      const { run_id: runId } = (await firstRunRes.json()) as { run_id: string };

      // Wait until the detached run is actually executing the blocked evaluation.
      await evaluationStarted;

      const secondRunRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/1/stages/auto/run`,
        { method: "POST", headers: bearer(con) },
      );
      expect(secondRunRes.status).toBe(409);
      expect(await secondRunRes.json()).toMatchObject({
        error: { code: "experiment_run_in_progress" },
      });

      const blockedNextRoundRes = await stack.app.request(
        `/console/v1/experiments/${expId}/rounds/next`,
        { method: "POST", headers: bearer(con) },
      );
      expect(blockedNextRoundRes.status).toBe(409);
      expect(await blockedNextRoundRes.json()).toMatchObject({
        error: { code: "experiment_run_in_progress" },
      });

      releaseEvaluation();
      const sse = await readSse(
        await stack.app.request(`/console/v1/runs/${runId}/events`, { headers: bearer(con) }),
      );
      expect(sse.at(-1)?.event).toBe("run.completed");

      const nextRoundRes = await stack.app.request(`/console/v1/experiments/${expId}/rounds/next`, {
        method: "POST",
        headers: bearer(con),
      });
      expect(nextRoundRes.status).toBe(200);
      const nextRoundJson = (await nextRoundRes.json()) as {
        experiment: {
          current_round: number;
          rounds: Array<{ round: number; gate_status: string; candidate_hash: string | null }>;
        };
      };
      expect(nextRoundJson.experiment.current_round).toBe(2);
      const roundOne = nextRoundJson.experiment.rounds.find((r) => r.round === 1);
      expect(roundOne?.gate_status).toBe("approved");
      expect(roundOne?.candidate_hash).toBeTruthy();
    } finally {
      releaseEvaluation();
    }
  });

  it("returns case detail with workspace_diff when exp_id is set", async () => {
    const stack = await openStack(() => NOW);
    stacks.push(stack);
    await admin(stack.app, "/admin/v1/sources", {
      method: "POST",
      body: JSON.stringify({
        source_id: "src-diff",
        project_id: "p1",
        harness_type: "penguin",
        access_level: "gray_box",
        connection_modes: ["push"],
      }),
    });
    const conRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", name: "case-diff" }),
    });
    const con = ((await conRes.json()) as { secret: string }).secret;
    const importRes = await stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        format: "official",
        benchmark_id: "bench-diff",
        files: [
          {
            rel_path: "benchmark_config.toml",
            content: 'id = "bench-diff"\ntitle = "Diff"\nstatus = "published"\nruns = 1\n',
          },
          { rel_path: "CASE-001-a/statement/README.md", content: "Task A\n" },
          { rel_path: "CASE-001-a/rubric/README.md", content: "100 pts\n" },
          { rel_path: "CASE-001-a/workspace/seed.txt", content: "hi\n" },
          { rel_path: "CASE-002-b/statement/README.md", content: "Task B\n" },
          { rel_path: "CASE-002-b/rubric/README.md", content: "100 pts\n" },
        ],
      }),
    });
    expect(importRes.status).toBe(201);
    const contentSha = ((await importRes.json()) as { benchmark: { content_sha256: string } })
      .benchmark.content_sha256;
    const expRes = await stack.app.request("/console/v1/experiments", {
      method: "POST",
      headers: bearer(con, true),
      body: JSON.stringify({
        source_id: "src-diff",
        benchmark_id: "bench-diff",
        skill_name: "review-helper",
        runs_per_case: 2,
      }),
    });
    expect(expRes.status).toBe(201);
    const expId = ((await expRes.json()) as { experiment: { exp_id: string } }).experiment.exp_id;
    const fullCoverage = (sessions: number): ProofDataCoverage => {
      const slot = { available: sessions, partial: 0, unavailable: 0, unknown: 0 };
      const domains = {} as ProofDataCoverage["domains"];
      for (const name of DOMAIN_NAMES) domains[name] = { ...slot };
      return { sessions, excluded_sessions: 0, domains };
    };
    const workspace_diff = {
      changed_paths: ["out.txt"],
      removed_paths: ["seed.txt"],
      output_files: [
        {
          rel_path: "out.txt",
          encoding: "utf8" as const,
          content: "done\n",
          bytes: 5,
          sha256: `sha256:${"d".repeat(64)}`,
        },
      ],
    };
    const row = stack.repo.getExperiment(expId)!;
    row.state = {
      rounds: {
        "1": {
          round: 1,
          status: "completed",
          stages: {
            diagnose_eval: { status: "completed" },
            diagnose: { status: "pending" },
            propose: { status: "pending" },
            holdout_eval: { status: "pending" },
          },
          holdout_candidate: {
            agent_state_version: "v1",
            case_scores: [
              {
                case_id: "CASE-001-a",
                score: 90,
                cost: 0,
                duration_ms: 100,
                runs: [
                  { score: 85, cost: null, duration_ms: 50, session_id: "s0" },
                  {
                    score: 95,
                    cost: null,
                    duration_ms: 50,
                    session_id: "s1",
                    workspace_diff,
                  },
                ],
              },
            ],
            metrics: { score: 90, cost_usd: 0, duration_ms: 100, tokens: { input: 0, output: 0 } },
            data_coverage: fullCoverage(2),
          },
        },
      },
    };
    stack.repo.upsertExperiment(row);

    const plain = await stack.app.request("/console/v1/benchmarks/bench-diff/cases/CASE-001-a", {
      headers: bearer(con),
    });
    expect(plain.status).toBe(200);
    expect(await plain.json()).not.toHaveProperty("workspace_diff");

    const withDiff = await stack.app.request(
      `/console/v1/benchmarks/bench-diff/cases/CASE-001-a?exp_id=${expId}`,
      { headers: bearer(con) },
    );
    expect(withDiff.status).toBe(200);
    expect(await withDiff.json()).toMatchObject({
      case: { case_id: "CASE-001-a" },
      workspace_diff: {
        exp_id: expId,
        round: 1,
        split: "holdout",
        side: "candidate",
        run_index: 1,
        session_id: "s1",
        changed_paths: workspace_diff.changed_paths,
        removed_paths: workspace_diff.removed_paths,
        output_files: workspace_diff.output_files,
      },
    });

    const narrowed = await stack.app.request(
      `/console/v1/benchmarks/bench-diff/cases/CASE-001-a?exp_id=${expId}&round=1&split=holdout&side=candidate&run_index=1`,
      { headers: bearer(con) },
    );
    expect(narrowed.status).toBe(200);
    const narrowedBody = (await narrowed.json()) as { workspace_diff: { session_id: string } };
    expect(narrowedBody.workspace_diff).toMatchObject({ session_id: "s1" });

    const badRound = await stack.app.request(
      `/console/v1/benchmarks/bench-diff/cases/CASE-001-a?exp_id=${expId}&round=0`,
      { headers: bearer(con) },
    );
    expect(badRound.status).toBe(400);

    const wrongBench = await stack.app.request(
      `/console/v1/benchmarks/other-bench/cases/CASE-001-a?exp_id=${expId}`,
      { headers: bearer(con) },
    );
    expect(wrongBench.status).toBe(404);

    const benchDir = path.join(stack.dir, "benchmarks", "p1", "bench-diff");
    expect(await hashBenchmarkDirectory(benchDir)).toBe(contentSha);
  });

  it("rejects benchmark import bodies above 16 MiB with 413 payload_too_large", async () => {
    const stack = await openStack(() => NOW);
    stacks.push(stack);

    const conRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", name: "big-import" }),
    });
    const con = ((await conRes.json()) as { secret: string }).secret;

    // Valid JSON one byte above the 16 MiB limit; the route must refuse it before parsing.
    const limit = 16 * 1024 * 1024;
    const prefix = '{"format":"official","benchmark_id":"bench-big","pad":"';
    const suffix = '"}';
    const body = `${prefix}${"x".repeat(limit - prefix.length - suffix.length + 1)}${suffix}`;
    expect(body.length).toBe(limit + 1);

    const res = await stack.app.request("/console/v1/benchmarks/import", {
      method: "POST",
      headers: bearer(con, true),
      body,
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "payload_too_large" } });
  });
});
