/**
 * Enterprise console authorization, multi-tenant isolation, audit logs, and TTL revision GC:
 * - Given a minted console token, its secret starts with rsi_con_, its default scopes exclude
 *   sources:manage, skills:override, and tokens:manage, and it cannot authenticate to /v1/traces/push.
 * - Given console tokens scoped to project or (project, agent), reads and writes in another
 *   project or another agent are denied (404/403), and sources:manage gates PUT/DELETE /sources.
 * - Given control_token supplied via admin or console source registration, the ciphertext is stored
 *   encrypted at rest in SQLite and never echoed back in responses (only has_control_token: true).
 * - Given source, token, and console operations, rsi_audit_log records actor, token_id, and action.
 * - Given a console token on a server with experiment drivers, GET /console/v1/session reports
 *   every stage the drivers can run.
 * - Given a console token on a server without drivers, GET /console/v1/session reports every
 *   experiment stage as unavailable.
 * - Given 1,000 expired old revisions plus latest and pinned revisions, runRevisionGcOnce purges all
 *   expired unpinned revisions and deletes unreferenced blobs within < 1,000 ms while preserving
 *   every latest and pinned revision.
 * - Given startRsiServer with master.key creation, runGcNow() runs cleanly and close() stops timers.
 */
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runRevisionGcOnce } from "../src/service/gc.js";
import { DEFAULT_WORKBENCH_CONSOLE_SCOPES } from "../src/service/keys.js";
import { startRsiServer } from "../src/server.js";
import {
  ADMIN,
  admin,
  NOW,
  openStack,
  push,
  recordsOf,
  sealedHeader,
  snapshotPush,
} from "./helpers.js";

function bearerHeaders(token: string, json = false): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}

