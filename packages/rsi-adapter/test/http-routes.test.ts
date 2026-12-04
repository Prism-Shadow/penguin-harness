/**
 * Adapter HTTP surface, config resolution, and startup reconciliation:
 * - Given /healthz and /v1/info, responds with capabilities after enforcing bearer scopes.
 * - Given unsupported hook/eval routes or unknown /v1 paths, enforces auth first then responds
 *   with 501 unsupported_capability or 404 JSON error envelopes.
 * - Given non-JSON or oversized (> 20 MiB) /v1/skills/push payloads, responds with 415 or 413.
 * - Given a non-eval body over the 2 MiB default cap, responds with 413 payload_too_large.
 * - Given trustedProofKeys on the HTTP surface, /v1/skills/push refuses unsigned or forged
 *   proofs with 422 verification_gate_failed and accepts validly Ed25519-signed proofs.
 * - Given RSI_ADAPTER_TRUSTED_PROOF_KEYS (map or { keys: [...] }), file paths, and
 *   RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE, resolveConfig parses them and fails fast on bad inputs.
 * - Given a pending rollback intent on disk, startRsiAdapter reconciles it before serving so
 *   a subsequent /v1/skills/rollback replays already_restored: true.
 * - Given an ingest endpoint, the outbound push client sends session snapshots with bearer auth.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeEvaluationId,
  computeProofSha256,
  computeSkillBundleSha256,
  generateProofKeyPair,
  RsiError,
  signVerificationProof,
  type HarnessCapabilities,
  type SessionSnapshot,
  type SkillBundle,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY, resolveConfig } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { createAdapterApp } from "../src/http/app.js";
import { controlCredential } from "../src/http/gate.js";
import { pushAllSessions, pushSnapshotToRsiServer } from "../src/push/client.js";
import { startRsiAdapter } from "../src/server.js";
import { createSkillEngine } from "../src/skills/engine.js";

const FULL = "token-full";
const READ = "token-read";
const HOOKS = "token-hooks";

const CAPABILITIES: HarnessCapabilities = {
  traces: { list: true, pull: true, push: true, source_replay: false },
  skills: {
    pull: true,
    push: true,
    rollback: true,
    needs_manual_approval: false,
    scopes: [],
    writable: true,
  },
  hooks: { install: false, events: [] },
  eval: { run: false },
};

const UNSUPPORTED = [
  { method: "POST", path: "/v1/hooks" },
  { method: "GET", path: "/v1/hooks/status" },
  { method: "DELETE", path: "/v1/hooks/hook-1" },
  { method: "POST", path: "/v1/eval/run" },
] as const;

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

function stubDriver(skillsDir = path.join(os.tmpdir(), "rsi-skills")): HarnessDriver {
  return {
    harnessType: "penguin",
    capabilities: () => CAPABILITIES,
    async listTraces(req) {
      const page = typeof req.page === "number" ? req.page : 1;
      if (page > 1) return { sessions: [], page, page_size: 200, has_more: false };
      return {
        sessions: [
          {
            session_id: "s1",
            source_id: "src",
            harness_type: "penguin",
            status: "idle",
            started_at: "2026-11-26T00:00:00.000Z",
            source_updated_at: "2026-11-26T00:00:00.000Z",
          },
        ],
        page,
        page_size: 200,
        has_more: false,
      };
    },
    async pullTrace() {
      return { snapshot: snapshotOf() };
    },
    async resolveSkillsDir() {
      return skillsDir;
    },
  };
}

function snapshotOf(): SessionSnapshot {
  return {
    session_id: "s1",
    source_id: "src",
    harness_type: "penguin",
    started_at: "2026-11-26T00:00:00.000Z",
    started_at_source: "session_index",
    updated_at: "2026-11-26T00:00:00.000Z",
    status: "idle",
    revision: 1,
    content_sha256: "abc",
    metadata_sha256: "def",
    visibility: FULL_VISIBILITY,
    records: [],
  };
}

function buildSignedPushPayload(args: {
  name: string;
  body: string;
  base: string;
  sourceId: string;
  agentId: string;
  requestId: string;
}): {
  payload: Record<string, unknown>;
  unsignedProof: VerificationProof;
  bundleHash: string;
} {
  const skillContent = `---\nname: ${args.name}\ndescription: demo\n---\n\n${args.body}\n`;
  const raw = Buffer.from(skillContent, "utf8");
  const bundleHash = computeSkillBundleSha256([{ rel_path: "SKILL.md", bytes: raw }]);
  const bundle: SkillBundle = {
    name: args.name,
    kind: "skill",
    content_sha256: bundleHash,
    files: [{ rel_path: "SKILL.md", encoding: "utf8", content: skillContent }],
  };
  const benchmark = "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f";
  const side = (bundleSha: string | null, version: string, score: number) => {
    const metrics = { score, cost_usd: 0.01, duration_ms: 1000, tokens: { input: 10, output: 5 } };
    return {
      evaluation_id: computeEvaluationId({
        benchmark_content_sha256: benchmark,
        bundle_sha256: bundleSha,
        agent_state_version: version,
        runs_per_case: 2,
        metrics,
      }),
      time: "2026-11-26T16:02:00.000Z",
      agent_state_version: version,
      benchmark_content_sha256: benchmark,
      bundle_sha256: bundleSha,
      metrics,
      runs_per_case: 2,
      data_coverage: COVERAGE,
    };
  };
  const unsigned = {
    proof_version: "1" as const,
    target: { agent_id: args.agentId, source_id: args.sourceId, harness_type: "penguin" as const },
    benchmark_id: "bench-1",
    benchmark_content_sha256: benchmark,
    benchmark_status: "published",
    comparison_basis: "same_model_same_runs" as const,
    runtime: { provider: "custom", model_id: "test-model", thinking: "medium" },
    eval_environment: "target_harness" as const,
    evaluator: { kind: "penguin_eval", version: "1", isolation: "temporary_agent_state" },
    baseline: side(args.base === "absent" ? null : args.base, "as-1", 50),
    candidate: side(bundleHash, "as-2", 80),
    delta: { score: 30, cost_usd: 0, duration_ms: 0 },
    gate_policy: "score_strict" as const,
    pareto_improved: true,
    regressions: [] as [],
    gate_decision: "approved" as const,
    override: null,
    candidate_hashes: { [args.name]: bundleHash },
  };
  const unsignedProof: VerificationProof = {
    ...unsigned,
    proof_sha256: computeProofSha256(unsigned),
  };
  return {
    bundleHash,
    unsignedProof,
    payload: {
      agent_id: args.agentId,
      mode: "merge",
      skills: [bundle],
      base_hashes: { [args.name]: args.base },
      request_id: args.requestId,
      verification: unsignedProof,
      rollout_stage: "canary",
      backup_before_write: true,
    },
  };
}

async function errorOf(res: Response): Promise<{ code: string; phase: string; message: string }> {
  const body = (await res.json()) as {
    error: {
      code: string;
      phase: string;
      message: string;
      retryable: boolean;
      repair_hint: string;
    };
  };
  expect(body.error.retryable).toEqual(expect.any(Boolean));
  expect(typeof body.error.repair_hint).toBe("string");
  return body.error;
}

describe("adapter HTTP routes", () => {
  const cleanupDirs: string[] = [];
  let db: AdapterDatabase | undefined;

  afterEach(async () => {
    db?.close();
    db = undefined;
    while (cleanupDirs.length > 0) {
      await rm(cleanupDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function app() {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-http-"));
    cleanupDirs.push(dir);
    const database = openAdapterDatabase(dir);
    db = database;
    const driver = stubDriver();
    return createAdapterApp({
      driver,
      engine: createSkillEngine({
        db: database,
        stateDir: dir,
        sourceId: "src",
        harnessType: "penguin",
      }),
      db: database,
      sourceId: "src",
      connectionModes: ["push", "pull"],
      accessLevel: "white_box",
      defaultVisibility: FULL_VISIBILITY,
      tokens: [
        controlCredential(FULL, [
          "control:read",
          "skills:write",
          "hooks:read",
          "hooks:manage",
          "eval:run",
        ]),
        controlCredential(READ, ["control:read"]),
        controlCredential(HOOKS, ["hooks:read", "hooks:manage", "eval:run"]),
      ],
    });
  }

  function call(
    application: Awaited<ReturnType<typeof app>>,
    method: string,
    route: string,
    token?: string,
    body?: string,
  ) {
    return application.request(route, {
      method,
      headers: {
        ...(token !== undefined ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body } : {}),
    });
  }

  it("answers healthz without a token and describes real capabilities on /v1/info", async () => {
    const application = await app();
    const health = await application.request("/healthz");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({
      ok: true,
      service: "rsi-adapter",
      harness_type: "penguin",
      protocol_version: "v1",
    });

    const missing = await call(application, "GET", "/v1/info");
    expect(missing.status).toBe(401);
    expect((await errorOf(missing)).code).toBe("unauthorized");

    const denied = await call(application, "GET", "/v1/info", HOOKS);
    expect(denied.status).toBe(403);
    expect((await errorOf(denied)).code).toBe("permission_denied");

    const info = await call(application, "GET", "/v1/info", READ);
    expect(info.status).toBe(200);
    const body = (await info.json()) as {
      capabilities: HarnessCapabilities;
      protocol_version: string;
    };
    expect(body.protocol_version).toBe("v1");
    expect(body.capabilities.hooks).toEqual({ install: false, events: [] });
    expect(body.capabilities.eval.run).toBe(false);
  });

  it("checks auth on unsupported routes before returning 501, and 404s an unknown path", async () => {
    const application = await app();
    for (const route of UNSUPPORTED) {
      const missing = await call(
        application,
        route.method,
        route.path,
        undefined,
        route.method === "POST" ? "{}" : undefined,
      );
      expect(missing.status).toBe(401);
      expect((await errorOf(missing)).code).toBe("unauthorized");

      const denied = await call(
        application,
        route.method,
        route.path,
        READ,
        route.method === "POST" ? "{}" : undefined,
      );
      expect(denied.status).toBe(403);
      expect((await errorOf(denied)).code).toBe("permission_denied");

      const unsupported = await call(
        application,
        route.method,
        route.path,
        HOOKS,
        route.method === "POST" ? "{}" : undefined,
      );
      expect(unsupported.status).toBe(501);
      expect((await errorOf(unsupported)).code).toBe("unsupported_capability");
    }

    const nope = await application.request("/v1/nope");
    expect(nope.status).toBe(404);
    const body = await errorOf(nope);
    expect(body.code).toBe("invalid_request");
    expect(body.phase).toBeTruthy();
  });

  it("rejects a non-JSON skills.push and a body over 20 MiB", async () => {
    const application = await app();
    const wrongType = await application.request("/v1/skills/push", {
      method: "POST",
      headers: { authorization: `Bearer ${FULL}`, "content-type": "text/plain" },
      body: "hello",
    });
    expect(wrongType.status).toBe(415);
    expect((await errorOf(wrongType)).code).toBe("invalid_request");

    const huge = await application.request("/v1/skills/push", {
      method: "POST",
      headers: { authorization: `Bearer ${FULL}`, "content-type": "application/json" },
      body: Buffer.alloc(20 * 1024 * 1024 + 1, 0x78),
    });
    expect(huge.status).toBe(413);
    expect((await errorOf(huge)).code).toBe("skill_too_large");
  }, 30_000);

  it("rejects a non-eval body over the 2 MiB default with 413", async () => {
    const application = await app();
    const huge = await application.request("/v1/traces/list", {
      method: "POST",
      headers: { authorization: `Bearer ${FULL}`, "content-type": "application/json" },
      body: Buffer.alloc(2 * 1024 * 1024 + 1, 0x78),
    });
    expect(huge.status).toBe(413);
    const body = await errorOf(huge);
    expect(body.code).toBe("payload_too_large");
    expect(body.phase).toBe("pull_traces");
  });

  it("enforces Ed25519 VerificationProof signatures over HTTP /v1/skills/push", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rsi-http-sig-"));
    cleanupDirs.push(root);
    const stateDir = path.join(root, "state");
    const skillsDir = path.join(root, "skills");
    await mkdir(skillsDir, { recursive: true });
    const database = openAdapterDatabase(stateDir);
    db = database;

    const kp = generateProofKeyPair();
    const keyId = "l3-key-1";
    const application = createAdapterApp({
      driver: stubDriver(skillsDir),
      engine: createSkillEngine({
        db: database,
        stateDir,
        sourceId: "src",
        harnessType: "penguin",
        trustedProofKeys: { [keyId]: kp.publicKeyBase64Url },
        requireProofSignature: true,
      }),
      db: database,
      sourceId: "src",
      connectionModes: ["push", "pull"],
      accessLevel: "white_box",
      defaultVisibility: FULL_VISIBILITY,
      tokens: [controlCredential(FULL, ["control:read", "skills:write"])],
    });

    const built = buildSignedPushPayload({
      name: "http-skill",
      body: "signed",
      base: "absent",
      sourceId: "src",
      agentId: "agent-1",
      requestId: "req-http-1",
    });

    const unsignedRes = await call(
      application,
      "POST",
      "/v1/skills/push",
      FULL,
      JSON.stringify(built.payload),
    );
    expect(unsignedRes.status).toBe(422);
    expect((await errorOf(unsignedRes)).code).toBe("verification_gate_failed");

    const rogue = generateProofKeyPair();
    const forgedPayload = {
      ...built.payload,
      verification: signVerificationProof(built.unsignedProof, {
        key_id: "rogue",
        privateKey: rogue.privateKeyPem,
      }),
    };
    const forgedRes = await call(
      application,
      "POST",
      "/v1/skills/push",
      FULL,
      JSON.stringify(forgedPayload),
    );
    expect(forgedRes.status).toBe(422);
    expect((await errorOf(forgedRes)).code).toBe("verification_gate_failed");

    const signedPayload = {
      ...built.payload,
      verification: signVerificationProof(built.unsignedProof, {
        key_id: keyId,
        privateKey: kp.privateKeyPem,
      }),
    };
    const okRes = await call(
      application,
      "POST",
      "/v1/skills/push",
      FULL,
      JSON.stringify(signedPayload),
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({ applied: ["http-skill"] });
    expect(await readFile(path.join(skillsDir, "http-skill", "SKILL.md"), "utf8")).toContain(
      "signed",
    );
  });

  it("parses trustedProofKeys from env/file and rejects malformed inputs at config resolution", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-cfg-"));
    cleanupDirs.push(dir);
    const kp1 = generateProofKeyPair();
    const kp2 = generateProofKeyPair();
    const key1Id = "key-a";
    const key2Id = "key-b";

    const cfgMap = resolveConfig(
      {},
      {
        RSI_ADAPTER_TRUSTED_PROOF_KEYS: JSON.stringify({ [key1Id]: kp1.publicKeyBase64Url }),
        RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE: "true",
      },
    );
    expect(cfgMap.requireProofSignature).toBe(true);
    expect(cfgMap.trustedProofKeys?.[key1Id]).toBe(kp1.publicKeyBase64Url);

    const keysFile = path.join(dir, "proof-keys.json");
    await writeFile(
      keysFile,
      JSON.stringify({
        keys: [
          { key_id: key1Id, public_key: kp1.publicKeyBase64Url },
          { key_id: key2Id, public_key: kp2.publicKeyPem },
        ],
      }),
    );
    const cfgFile = resolveConfig(
      {},
      {
        RSI_ADAPTER_TRUSTED_PROOF_KEYS_FILE: keysFile,
        RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE: "0",
      },
    );
    expect(cfgFile.requireProofSignature).toBe(false);
    expect(cfgFile.trustedProofKeys).toEqual({
      [key1Id]: kp1.publicKeyBase64Url,
      [key2Id]: kp2.publicKeyPem,
    });

    expect(() => resolveConfig({}, { RSI_ADAPTER_TRUSTED_PROOF_KEYS: "{bad" })).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      resolveConfig(
        {},
        { RSI_ADAPTER_TRUSTED_PROOF_KEYS: JSON.stringify({ "-bad": kp1.publicKeyBase64Url }) },
      ),
    ).toThrow(/invalid key_id/);
    expect(() =>
      resolveConfig(
        {},
        { RSI_ADAPTER_TRUSTED_PROOF_KEYS: JSON.stringify({ [key1Id]: "not-a-key" }) },
      ),
    ).toThrow(/43-char base64url/);
    expect(() => resolveConfig({}, { RSI_ADAPTER_REQUIRE_PROOF_SIGNATURE: "maybe" })).toThrow(
      /must be true, false, 1, or 0/,
    );
  });

  it("reconciles pending rollback intents on startRsiAdapter boot before serving requests", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rsi-boot-reconcile-"));
    cleanupDirs.push(root);
    const stateDir = path.join(root, "state");
    const penguinDir = path.join(root, "penguin");
    const agentStateDir = path.join(
      penguinDir,
      "projects",
      "default_project",
      "agents",
      "agent-1",
      "agent_state",
    );
    const skillsDir = path.join(agentStateDir, "skills");
    await mkdir(skillsDir, { recursive: true });
    await writeFile(path.join(agentStateDir, "system_config.yaml"), "name: agent-1\n");

    const name = "boot-skill";
    const beforeContent = `---\nname: ${name}\ndescription: demo\n---\n\nbefore\n`;
    await mkdir(path.join(skillsDir, name), { recursive: true });
    await writeFile(path.join(skillsDir, name, "SKILL.md"), beforeContent);
    const beforeHash = computeSkillBundleSha256([
      { rel_path: "SKILL.md", bytes: Buffer.from(beforeContent, "utf8") },
    ]);

    const preDb = openAdapterDatabase(stateDir);
    const preEngine = createSkillEngine({
      db: preDb,
      stateDir,
      sourceId: "src-boot",
      harnessType: "penguin",
    });
    const after = buildSignedPushPayload({
      name,
      body: "after",
      base: beforeHash,
      sourceId: "src-boot",
      agentId: "agent-1",
      requestId: "req-boot",
    });
    const pushed = await preEngine.push(skillsDir, "agent-1", after.payload);

    const intentId = "rbi_boot_crash";
    const parkingDir = path.join(skillsDir, ".rsi-staging", `rb-${intentId}`);
    await mkdir(parkingDir, { recursive: true });
    preDb.skills.beginRollbackIntent({
      intentId,
      backupId: pushed.backup_id!,
      sourceId: "src-boot",
      agentId: "agent-1",
      skillsDir,
      names: [name],
      expectedHashes: { [name]: after.bundleHash },
      parkingDir,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    // Simulate completed swap back to beforeContent without DB commit.
    await writeFile(path.join(skillsDir, name, "SKILL.md"), beforeContent);
    preDb.close();

    const started = await startRsiAdapter({
      host: "127.0.0.1",
      port: 0,
      stateDir,
      penguinDataDir: penguinDir,
      sourceId: "src-boot",
      agentId: "agent-1",
      controlTokens: [{ token: FULL, scopes: ["control:read", "skills:write"] }],
      statusOverlay: false,
    });
    try {
      const res = await fetch(`${started.url}/v1/skills/rollback`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${FULL}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          backup_id: pushed.backup_id,
          expected_current_hashes: { [name]: after.bundleHash },
        }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ already_restored: true, restored: [name] });
    } finally {
      await started.close();
    }
  });

  it("pushes a snapshot to an RSI server with the ingest bearer", async () => {
    let captured:
      | { authorization: string | undefined; body: { mode?: string; source_id?: string } }
      | undefined;
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          mode?: string;
          source_id?: string;
        };
        captured = { authorization: req.headers.authorization, body };
        if (req.headers.authorization !== "Bearer ingest-secret") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: {
                code: "unauthorized",
                message: "no",
                phase: "push_traces",
                retryable: false,
                repair_hint: "auth",
              },
            }),
          );
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            accepted: "stored",
            stored_revision: 1,
            sync: { state: "synced", stored_revision: 1 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const stored = await pushSnapshotToRsiServer({
        serverUrl: `http://127.0.0.1:${port}`,
        ingestToken: "ingest-secret",
        snapshot: snapshotOf(),
      });
      expect(stored.accepted).toBe("stored");
      expect(captured?.authorization).toBe("Bearer ingest-secret");
      expect(captured?.body.mode).toBe("snapshot");
      expect(captured?.body.source_id).toBe("src");

      await expect(
        pushSnapshotToRsiServer({
          serverUrl: `http://127.0.0.1:${port}`,
          ingestToken: "wrong",
          snapshot: snapshotOf(),
        }),
      ).rejects.toBeInstanceOf(RsiError);

      const driver = stubDriver();
      const all = await pushAllSessions({
        serverUrl: `http://127.0.0.1:${port}`,
        ingestToken: "ingest-secret",
        driver,
        assignRevision: () => 1,
      });
      expect(all).toHaveLength(1);
      expect(all[0]?.accepted).toBe("stored");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
