import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { projectDir, projectRunDir } from "@prismshadow/penguin-core";
import { readStoredServerId } from "@prismshadow/penguin-library-scope/server-identity";
import type { Scope } from "@prismshadow/penguin-library-scope/scope";
import type { ScopeLifecycleContext } from "@prismshadow/penguin-library-scope/lifecycle";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import {
  ObservabilityScopeParticipant,
  type UsageStore,
} from "@prismshadow/penguin-library-observability";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { apiClient, createTestApp, provisionUser, type TestApp } from "./helpers.js";

const PROJECT = "ann-gone";
const AGENT = "extra_agent";
const SESSION = "sess-gone-0001";
const AT = "2026-01-01T00:00:00.000Z";

async function setupSeeded(opts?: Parameters<typeof createTestApp>[0]) {
  const t = await createTestApp(opts);
  const { cookie, user } = await provisionUser(t.app, "ann");
  const owner = apiClient(t.app, cookie);
  expect((await owner.post("/api/projects", { projectId: PROJECT, name: "gone" })).status).toBe(
    201,
  );
  expect((await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: AGENT })).status).toBe(
    201,
  );
  const scopeId = t.deps.tree
    .api<ScopeNodes>("ScopeStoreModule", "ScopeNodes")
    .ensure([{ kind: "project", id: PROJECT }]).id;

  t.deps.sessionsRepo.insert({
    sessionId: SESSION,
    projectId: PROJECT,
    agentId: AGENT,
    provider: "anthropic",
    modelId: "claude-sonnet-4-6",
    workspace: "tmp",
    approvalMode: "allow-all",
    title: null,
    client: "web",
    createdAt: AT,
    lastActiveAt: AT,
  } satisfies SessionRow);
  t.deps.schedulesRepo.registerOrSync({
    scopeId,
    agentId: AGENT,
    name: "nightly",
    startAtMs: 0,
    defHash: "h",
    creatorUserId: user.userId,
  });
  t.deps.tree.api<UsageStore>("ObservabilityModule", "UsageStore").insert({
    ts: AT,
    date: "2026-01-01",
    scopeId,
    agentId: AGENT,
    sessionId: SESSION,
    originSessionId: null,
    provider: "anthropic",
    modelId: "claude-sonnet-4-6",
    cacheRead: 0,
    cacheWrite: 0,
    output: 5,
    total: 5,
  });
  t.deps.errorsRepo.insert({
    ts: AT,
    date: "2026-01-01",
    scopeId,
    agentId: AGENT,
    sessionId: SESSION,
    source: "process",
    kind: "unexpected",
    code: "internal",
    status: null,
    message: "seeded error",
  });
  t.deps.tree.api<TraceIndexRepo>("TracesModule", "TraceIndexStore").upsertSession({
    sessionId: SESSION,
    scopeId,
    agentId: AGENT,
    source: "user",
    workspace: "tmp",
    title: null,
    provider: null,
    modelId: null,
    firstTs: AT,
    metaRead: true,
  });
  t.deps.orgCacheRepo.syncDeskSessions(PROJECT, "org-1", [
    { sessionId: SESSION, agentId: AGENT, current: true },
  ]);
  t.deps.tree.api<AgentApi>("AgentApiModule", "AgentApi").insertKey({
    keyId: "key-1",
    scopeId,
    agentId: AGENT,
    tokenHash: "hash-1",
    prefix: "pg_1234",
    name: "test",
    createdBy: user.userId,
    createdAt: AT,
    lastUsedAt: null,
  });
  expect(
    (await owner.patch("/api/me/drafts", { drafts: { [`chat:${PROJECT}`]: { text: "unsent" } } }))
      .status,
  ).toBe(204);
  mkdirSync(projectRunDir(t.root, PROJECT), { recursive: true });
  writeFileSync(path.join(projectRunDir(t.root, PROJECT), "workbench.socket"), "");
  return { t, owner, user, scopeId };
}

