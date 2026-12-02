/**
 * Scope-native Agent API repo backed by scope_agent_api / scope_agent_api_keys
 * (keyed by INTEGER scope_id referencing scope_inodes). Unlinking a scope's dentry
 * immediately stops its API keys from authenticating without deleting the rows.
 */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ApprovalMode } from "@prismshadow/penguin-library-session";
import type { Db } from "@prismshadow/penguin-library-db";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import { DEFAULT_API_CONCURRENT_RUNS } from "./agent-api.js";
import type { AgentApi, AgentApiKeyRow, AgentApiPatch, AgentApiRow } from "./agent-api.js";

type Row = Record<string, unknown>;

function settingsOf(r: Row, projectId: string): AgentApiRow {
  return {
    projectId,
    agentId: r.agent_id as string,
    enabled: Number(r.enabled) === 1,
    open: Number(r.open) === 1,
    approvalMode: r.approval_mode as ApprovalMode,
    model:
      r.provider === null
        ? null
        : { provider: r.provider as string, modelId: r.model_id as string },
    thinkingLevel: r.thinking_level as AgentApiRow["thinkingLevel"],
    workspace: r.workspace as string | null,
    maxConcurrentRuns: Number(r.max_concurrent_runs),
    updatedAt: r.updated_at as string,
  };
}

function keyOf(r: Row, projectId: string): AgentApiKeyRow {
  return {
    keyId: r.key_id as string,
    projectId,
    agentId: r.agent_id as string,
    prefix: r.prefix as string,
    name: r.name as string,
    createdBy: r.created_by as string,
    createdAt: r.created_at as string,
    lastUsedAt: (r.last_used_at as string | null) ?? null,
  };
}

@Component()
export class AgentApiRepo implements AgentApi {
  @Use() private readonly db!: Db;
  @Use() private readonly scopeNodes?: ScopeNodes;

  private resolveLiveScopeId(projectId: string): number | null {
    if (this.scopeNodes !== undefined) {
      const node = this.scopeNodes.walk([{ kind: "project", id: projectId }]);
      if (node !== null) return node.id;
    }
    const row = this.db
      .prepare("SELECT target_id FROM scope_dentries WHERE kind = 'project' AND slug = ?")
      .get(projectId) as { target_id: number } | undefined;
    return row === undefined ? null : Number(row.target_id);
  }

