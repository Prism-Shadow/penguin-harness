/**
 * Adapter HTTP surface: auth before capability, accurate /v1/info, 501 for hooks and eval,
 * a JSON envelope for an unknown path, the skills.push body cap, and the outbound push client.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  RsiError,
  type HarnessCapabilities,
  type SessionSnapshot,
} from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { createAdapterApp } from "../src/http/app.js";
import { controlCredential } from "../src/http/gate.js";
import { pushAllSessions, pushSnapshotToRsiServer } from "../src/push/client.js";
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

function stubDriver(): HarnessDriver {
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
      return path.join(os.tmpdir(), "rsi-skills");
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
  let stateDir: string | undefined;
  let db: AdapterDatabase | undefined;

  afterEach(async () => {
    db?.close();
    if (stateDir !== undefined) await rm(stateDir, { recursive: true, force: true });
  });

  async function app() {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-http-"));
    stateDir = dir;
    const database = openAdapterDatabase(dir);
    db = database;
    const driver = stubDriver();
    return createAdapterApp({
      driver,
      engine: createSkillEngine({ db: database, sourceId: "src", harnessType: "penguin" }),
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
