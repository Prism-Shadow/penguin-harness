/**
 * verify-codex-loop six-scenario runner against a live adapter and a stub L3 mirror.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { afterEach, describe, expect, it } from "vitest";
import {
  arbitrateRevisionPush,
  filterSnapshotByVisibility,
  generateProofKeyPair,
  type HarnessCapabilities,
  type SessionSnapshot,
  type StoredRevision,
  type TracesPushPayload,
} from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase } from "../src/db.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { createAdapterApp } from "../src/http/app.js";
import { controlCredential } from "../src/http/gate.js";
import { createSkillEngine } from "../src/skills/engine.js";
import {
  runVerifyCodexLoop,
  type VerifyCodexLoopFlags,
  type VerifyCodexLoopReport,
} from "../scripts/verify-codex-loop.js";

const CONTROL = "control-full";
const INGEST = "ingest-token";
const ADMIN = "admin-token";
const SOURCE = "src-verify";
const SESSION = "sess-main";

interface PinRow {
  pin_id: string;
  source_id: string;
  session_id: string;
  revision: number;
}

interface MockL3Options {
  brokenDuplicate?: boolean;
}

function minimalSnapshot(): SessionSnapshot {
  const base: SessionSnapshot = {
    session_id: SESSION,
    source_id: SOURCE,
    harness_type: "codex",
    started_at: "2026-12-03T00:00:00.000Z",
    started_at_source: "session_index",
    updated_at: "2026-12-03T00:00:00.000Z",
    status: "idle",
    revision: 1,
    content_sha256: "pending",
    metadata_sha256: "pending",
    visibility: { ...FULL_VISIBILITY, raw_log: "unavailable" },
    gaps: [{ domain: "raw_log", reason: "unsupported" }],
    child_sessions: [{ session_id: "child-1", relation: "subagent", readable: true }],
    records: [
      {
        type: "session_meta",
        timestamp: "2026-12-03T00:00:00.000Z",
        payload: {
          type: "session_update",
          session_id: SESSION,
          provider: "verify",
          model_id: "m",
        },
      },
    ] as unknown as SessionSnapshot["records"],
  };
  return filterSnapshotByVisibility(base);
}

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function createMockL3(options: MockL3Options = {}): {
  url: Promise<string>;
  close: () => Promise<void>;
} {
  const sessions = new Map<string, StoredRevision>();
  const pins: PinRow[] = [];

  const storeKey = (sourceId: string, sessionId: string) => `${sourceId}\0${sessionId}`;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const auth = req.headers.authorization ?? "";

    if (url.pathname === "/v1/traces/push" && req.method === "POST") {
      if (auth !== `Bearer ${INGEST}`) {
        json(res, 401, {
          error: {
            code: "unauthorized",
            message: "no",
            phase: "push_traces",
            retryable: false,
            repair_hint: "auth",
          },
        });
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as TracesPushPayload;
        const header = payload.mode === "snapshot" ? payload.snapshot : payload.header;
        const sessionId = header.session_id;
        const key = storeKey(payload.source_id, sessionId);
        const existing = sessions.get(key) ?? null;
        const decision = arbitrateRevisionPush(existing, payload);
        if (decision.kind === "accepted_new") {
          sessions.set(key, {
            revision: decision.revision,
            content_sha256: decision.header.content_sha256,
            metadata_sha256: decision.header.metadata_sha256,
            visibility: decision.header.visibility,
            records: decision.records,
          });
          json(res, 200, {
            accepted: "stored",
            stored_revision: decision.revision,
            sync: { state: "synced", stored_revision: decision.revision },
          });
          return;
        }
        if (decision.kind === "accepted_duplicate") {
          const accepted = options.brokenDuplicate ? "stored" : "duplicate";
          json(res, 200, {
            accepted,
            stored_revision: decision.stored_revision,
            sync: { state: "synced", stored_revision: decision.stored_revision },
          });
          return;
        }
        if (decision.kind === "stale_ignored") {
          json(res, 200, {
            accepted: "stale_ignored",
            stored_revision: decision.stored_revision,
            sync: { state: "synced", stored_revision: decision.stored_revision },
          });
          return;
        }
        json(res, 409, {
          error: {
            code: decision.kind,
            message: "conflict",
            phase: "push_traces",
            retryable: false,
          },
        });
      });
      return;
    }

    if (!url.pathname.startsWith("/admin/v1/") || auth !== `Bearer ${ADMIN}`) {
      json(res, auth === `Bearer ${ADMIN}` ? 404 : 401, {
        error: { code: auth === `Bearer ${ADMIN}` ? "not_found" : "unauthorized", message: "no" },
      });
      return;
    }

    const sessionMatch = url.pathname.match(/^\/admin\/v1\/sessions\/([^/]+)\/([^/]+)$/);
    if (sessionMatch && req.method === "GET") {
      const [, sourceId, sessionId] = sessionMatch;
      const stored = sessions.get(
        storeKey(decodeURIComponent(sourceId!), decodeURIComponent(sessionId!)),
      );
      if (stored === undefined) {
        json(res, 404, { error: { code: "session_not_found", message: "missing" } });
        return;
      }
      const header: SessionSnapshot = {
        session_id: sessionId!,
        source_id: sourceId!,
        harness_type: "codex",
        started_at: "2026-12-03T00:00:00.000Z",
        started_at_source: "session_index",
        updated_at: "2026-12-03T00:00:00.000Z",
        status: "idle",
        revision: stored.revision,
        content_sha256: stored.content_sha256,
        metadata_sha256: stored.metadata_sha256,
        visibility: { ...FULL_VISIBILITY, raw_log: "unavailable" },
        child_sessions: [{ session_id: "child-1", relation: "subagent", readable: true }],
        gaps: [{ domain: "raw_log", reason: "unsupported" }],
        records: [],
      };
      json(res, 200, {
        session: { session_id: sessionId, source_id: sourceId, stored_revision: stored.revision },
        revision: { revision: stored.revision, header },
        records: stored.records,
      });
      return;
    }

    const pinMatch = url.pathname.match(
      /^\/admin\/v1\/sessions\/([^/]+)\/([^/]+)\/revisions\/(\d+)\/pin$/,
    );
    if (pinMatch && req.method === "POST") {
      const [, sourceId, sessionId, revisionText] = pinMatch;
      const pin_id = `pin-${pins.length + 1}`;
      pins.push({
        pin_id,
        source_id: decodeURIComponent(sourceId!),
        session_id: decodeURIComponent(sessionId!),
        revision: Number(revisionText),
      });
      json(res, 201, {
        pin: {
          pin_id,
          source_id: decodeURIComponent(sourceId!),
          session_id: decodeURIComponent(sessionId!),
          revision: Number(revisionText),
          benchmark_id: "bench-verify",
        },
      });
      return;
    }

    const delRev = url.pathname.match(
      /^\/admin\/v1\/sessions\/([^/]+)\/([^/]+)\/revisions\/(\d+)$/,
    );
    if (delRev && req.method === "DELETE") {
      const [, sourceId, sessionId, revisionText] = delRev;
      const revision = Number(revisionText);
      const pinned = pins.some(
        (p) =>
          p.source_id === decodeURIComponent(sourceId!) &&
          p.session_id === decodeURIComponent(sessionId!) &&
          p.revision === revision,
      );
      if (pinned) {
        json(res, 409, {
          error: {
            code: "revision_pinned",
            message: "pinned",
            phase: "admin",
            retryable: false,
            repair_hint: "",
          },
        });
        return;
      }
      const key = storeKey(decodeURIComponent(sourceId!), decodeURIComponent(sessionId!));
      const stored = sessions.get(key);
      if (stored !== undefined && stored.revision === revision) {
        json(res, 409, {
          error: {
            code: "revision_is_latest",
            message: "latest",
            phase: "admin",
            retryable: false,
            repair_hint: "",
          },
        });
        return;
      }
      res.writeHead(204);
      res.end();
      return;
    }

    const unpinMatch = url.pathname.match(/^\/admin\/v1\/pins\/([^/]+)$/);
    if (unpinMatch && req.method === "DELETE") {
      const pinId = decodeURIComponent(unpinMatch[1]!);
      const index = pins.findIndex((p) => p.pin_id === pinId);
      if (index < 0) {
        json(res, 404, { error: { code: "pin_not_found", message: "missing" } });
        return;
      }
      pins.splice(index, 1);
      res.writeHead(204);
      res.end();
      return;
    }

    json(res, 404, { error: { code: "not_found", message: "no route" } });
  });

  const ready = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });

  return {
    url: ready.then((port) => `http://127.0.0.1:${port}`),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function seedPlatformSession(platformUrl: string, snapshot: SessionSnapshot): Promise<void> {
  const response = await fetch(`${platformUrl}/v1/traces/push`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${INGEST}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ mode: "snapshot", source_id: SOURCE, snapshot }),
  });
  expect(response.status).toBe(200);
}

async function listenAdapter(app: ReturnType<typeof createAdapterApp>): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  return await new Promise((resolve, reject) => {
    const httpServer: ServerType = serve(
      { fetch: app.fetch, hostname: "127.0.0.1", port: 0 },
      (info) => {
        resolve({
          url: `http://127.0.0.1:${info.port}`,
          close: () =>
            new Promise<void>((res, rej) => {
              httpServer.close((error) => (error ? rej(error) : res()));
            }),
        });
      },
    );
    httpServer.on("error", reject);
  });
}

interface StackOptions {
  evalRun: boolean;
  requireProofSignature: boolean;
  trustedKey?: { keyId: string; publicKey: string; privateKeyPem: string };
  snapshot?: SessionSnapshot;
}

async function startStack(
  options: StackOptions,
  l3: MockL3Options = {},
): Promise<{
  adapterUrl: string;
  platformUrl: string;
  keyPemPath?: string;
  keyId?: string;
  close: () => Promise<void>;
}> {
  const root = await mkdtemp(path.join(os.tmpdir(), "rsi-verify-loop-"));
  const stateDir = path.join(root, "state");
  const skillsDir = path.join(root, "skills");
  await mkdir(skillsDir, { recursive: true });
  const db = openAdapterDatabase(stateDir);
  const snapshot = options.snapshot ?? minimalSnapshot();
  const capabilities = (evalRun: boolean): HarnessCapabilities => ({
    traces: { list: true, pull: true, push: true, source_replay: false },
    skills: {
      pull: true,
      push: true,
      rollback: true,
      needs_manual_approval: false,
      scopes: [],
      writable: true,
    },
    hooks: { install: true, events: ["Stop"] },
    eval: { run: evalRun },
  });
  const driver: HarnessDriver = {
    harnessType: "codex",
    capabilities: () => capabilities(options.evalRun),
    async listTraces() {
      return { sessions: [], page: 1, page_size: 50, has_more: false };
    },
    async pullTrace(req) {
      if (req.session_id !== SESSION) {
        return { snapshot: { ...snapshot, session_id: req.session_id } };
      }
      return { snapshot };
    },
    async resolveSkillsDir() {
      return skillsDir;
    },
    hooks: {
      async install() {
        return { changed: false, dry_run: false, hook: {} as never, changes: [] };
      },
      async status() {
        return { hooks: [{ hook_id: "stop", status: "active", trust_status: "trusted" } as never] };
      },
      async remove() {
        return { hook_id: "stop", removed: true, purged_count: 0 };
      },
    },
    ...(options.evalRun
      ? {
          async evalRun(body: { async?: boolean }) {
            if (body.async === true) {
              return { job_id: "job-verify", state: "queued" as const };
            }
            return {
              status: "completed" as const,
              session_id: "eval-sess",
              duration_ms: 1,
              artifacts: [{ rel_path: "out.txt", bytes: 2, sha256: "sha256:00" }],
              candidate_hashes: {},
            };
          },
          async evalJob(jobId: string) {
            if (jobId !== "job-verify") {
              throw new Error("job_not_found");
            }
            return {
              job_id: jobId,
              state: "completed" as const,
              created_at: "2026-12-03T00:00:00.000Z",
              updated_at: "2026-12-03T00:00:01.000Z",
              result: {
                status: "completed" as const,
                session_id: "eval-sess",
                duration_ms: 1,
                artifacts: [{ rel_path: "out.txt", bytes: 2, sha256: "sha256:00" }],
                candidate_hashes: {},
              },
            };
          },
        }
      : {}),
  };
  const trusted = options.trustedKey;
  const engine = createSkillEngine({
    db,
    stateDir,
    sourceId: SOURCE,
    harnessType: "codex",
    ...(trusted !== undefined
      ? {
          trustedProofKeys: { [trusted.keyId]: trusted.publicKey },
          requireProofSignature: options.requireProofSignature,
        }
      : { requireProofSignature: options.requireProofSignature }),
  });
  const app = createAdapterApp({
    driver,
    engine,
    db,
    sourceId: SOURCE,
    connectionModes: ["push", "pull"],
    accessLevel: "white_box",
    defaultVisibility: FULL_VISIBILITY,
    tokens: [
      controlCredential(CONTROL, [
        "control:read",
        "skills:write",
        "hooks:read",
        "hooks:manage",
        "eval:run",
      ]),
    ],
  });
  const adapter = await listenAdapter(app);
  const platform = createMockL3(l3);
  const platformUrl = await platform.url;
  await seedPlatformSession(platformUrl, snapshot);
  let keyPemPath: string | undefined;
  if (trusted !== undefined) {
    keyPemPath = path.join(root, "proof.pem");
    await writeFile(keyPemPath, trusted.privateKeyPem, "utf8");
  }
  return {
    adapterUrl: adapter.url,
    platformUrl,
    ...(keyPemPath !== undefined ? { keyPemPath } : {}),
    ...(trusted !== undefined ? { keyId: trusted.keyId } : {}),
    close: async () => {
      await adapter.close();
      await platform.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function baseFlags(stack: Awaited<ReturnType<typeof startStack>>): VerifyCodexLoopFlags {
  return {
    adapterUrl: stack.adapterUrl,
    controlToken: CONTROL,
    sessionId: SESSION,
    platformUrl: stack.platformUrl,
    ingestToken: INGEST,
    adminToken: ADMIN,
    sourceId: SOURCE,
    skillName: "rsi-verify-smoke",
    allowWriteback: true,
    ...(stack.keyPemPath !== undefined ? { proofPrivateKeyPem: stack.keyPemPath } : {}),
    ...(stack.keyId !== undefined ? { proofKeyId: stack.keyId } : {}),
    codexHome: path.join(os.tmpdir(), "codex-verify-missing"),
  };
}

function scenario(report: VerifyCodexLoopReport, n: number) {
  const row = report.scenarios.find((s) => s.scenario === n);
  expect(row).toBeDefined();
  return row!;
}

describe("verify-codex-loop", () => {
  const stacks: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (stacks.length > 0) {
      await stacks.pop()!();
    }
  });

  it("passes all six scenarios with write-back, L3 arbitration, and eval", async () => {
    const kp = generateProofKeyPair();
    const stack = await startStack({
      evalRun: true,
      requireProofSignature: true,
      trustedKey: {
        keyId: "l3-key",
        publicKey: kp.publicKeyBase64Url,
        privateKeyPem: kp.privateKeyPem,
      },
    });
    stacks.push(stack.close);
    const report = await runVerifyCodexLoop(baseFlags(stack), {
      inspectIsolation: () => ({ docker: true, bubblewrap: false, backend: "docker" }),
      existsSync: () => true,
      codexVersion: () => "codex-test",
    });
    for (let n = 1; n <= 6; n++) {
      expect(scenario(report, n).outcome).toBe("pass");
    }
  });

  it("fails scenario 3 when arbitration returns the wrong duplicate result", async () => {
    const kp = generateProofKeyPair();
    const stack = await startStack(
      {
        evalRun: false,
        requireProofSignature: true,
        trustedKey: {
          keyId: "l3-key",
          publicKey: kp.publicKeyBase64Url,
          privateKeyPem: kp.privateKeyPem,
        },
      },
      { brokenDuplicate: true },
    );
    stacks.push(stack.close);
    const flags = { ...baseFlags(stack), allowWriteback: false };
    const report = await runVerifyCodexLoop(flags, { codexVersion: () => "" });
    expect(scenario(report, 3).outcome).toBe("fail");
  });

  it("fails scenario 5 when forged proof is accepted", async () => {
    const stack = await startStack({ evalRun: false, requireProofSignature: false });
    stacks.push(stack.close);
    const flags = { ...baseFlags(stack), allowWriteback: false };
    const report = await runVerifyCodexLoop(flags, { codexVersion: () => "" });
    expect(scenario(report, 5).outcome).toBe("fail");
  });

  it("skips scenario 6 when eval.run is false", async () => {
    const kp = generateProofKeyPair();
    const stack = await startStack({
      evalRun: false,
      requireProofSignature: true,
      trustedKey: {
        keyId: "l3-key",
        publicKey: kp.publicKeyBase64Url,
        privateKeyPem: kp.privateKeyPem,
      },
    });
    stacks.push(stack.close);
    const report = await runVerifyCodexLoop(baseFlags(stack), { codexVersion: () => "" });
    const s6 = scenario(report, 6);
    expect(s6.outcome).toBe("skip");
    expect(s6.detail).toContain("capabilities.eval.run is false");
  });
});