  private ensureScopeId(projectId: string): number {
    if (this.scopeNodes !== undefined) {
      return this.scopeNodes.ensure([{ kind: "project", id: projectId }]).id;
    }
    const existing = this.resolveLiveScopeId(projectId);
    if (existing !== null) return existing;
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
      )
      .run(now);
    const rootRow = this.db.prepare("SELECT id FROM scope_inodes WHERE uid = 'root'").get() as {
      id: number;
    };
    const uid = `project_${crypto.randomBytes(8).toString("hex")}`;
    const ins = this.db
      .prepare(
        "INSERT INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, 'project', 1, ?)",
      )
      .run(uid, now);
    const targetId = Number(ins.lastInsertRowid);
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, 'project', ?, ?)",
      )
      .run(Number(rootRow.id), projectId, targetId);
    return targetId;
  }

  get(projectId: string, agentId: string): AgentApiRow | null {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId === null) return null;
    const r = this.db
      .prepare("SELECT * FROM scope_agent_api WHERE scope_id = ? AND agent_id = ?")
      .get(scopeId, agentId);
    return r ? settingsOf(r as Row, projectId) : null;
  }

  set(projectId: string, agentId: string, patch: AgentApiPatch, at: string): AgentApiRow {
    const scopeId = this.ensureScopeId(projectId);
    const current = this.get(projectId, agentId);
    const next: AgentApiRow = {
      projectId,
      agentId,
      enabled: patch.enabled ?? current?.enabled ?? false,
      open: patch.open ?? current?.open ?? false,
      approvalMode: patch.approvalMode ?? current?.approvalMode ?? "allow-all",
      model: patch.model === undefined ? (current?.model ?? null) : patch.model,
      thinkingLevel:
        patch.thinkingLevel === undefined ? (current?.thinkingLevel ?? null) : patch.thinkingLevel,
      workspace: patch.workspace === undefined ? (current?.workspace ?? null) : patch.workspace,
      maxConcurrentRuns:
        patch.maxConcurrentRuns ?? current?.maxConcurrentRuns ?? DEFAULT_API_CONCURRENT_RUNS,
      updatedAt: at,
    };
    this.db
      .prepare(
        `INSERT INTO scope_agent_api (scope_id, agent_id, enabled, open, approval_mode, provider, model_id, thinking_level, workspace, max_concurrent_runs, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(scope_id, agent_id) DO UPDATE SET
           enabled = excluded.enabled, open = excluded.open,
           approval_mode = excluded.approval_mode, provider = excluded.provider,
           model_id = excluded.model_id, thinking_level = excluded.thinking_level,
           workspace = excluded.workspace, max_concurrent_runs = excluded.max_concurrent_runs,
           updated_at = excluded.updated_at`,
      )
      .run(
        scopeId,
        agentId,
        next.enabled ? 1 : 0,
        next.open ? 1 : 0,
        next.approvalMode,
        next.model?.provider ?? null,
        next.model?.modelId ?? null,
        next.thinkingLevel,
        next.workspace,
        next.maxConcurrentRuns,
        next.updatedAt,
      );
    return next;
  }

  enabledAgents(projectId: string): string[] {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId === null) return [];
    const rows = this.db
      .prepare("SELECT agent_id FROM scope_agent_api WHERE scope_id = ? AND enabled = 1")
      .all(scopeId) as Row[];
    return rows.map((r) => r.agent_id as string);
  }

  listKeys(projectId: string, agentId: string): AgentApiKeyRow[] {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId === null) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM scope_agent_api_keys WHERE scope_id = ? AND agent_id = ?
         ORDER BY created_at, key_id`,
      )
      .all(scopeId, agentId) as Row[];
    return rows.map((r) => keyOf(r, projectId));
  }

  insertKey(row: AgentApiKeyRow & { tokenHash: string }): void {
    const scopeId = this.ensureScopeId(row.projectId);
    this.db
      .prepare(
        `INSERT INTO scope_agent_api_keys
           (key_id, scope_id, agent_id, token_hash, prefix, name, created_by, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.keyId,
        scopeId,
        row.agentId,
        row.tokenHash,
        row.prefix,
        row.name,
        row.createdBy,
        row.createdAt,
        row.lastUsedAt,
      );
  }

  findKeyByHash(tokenHash: string): AgentApiKeyRow | null {
    // Joining live scope_dentries automatically revokes keys of soft-deleted scopes (401)
    // without deleting their rows.
    const r = this.db
      .prepare(
        `SELECT k.*, d.slug AS project_id
         FROM scope_agent_api_keys k
         JOIN scope_dentries d ON d.target_id = k.scope_id
         WHERE k.token_hash = ?
         LIMIT 1`,
      )
      .get(tokenHash) as Row | undefined;
    return r ? keyOf(r, r.project_id as string) : null;
  }

  touchKey(keyId: string, at: string): void {
    this.db
      .prepare("UPDATE scope_agent_api_keys SET last_used_at = ? WHERE key_id = ?")
      .run(at, keyId);
  }

  deleteKey(projectId: string, agentId: string, keyId: string): boolean {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId === null) return false;
    const result = this.db
      .prepare(
        "DELETE FROM scope_agent_api_keys WHERE key_id = ? AND scope_id = ? AND agent_id = ?",
      )
      .run(keyId, scopeId, agentId);
    return Number(result.changes) > 0;
  }

  deleteByAgent(projectId: string, agentId: string): void {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId === null) return;
    this.db
      .prepare("DELETE FROM scope_agent_api_keys WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
    this.db
      .prepare("DELETE FROM scope_agent_api WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
  }

  deleteByProject(projectId: string): void {
    const scopeId = this.resolveLiveScopeId(projectId);
    if (scopeId !== null) this.deleteByScopeIds([scopeId]);
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const placeholders = scopeIds.map(() => "?").join(", ");
    this.db
      .prepare(`DELETE FROM scope_agent_api_keys WHERE scope_id IN (${placeholders})`)
      .run(...scopeIds);
    this.db
      .prepare(`DELETE FROM scope_agent_api WHERE scope_id IN (${placeholders})`)
      .run(...scopeIds);
  }
}