describe("console tokens, multi-tenant isolation, and audit logs", () => {
  const stacks: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (stacks.length > 0) await stacks.pop()!.close();
  });

  it("isolates console vs ingest tokens, project/agent tenants, and sources:manage scopes", async () => {
    const stack = await openStack();
    stacks.push(stack);

    // Mint default console token for (p1, agent-a) -> excludes sources:manage / override / tokens:manage.
    const defaultConRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", agent_id: "agent-a", name: "wb-a" }),
    });
    expect(defaultConRes.status).toBe(201);
    const defaultConBody = (await defaultConRes.json()) as {
      token: { token_id: string; project_id: string; agent_id: string | null; scopes: string[] };
      secret: string;
    };
    expect(defaultConBody.secret.startsWith("rsi_con_")).toBe(true);
    expect(defaultConBody.token.scopes).toEqual([...DEFAULT_WORKBENCH_CONSOLE_SCOPES]);
    expect(defaultConBody.token.scopes).not.toContain("sources:manage");
    expect(defaultConBody.token.scopes).not.toContain("skills:override");
    expect(defaultConBody.token.scopes).not.toContain("tokens:manage");

    // Console token cannot push traces to /v1/traces/push (401).
    const pushAttempt = await push(
      stack.app,
      snapshotPush(recordsOf("nope")),
      defaultConBody.secret,
    );
    expect(pushAttempt.status).toBe(401);

    // Register two sources in p1 (agent-a vs agent-b) and one in p2.
    expect(
      (
        await admin(stack.app, "/admin/v1/sources", {
          method: "POST",
          body: JSON.stringify({
            source_id: "src-p1-a",
            project_id: "p1",
            agent_id: "agent-a",
            harness_type: "penguin",
            connection_modes: ["push"],
          }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await admin(stack.app, "/admin/v1/sources", {
          method: "POST",
          body: JSON.stringify({
            source_id: "src-p1-b",
            project_id: "p1",
            agent_id: "agent-b",
            harness_type: "codex",
            connection_modes: ["push"],
          }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await admin(stack.app, "/admin/v1/sources", {
          method: "POST",
          body: JSON.stringify({
            source_id: "src-p2",
            project_id: "p2",
            agent_id: "agent-a",
            harness_type: "codex",
            connection_modes: ["push"],
          }),
        })
      ).status,
    ).toBe(201);

    // Import one session per source.
    for (const [sourceId, sessionId] of [
      ["src-p1-a", "sess-a"],
      ["src-p1-b", "sess-b"],
      ["src-p2", "sess-p2"],
    ] as const) {
      await admin(stack.app, "/admin/v1/sessions/import", {
        method: "POST",
        body: JSON.stringify(
          snapshotPush(recordsOf(sessionId), { source_id: sourceId, session_id: sessionId }),
        ),
      });
    }

    // Mint ingest token on src-p1-a and confirm it cannot call /console/v1/*.
    const ingRes = await admin(stack.app, "/admin/v1/sources/src-p1-a/tokens", {
      method: "POST",
      body: JSON.stringify({ role: "ingest", name: "ing" }),
    });
    const ingSecret = ((await ingRes.json()) as { secret: string }).secret;
    const ingOnConsole = await stack.app.request("/console/v1/session", {
      headers: bearerHeaders(ingSecret),
    });
    expect(ingOnConsole.status).toBe(403);

    // Default console token sees only (p1, agent-a) sources and sessions.
    const sessInfo = await stack.app.request("/console/v1/session", {
      headers: bearerHeaders(defaultConBody.secret),
    });
    expect(sessInfo.status).toBe(200);
    expect(await sessInfo.json()).toMatchObject({
      project_id: "p1",
      agent_id: "agent-a",
    });

    const listedSources = await stack.app.request("/console/v1/sources", {
      headers: bearerHeaders(defaultConBody.secret),
    });
    expect(
      ((await listedSources.json()) as { sources: { source_id: string }[] }).sources.map(
        (s) => s.source_id,
      ),
    ).toEqual(["src-p1-a"]);

    const listedSessions = await stack.app.request("/console/v1/sessions", {
      headers: bearerHeaders(defaultConBody.secret),
    });
    expect(
      ((await listedSessions.json()) as { sessions: { session_id: string }[] }).sessions.map(
        (s) => s.session_id,
      ),
    ).toEqual(["sess-a"]);

    // Cross-agent health / sessions access is 403; cross-project is 404.
    const crossAgentHealth = await stack.app.request("/console/v1/sources/src-p1-b/health", {
      headers: bearerHeaders(defaultConBody.secret),
    });
    expect(crossAgentHealth.status).toBe(403);
    const crossProjectHealth = await stack.app.request("/console/v1/sources/src-p2/health", {
      headers: bearerHeaders(defaultConBody.secret),
    });
    expect(crossProjectHealth.status).toBe(404);

    // Without sources:manage scope, PUT /console/v1/sources/:id returns 403.
    const deniedWrite = await stack.app.request("/console/v1/sources/src-p1-a", {
      method: "PUT",
      headers: bearerHeaders(defaultConBody.secret, true),
      body: JSON.stringify({ harness_type: "penguin" }),
    });
    expect(deniedWrite.status).toBe(403);

    // Mint a console token with sources:manage for (p1, agent-a) and test encrypted control_token + health.
    const mgrConRes = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({
        project_id: "p1",
        agent_id: "agent-a",
        name: "mgr-a",
        scopes: ["experiment:read", "sources:manage"],
      }),
    });
    const mgrSecret = ((await mgrConRes.json()) as { secret: string }).secret;

    const adapterServer = createServer((req, res) => {
      if (req.url === "/v1/info" && req.headers.authorization === "Bearer ctl-live-secret") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            protocol_version: "v1",
            source_id: "src-p1-a",
            harness_type: "penguin",
            connection_modes: ["push", "pull"],
            access_level: "white_box",
            capabilities: {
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
            },
            default_visibility: {
              messages: "available",
              tool_calls: "available",
              skill_usage: "available",
              subagents: "available",
              raw_log: "available",
            },
          }),
        );
        return;
      }
      if (req.url === "/v1/skills/pull" && req.headers.authorization === "Bearer ctl-live-secret") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ pulled_at: NOW.toISOString(), skills: [] }));
        return;
      }
      res.writeHead(401);
      res.end();
    });
    await new Promise<void>((resolve) => adapterServer.listen(0, "127.0.0.1", resolve));
    const adapterPort = (adapterServer.address() as AddressInfo).port;
    try {
      const upsertRes = await stack.app.request("/console/v1/sources/src-p1-a", {
        method: "PUT",
        headers: bearerHeaders(mgrSecret, true),
        body: JSON.stringify({
          harness_type: "penguin",
          access_level: "white_box",
          connection_modes: ["push", "pull"],
          endpoint_url: `http://127.0.0.1:${adapterPort}`,
          control_token: "ctl-live-secret",
        }),
      });
      expect(upsertRes.status).toBe(200);
      const upsertText = await upsertRes.text();
      expect(upsertText).not.toContain("ctl-live-secret");
      expect(upsertText).not.toContain("v1:");
      expect(JSON.parse(upsertText)).toMatchObject({
        source: { source_id: "src-p1-a", has_control_token: true },
      });

      // Stored encrypted at rest in SQLite.
      const dbRow = stack.repo.getSource("src-p1-a")!;
      expect(dbRow.controlTokenEnc?.startsWith("v1:")).toBe(true);
      expect(dbRow.controlTokenEnc).not.toContain("ctl-live-secret");

      // Health check probes outbound AdapterClient using decrypted control_token.
      const healthRes = await stack.app.request("/console/v1/sources/src-p1-a/health", {
        headers: bearerHeaders(mgrSecret),
      });
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({
        ok: true,
        mode: "pull",
        info: { source_id: "src-p1-a", harness_type: "penguin" },
      });

      // Cross-agent mutation stays 403 and cross-project collision stays 409.
      const badAgentPut = await stack.app.request("/console/v1/sources/src-p1-b", {
        method: "PUT",
        headers: bearerHeaders(mgrSecret, true),
        body: JSON.stringify({ harness_type: "codex" }),
      });
      expect(badAgentPut.status).toBe(403);
      const badProjPut = await stack.app.request("/console/v1/sources/src-p2", {
        method: "PUT",
        headers: bearerHeaders(mgrSecret, true),
        body: JSON.stringify({ harness_type: "codex" }),
      });
      expect(badProjPut.status).toBe(409);

      // Revoking a console token locks it out immediately.
      const revRes = await admin(
        stack.app,
        `/admin/v1/console-tokens/${defaultConBody.token.token_id}`,
        { method: "DELETE" },
      );
      expect(revRes.status).toBe(204);
      const revokedUse = await stack.app.request("/console/v1/session", {
        headers: bearerHeaders(defaultConBody.secret),
      });
      expect(revokedUse.status).toBe(401);

      // Audit logs captured source.upsert + token.issue + token.revoke with zero secret leaks.
      const auditRes = await admin(stack.app, "/admin/v1/audit-logs?project_id=p1");
      expect(auditRes.status).toBe(200);
      const auditJson = (await auditRes.json()) as {
        audit_logs: Array<{ action: string; actor: string; token_id: string | null }>;
      };
      const actions = auditJson.audit_logs.map((entry) => entry.action);
      expect(actions).toContain("source.upsert");
      expect(actions).toContain("token.issue");
      expect(actions).toContain("token.revoke");
      expect(JSON.stringify(auditJson)).not.toContain("ctl-live-secret");
      expect(JSON.stringify(auditJson)).not.toContain(defaultConBody.secret);
    } finally {
      await new Promise<void>((resolve, reject) =>
        adapterServer.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
  it("reports every experiment stage its drivers can run", async () => {
    const stack = await openStack();
    stacks.push(stack);
    const minted = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", agent_id: "agent-a", name: "features" }),
    });
    const { secret } = (await minted.json()) as { secret: string };
    const res = await stack.app.request("/console/v1/session", {
      headers: bearerHeaders(secret),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      features: {
        experiment_stages: {
          diagnose_eval: true,
          diagnose: true,
          propose: true,
          holdout_eval: true,
          auto: true,
        },
      },
    });
  });

  it("reports no experiment stages when the server has no drivers", async () => {
    const stack = await openStack(() => NOW, { experimentDrivers: null });
    stacks.push(stack);
    const minted = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({ project_id: "p1", agent_id: "agent-a", name: "features-bare" }),
    });
    const { secret } = (await minted.json()) as { secret: string };
    const res = await stack.app.request("/console/v1/session", {
      headers: bearerHeaders(secret),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      features: {
        experiment_stages: {
          diagnose_eval: false,
          diagnose: false,
          propose: false,
          holdout_eval: false,
          auto: false,
        },
      },
    });
  });
});

