/**
 * Deleting a Project runs the unified cascade (PRFC-0029's ScopeLifecycle): the owner
 * (ProjectService) drains the runs, hands the scope to the lifecycle, and removes only its
 * own data — the Projects row, the Agents' index rows and the folder. Every other domain
 * tears its own rows down in the participants its library contributes, and the workbench
 * run dirs are swept in the deleted phase.
 *
 * - With the observability participant stood in for by a recorder, its rows survive and the
 *   recorder saw the scope and the reason: the rows of the domains the owner no longer
 *   names are cleared by the lifecycle, not by the owner.
 * - With every participant live, one deletion clears all seven domains' rows, the owner's
 *   own data, and the run dirs.
 * - A participant that refuses aborts the cascade before the owner removed anything: the
 *   row and the folder survive, and the caller is told the deletion failed.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { projectDir, projectRunDir } from "@prismshadow/penguin-core";
import { readStoredServerId } from "@prismshadow/penguin-library-scope/server-identity";
import type { Scope } from "@prismshadow/penguin-library-scope/scope";
import type { ScopeLifecycleContext } from "@prismshadow/penguin-library-scope/lifecycle";
import {
  ObservabilityScopeParticipant,
  type UsageStore,
} from "@prismshadow/penguin-library-observability";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "ann-gone";
const AGENT = "extra_agent";
const SESSION = "sess-gone-0001";
const AT = "2026-01-01T00:00:00.000Z";

type Client = ReturnType<typeof apiClient>;

/** One project the user created over the API, with one Agent of its own. */
async function createProject(owner: Client): Promise<void> {
  const created = await owner.post("/api/projects", { projectId: PROJECT, name: "gone" });
  expect(created.status).toBe(201);
  const agent = await owner.post(`/api/projects/${PROJECT}/agents`, { agentId: AGENT });
  expect(agent.status).toBe(201);
}

/** Seed one row (or folder) in every domain the cascade reaches: the owner's and each participant's. */
async function seedAll(t: TestApp, owner: Client, userId: string): Promise<void> {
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
    projectId: PROJECT,
    agentId: AGENT,
    name: "nightly",
    startAtMs: 0,
    defHash: "h",
    creatorUserId: userId,
  });
  t.deps.tree.api<UsageStore>("ObservabilityModule", "UsageStore").insert({
    ts: AT,
    date: "2026-01-01",
    projectId: PROJECT,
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
    projectId: PROJECT,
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
    projectId: PROJECT,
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
    keyId: "key-0001",
    projectId: PROJECT,
    agentId: AGENT,
    tokenHash: "a".repeat(64),
    prefix: "penguin_aaaa",
    name: "seeded key",
    createdBy: userId,
    createdAt: AT,
    lastUsedAt: null,
  });
  expect(
    (await owner.patch("/api/me/drafts", { drafts: { [`chat:${PROJECT}`]: { text: "unsent" } } }))
      .status,
  ).toBe(204);
  mkdirSync(path.join(projectDir(t.root, PROJECT), "sessions"), { recursive: true });
  writeFileSync(path.join(projectDir(t.root, PROJECT), "sessions", "index.json"), "{}");
  mkdirSync(projectRunDir(t.root, PROJECT), { recursive: true });
  writeFileSync(path.join(projectRunDir(t.root, PROJECT), "workbench.socket"), "");
}