const count = (t: TestApp, table: string, col = "project_id", val: string | number = PROJECT) =>
  (
    t.deps.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`).get(val) as {
      n: number;
    }
  ).n;

describe("Project ScopeLifecycle (soft-delete default + explicit purge)", () => {
  it("soft-deletes by default: unlinks dentry, tombstones inode, revokes API keys, and retains durable data & folder", async () => {
    const { t, owner, user, scopeId } = await setupSeeded();
    try {
      expect((await owner.delete(`/api/projects/${PROJECT}`)).status).toBe(204);
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).not.toContain(PROJECT);
      expect((await owner.get(`/api/projects/${PROJECT}/models`)).status).toBe(404);
      const drafts = Object.keys(
        ((await (await owner.get("/api/me/drafts")).json()) as { drafts: object }).drafts,
      );
      expect(drafts).not.toContain(`chat:${PROJECT}`);
      expect(
        t.deps.db
          .prepare("SELECT target_id FROM scope_dentries WHERE kind = 'project' AND slug = ?")
          .get(PROJECT),
      ).toBeUndefined();
      const inode = t.deps.db
        .prepare("SELECT nlink, deleted_at FROM scope_inodes WHERE id = ?")
        .get(scopeId) as { nlink: number; deleted_at: string | null };
      expect(inode.nlink).toBe(0);
      expect(inode.deleted_at).toBeTruthy();
      // Key auth is automatically revoked via dentry unlink while the row survives in scope_agent_api_keys.
      expect(
        t.deps.tree.api<AgentApi>("AgentApiModule", "AgentApi").findKeyByHash("hash-1"),
      ).toBeNull();
      expect(count(t, "scope_agent_api_keys", "scope_id", scopeId)).toBe(1);
      expect(count(t, "scope_usage_records", "scope_id", scopeId)).toBe(1);
      expect(count(t, "scope_error_records", "scope_id", scopeId)).toBe(1);
      expect(t.deps.sessionsRepo.listByProject(PROJECT)).toHaveLength(1);
      expect(count(t, "scope_trace_sessions", "scope_id", scopeId)).toBe(1);
      expect(t.deps.orgCacheRepo.deskSessions(PROJECT, "org-1")).toHaveLength(1);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(true);
    } finally {
      await t.cleanup();
    }
  });

  it("purges all participants, owner data, and run dirs on ?purge=true (and respects participant overrides)", async () => {
    const seen: Array<{ scope: Scope; ctx: ScopeLifecycleContext }> = [];
    const { t, owner, user, scopeId } = await setupSeeded({
      nodes: [
        [
          ObservabilityScopeParticipant,
          {
            participant: {
              onScopeDeleting: (scope: Scope, ctx: ScopeLifecycleContext) =>
                seen.push({ scope, ctx }),
            },
          },
        ],
      ],
    });
    try {
      expect((await owner.delete(`/api/projects/${PROJECT}?purge=true`)).status).toBe(204);
      expect(seen).toEqual([
        expect.objectContaining({
          scope: {
            serverId: readStoredServerId(t.root),
            containers: [{ kind: "project", id: PROJECT }],
          },
          ctx: expect.objectContaining({ reason: "user_delete", mode: "purge", scopeId }),
        }),
      ]);
      expect(count(t, "scope_usage_records", "scope_id", scopeId)).toBe(1);
      expect(count(t, "scope_agent_api_keys", "scope_id", scopeId)).toBe(0);
      expect(t.deps.sessionsRepo.listByProject(PROJECT)).toEqual([]);
      expect(count(t, "scope_trace_sessions", "scope_id", scopeId)).toBe(0);
      expect(t.deps.orgCacheRepo.deskSessions(PROJECT, "org-1")).toEqual([]);
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).not.toContain(PROJECT);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(false);
      expect(existsSync(projectRunDir(t.root, PROJECT))).toBe(false);
    } finally {
      await t.cleanup();
    }
  });

  it("aborts without tombstoning when a participant refuses", async () => {
    const { t, owner, user } = await setupSeeded({
      nodes: [
        [
          ObservabilityScopeParticipant,
          {
            participant: {
              onScopeDeleting: () => {
                throw new Error("refused");
              },
            },
          },
        ],
      ],
    });
    try {
      expect((await owner.delete(`/api/projects/${PROJECT}`)).status).toBe(500);
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).toContain(PROJECT);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(true);
    } finally {
      await t.cleanup();
    }
  });
});
