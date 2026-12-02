/**
 * The hooks HTTP surface.
 *
 * - `GET /v1/hooks/status` passes `hook_id` through and omits it when absent.
 * - `DELETE /v1/hooks/:id` reads `purge_buffer` from an optional JSON body: absent, empty, true
 *   and false are all distinguished; invalid JSON or a non-boolean is a 400 invalid_request.
 * - A driver's `hook_not_found` becomes a 404 error envelope.
 */
import { describe, expect, it } from "vitest";
import {
  RsiError,
  type HarnessCapabilities,
  type HookInstallResponse,
  type HookStatus,
  type HookStatusResponse,
  type HookUninstallResponse,
} from "@prismshadow/rsi-protocol";
import { FULL_VISIBILITY } from "../src/config.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { createAdapterApp } from "../src/http/app.js";
import { controlCredential } from "../src/http/gate.js";
import { openAdapterDatabase } from "../src/db.js";

const TOKEN = "token-hooks";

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
  hooks: { install: true, events: ["Stop", "SessionEnd"] },
  eval: { run: false },
};

function hookStatus(hookId = "stop"): HookStatus {
  return {
    hook_id: hookId,
    status: "pending_trust",
    trust_status: "untrusted",
    current_hash: "sha256:abc",
    is_managed: false,
    installed_paths: ["/home/dev/.codex/hooks.json"],
    config_backup_paths: [],
    delivery: { source_revision: 1, pending_count: 0, buffer_bytes: 0 },
    action_required: "trust_hook",
  };
}

function makeApp(calls: { status: (string | undefined)[]; remove: [string, boolean][] }) {
  const driver: HarnessDriver = {
    harnessType: "codex",
    capabilities: () => CAPABILITIES,
    async listTraces() {
      return { sessions: [], page: 1, page_size: 200, has_more: false };
    },
    async pullTrace() {
      throw new RsiError("session_not_found", "none", { phase: "pull_traces" });
    },
    async resolveSkillsDir() {
      return "/tmp/skills";
    },
    hooks: {
      async install(): Promise<HookInstallResponse> {
        return { changed: true, dry_run: false, hook: hookStatus(), changes: ["append"] };
      },
      async status(hookId?: string): Promise<HookStatusResponse> {
        calls.status.push(hookId);
        if (hookId === "missing") {
          throw new RsiError("hook_not_found", "No such hook.", { phase: "hook" });
        }
        return { hooks: [hookStatus(hookId ?? "stop")] };
      },
      async remove(hookId: string, purge: boolean): Promise<HookUninstallResponse> {
        calls.remove.push([hookId, purge]);
        return { hook_id: hookId, removed: true, purged_count: purge ? 2 : 0 };
      },
    },
  };
  const db = openAdapterDatabase(":memory:");
  return createAdapterApp({
    driver,
    engine: {
      async pull() {
        throw new Error("unused");
      },
      async push() {
        throw new Error("unused");
      },
      async rollback() {
        throw new Error("unused");
      },
      async reconcile() {
        return { completed: [], aborted: [], failed: [] };
      },
    },
    db,
    sourceId: "src",
    connectionModes: ["push", "pull"],
    accessLevel: "white_box",
    defaultVisibility: FULL_VISIBILITY,
    tokens: [controlCredential(TOKEN, ["hooks:read", "hooks:manage"])],
  });
}

async function call(
  app: ReturnType<typeof makeApp>,
  method: string,
  route: string,
  body?: string,
): Promise<Response> {
  return await app.request(route, {
    method,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body } : {}),
  });
}

describe("hooks HTTP surface", () => {
  it("passes hook_id through status and omits it when absent", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    const all = await call(app, "GET", "/v1/hooks/status");
    expect(all.status).toBe(200);
    expect(calls.status).toEqual([undefined]);
    const one = await call(app, "GET", "/v1/hooks/status?hook_id=stop");
    expect(one.status).toBe(200);
    expect(calls.status).toEqual([undefined, "stop"]);
  });

  it("turns a driver's hook_not_found into 404", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    const response = await call(app, "GET", "/v1/hooks/status?hook_id=missing");
    expect(response.status).toBe(404);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "hook_not_found",
    );
  });

  it("defaults purge_buffer to false when the DELETE has no body", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    const response = await call(app, "DELETE", "/v1/hooks/stop");
    expect(response.status).toBe(200);
    expect(calls.remove).toEqual([["stop", false]]);
    expect(((await response.json()) as { purged_count: number }).purged_count).toBe(0);
  });

  it("reads purge_buffer from the DELETE body", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    const response = await call(app, "DELETE", "/v1/hooks/stop", '{"purge_buffer":true}');
    expect(response.status).toBe(200);
    expect(calls.remove).toEqual([["stop", true]]);
    expect(((await response.json()) as { purged_count: number }).purged_count).toBe(2);
  });

  it("treats an empty DELETE body as the default", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    const response = await call(app, "DELETE", "/v1/hooks/stop", "  ");
    expect(response.status).toBe(200);
    expect(calls.remove).toEqual([["stop", false]]);
  });

  it("refuses invalid JSON and a non-boolean purge_buffer", async () => {
    const calls = { status: [] as (string | undefined)[], remove: [] as [string, boolean][] };
    const app = makeApp(calls);
    for (const body of ["{ not json", '{"purge_buffer":"yes"}', "[]"]) {
      const response = await call(app, "DELETE", "/v1/hooks/stop", body);
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        "invalid_request",
      );
    }
    expect(calls.remove).toEqual([]);
  });
});