function countRows(t: TestApp, table: string): number {
  const row = t.deps.db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id = ?`)
    .get(PROJECT) as { n: number };
  return row.n;
}

describe("a Project's deletion runs the scope cascade", () => {
  it("drives the participants: a stood-in recorder sees the scope while its rows survive", async () => {
    const seen: Array<{ scope: Scope; ctx: ScopeLifecycleContext }> = [];
    const t = await createTestApp({
      nodes: [
        [
          ObservabilityScopeParticipant,
          {
            participant: {
              onScopeDeleting: (scope: Scope, ctx: ScopeLifecycleContext) => {
                seen.push({ scope, ctx });
              },
            },
          },
        ],
      ],
    });
    try {
      const { cookie, user } = await provisionUser(t.app, "ann");
      const owner = apiClient(t.app, cookie);
      await createProject(owner);
      await seedAll(t, owner, user.userId);
      expect(countRows(t, "usage_records")).toBe(1);

      expect((await owner.delete(`/api/projects/${PROJECT}?purge=true`)).status).toBe(204);

      const serverId = readStoredServerId(t.root);
      expect(seen).toEqual([
        expect.objectContaining({
          scope: { serverId, containers: [{ kind: "project", id: PROJECT }] },
          ctx: expect.objectContaining({ reason: "user_delete", mode: "purge" }),
        }),
      ]);
      // The recorder replaced the participant, so its rows survive while other participants purge.
      expect(countRows(t, "usage_records")).toBe(1);
      expect(countRows(t, "error_records")).toBe(1);
      expect(t.deps.sessionsRepo.listByProject(PROJECT)).toEqual([]);
      expect(countRows(t, "trace_sessions")).toBe(0);
      expect(t.deps.orgCacheRepo.deskSessions(PROJECT, "org-1")).toEqual([]);
      expect(
        t.deps.tree.api<AgentApi>("AgentApiModule", "AgentApi").listKeys(PROJECT, AGENT),
      ).toEqual([]);
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).not.toContain(PROJECT);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(false);
    } finally {
      await t.cleanup();
    }
  });

  it("soft-deletes by default: tombstones scope_nodes, hides project, clears drafts, and retains durable data & folder", async () => {
    const t = await createTestApp();
    try {
      const { cookie, user } = await provisionUser(t.app, "ann");
      const owner = apiClient(t.app, cookie);
      await createProject(owner);
      await seedAll(t, owner, user.userId);

      expect((await owner.delete(`/api/projects/${PROJECT}`)).status).toBe(204);

      // Hidden from access and API (404), ephemeral drafts cleared, tombstone recorded in scope_nodes.
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).not.toContain(PROJECT);
      expect((await owner.get(`/api/projects/${PROJECT}/models`)).status).toBe(404);
      const drafts = Object.keys(
        ((await (await owner.get("/api/me/drafts")).json()) as { drafts: object }).drafts,
      );
      expect(drafts).not.toContain(`chat:${PROJECT}`);
      const dentry = t.deps.db
        .prepare("SELECT target_id FROM scope_dentries WHERE kind = 'project' AND slug = ?")
        .get(PROJECT);
      expect(dentry).toBeUndefined();
      const tombstone = t.deps.db
        .prepare(
          "SELECT nlink, deleted_at FROM scope_inodes WHERE kind = 'project' AND deleted_at IS NOT NULL",
        )
        .get() as { nlink: number; deleted_at: string | null } | undefined;
      expect(tombstone?.nlink).toBe(0);
      expect(tombstone?.deleted_at).toBeTruthy();

      // Durable domain records and on-disk folder stay intact (never destroyed by soft-delete).
      expect(countRows(t, "usage_records")).toBe(1);
      expect(countRows(t, "error_records")).toBe(1);
      expect(t.deps.sessionsRepo.listByProject(PROJECT)).toHaveLength(1);
      expect(countRows(t, "trace_sessions")).toBe(1);
      expect(t.deps.orgCacheRepo.deskSessions(PROJECT, "org-1")).toHaveLength(1);
      // Soft-delete immediately revokes live Agent API key lookup while retaining the row in scope_agent_api_keys.
      expect(
        t.deps.tree.api<AgentApi>("AgentApiModule", "AgentApi").listKeys(PROJECT, AGENT),
      ).toEqual([]);
      expect(
        (t.deps.db.prepare("SELECT COUNT(*) AS n FROM scope_agent_api_keys").get() as { n: number })
          .n,
      ).toBe(1);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(true);
    } finally {
      await t.cleanup();
    }
  });

  it("clears every participant's rows, the owner's own data and the run dirs on ?purge=true", async () => {
    const t = await createTestApp();
    try {
      const { cookie, user } = await provisionUser(t.app, "ann");
      const owner = apiClient(t.app, cookie);
      await createProject(owner);
      await seedAll(t, owner, user.userId);

      expect((await owner.delete(`/api/projects/${PROJECT}?purge=true`)).status).toBe(204);

      expect(t.deps.sessionsRepo.listByProject(PROJECT)).toEqual([]);
      expect(countRows(t, "schedule_state")).toBe(0);
      expect(countRows(t, "usage_records")).toBe(0);
      expect(countRows(t, "error_records")).toBe(0);
      expect(countRows(t, "trace_sessions")).toBe(0);
      expect(t.deps.orgCacheRepo.deskSessions(PROJECT, "org-1")).toEqual([]);
      expect(
        t.deps.tree.api<AgentApi>("AgentApiModule", "AgentApi").listKeys(PROJECT, AGENT),
      ).toEqual([]);
      expect(
        (t.deps.db.prepare("SELECT COUNT(*) AS n FROM scope_agent_api_keys").get() as { n: number })
          .n,
      ).toBe(0);
      const drafts = Object.keys(
        ((await (await owner.get("/api/me/drafts")).json()) as { drafts: object }).drafts,
      );
      expect(drafts).not.toContain(`chat:${PROJECT}`);
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).not.toContain(PROJECT);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(false);
      expect(existsSync(projectRunDir(t.root, PROJECT))).toBe(false);
    } finally {
      await t.cleanup();
    }
  });

  it("keeps the scope whole when a participant refuses", async () => {
    const t = await createTestApp({
      nodes: [
        [
          ObservabilityScopeParticipant,
          {
            participant: {
              onScopeDeleting: () => {
                throw new Error("the records domain refuses");
              },
            },
          },
        ],
      ],
    });
    try {
      const { cookie, user } = await provisionUser(t.app, "ann");
      const owner = apiClient(t.app, cookie);
      await createProject(owner);
      await seedAll(t, owner, user.userId);

      expect((await owner.delete(`/api/projects/${PROJECT}`)).status).toBe(500);

      // The deleting phase aborted before the owner touched anything.
      expect(t.deps.projectService.accessibleProjectIds(user.userId)).toContain(PROJECT);
      expect(existsSync(projectDir(t.root, PROJECT))).toBe(true);
    } finally {
      await t.cleanup();
    }
  });
});