describe("revision TTL GC and server wiring", () => {
  const dirs: string[] = [];
  const servers: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (servers.length > 0) await servers.pop()!.close();
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("purges 1,000 expired revisions in batches quickly while keeping latest and pinned revisions", async () => {
    const currentNow = new Date("2026-12-02T00:00:00.000Z");
    const stack = await openStack(() => currentNow);
    const oldAt = "2026-10-01T00:00:00.000Z";
    const freshAt = "2026-11-25T00:00:00.000Z";
    try {
      await admin(stack.app, "/admin/v1/sources", {
        method: "POST",
        body: JSON.stringify({ source_id: "src-gc", project_id: "p1", harness_type: "codex" }),
      });
      const src = stack.repo.getSource("src-gc")!;

      // Materialize 50 distinct expired blobs + pinned/latest blobs once to avoid 1,010 Windows fsyncs.
      const expiredBlobPool = Array.from({ length: 50 }, (_, idx) => {
        const recs = recordsOf(`expired-pool-${idx}`);
        const hdr = sealedHeader(`expired-pool-${idx}`, {
          source_id: "src-gc",
          session_id: "pool",
          revision: 1,
          updated_at: oldAt,
        });
        return { recs, hash: hdr.content_sha256, label: `expired-pool-${idx}` };
      });
      await Promise.all(
        expiredBlobPool.map((item) =>
          stack.blobs.writeRecords(item.hash, item.recs, { verified: true }),
        ),
      );

      // Create 1,000 expired non-latest revisions + 10 latest revisions across 10 sessions.
      const keptHashes = new Set<string>();
      for (let s = 0; s < 10; s++) {
        const sessionId = `s-${s}`;
        for (let r = 1; r <= 101; r++) {
          const isLatest = r === 101;
          const isPinned = r === 1 && s === 0;
          const poolItem =
            isLatest || isPinned ? null : expiredBlobPool[(s * 100 + r) % expiredBlobPool.length]!;
          const label = poolItem ? poolItem.label : `keep-${s}-${r}`;
          const recs = poolItem ? poolItem.recs : recordsOf(label);
          const at = isLatest && s === 0 ? freshAt : oldAt;
          const hdr = sealedHeader(label, {
            source_id: "src-gc",
            session_id: sessionId,
            revision: r,
            updated_at: at,
          });
          if (poolItem === null) {
            await stack.blobs.writeRecords(hdr.content_sha256, recs, { verified: true });
            keptHashes.add(hdr.content_sha256);
          }
          stack.repo.commitRevision({
            projectId: src.projectId,
            header: hdr,
            recordCount: 1,
            at,
          });
          if (isPinned) {
            stack.repo.pinRevision({
              pinId: "pin-keep",
              sourceId: "src-gc",
              sessionId,
              revision: 1,
              contentSha256: hdr.content_sha256,
              benchmarkId: "bench-gc",
              createdAt: oldAt,
            });
          }
        }
      }

      const start = performance.now();
      const result = await runRevisionGcOnce({
        repo: stack.repo,
        ingest: stack.ingest,
        now: () => currentNow,
        ttlDays: 30,
        batchSize: 200,
      });
      const elapsedMs = performance.now() - start;

      // 10 sessions * 100 old non-latest revisions - 1 pinned = 999 purged across 5 batches.
      expect(result.purgedRevisions).toBe(999);
      expect(result.deletedBlobs).toBe(expiredBlobPool.length);
      expect(result.batches).toBe(5);
      expect(elapsedMs).toBeLessThan(1000);

      // Pinned rev 1 and latest rev 101 of s-0 remain intact with blobs readable.
      const remainingS0 = stack.repo.listRevisions("src-gc", "s-0").map((r) => r.revision);
      expect(remainingS0).toEqual([1, 101]);
      const pinnedRev = stack.repo.getRevision("src-gc", "s-0", 1)!;
      expect(await stack.blobs.readRecords(pinnedRev.blobSha256)).toEqual(recordsOf("keep-0-1"));
      expect(await stack.blobs.readRecords(expiredBlobPool[0]!.hash)).toBeNull();
      expect(keptHashes.has(pinnedRev.blobSha256)).toBe(true);
    } finally {
      await stack.close();
    }
  });

  it("initializes master.key and executes runGcNow via startRsiServer", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-srv-gc-"));
    dirs.push(dir);
    const started = await startRsiServer({
      host: "127.0.0.1",
      port: 0,
      dataDir: dir,
      adminToken: ADMIN,
      gcIntervalMs: 0,
    });
    servers.push(started);
    expect(existsSync(path.join(dir, "master.key"))).toBe(true);
    const gcSummary = await started.runGcNow();
    expect(gcSummary.purgedRevisions).toBe(0);
    expect(gcSummary.cutoffIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await started.close();
    // Keep TS aware of NOW import used for deterministic test clocks.
    expect(NOW.getUTCFullYear()).toBe(2026);
  });
});
