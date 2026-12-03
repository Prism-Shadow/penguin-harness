/** Scope-native Agent API repo backed by scope_agent_api / scope_agent_api_keys (INTEGER scope_id). */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ApprovalMode } from "@prismshadow/penguin-library-session";
import type { Db } from "@prismshadow/penguin-library-db";
import { DEFAULT_API_CONCURRENT_RUNS } from "./agent-api.js";
import type { AgentApi, AgentApiKeyRow, AgentApiPatch, AgentApiRow } from "./agent-api.js";

type Row = Record<string, unknown>;

function settingsOf(r: Row): AgentApiRow {
  return {
    scopeId: Number(r.scope_id),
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

function keyOf(r: Row): AgentApiKeyRow {
  return {
    keyId: r.key_id as string,
    scopeId: Number(r.scope_id),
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

  get(scopeId: number, agentId: string): AgentApiRow | null {
    const r = this.db
      .prepare("SELECT * FROM scope_agent_api WHERE scope_id = ? AND agent_id = ?")
      .get(scopeId, agentId);
    return r ? settingsOf(r as Row) : null;
  }

  set(scopeId: number, agentId: string, patch: AgentApiPatch, at: string): AgentApiRow {
    const cur = this.get(scopeId, agentId);
    const next: AgentApiRow = {
      scopeId,
      agentId,
      enabled: patch.enabled ?? cur?.enabled ?? false,
      open: patch.open ?? cur?.open ?? false,
      approvalMode: patch.approvalMode ?? cur?.approvalMode ?? "allow-all",
      model: patch.model === undefined ? (cur?.model ?? null) : patch.model,
      thinkingLevel:
        patch.thinkingLevel === undefined ? (cur?.thinkingLevel ?? null) : patch.thinkingLevel,
      workspace: patch.workspace === undefined ? (cur?.workspace ?? null) : patch.workspace,
      maxConcurrentRuns:
        patch.maxConcurrentRuns ?? cur?.maxConcurrentRuns ?? DEFAULT_API_CONCURRENT_RUNS,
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

  enabledAgents(scopeId: number): string[] {
    const rows = this.db
      .prepare("SELECT agent_id FROM scope_agent_api WHERE scope_id = ? AND enabled = 1")
      .all(scopeId) as Row[];
    return rows.map((r) => r.agent_id as string);
  }

  listKeys(scopeId: number, agentId: string): AgentApiKeyRow[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM scope_agent_api_keys WHERE scope_id = ? AND agent_id = ? ORDER BY created_at, key_id",
      )
      .all(scopeId, agentId) as Row[];
    return rows.map(keyOf);
  }

  insertKey(row: AgentApiKeyRow & { tokenHash: string }): void {
    this.db
      .prepare(
        `INSERT INTO scope_agent_api_keys
           (key_id, scope_id, agent_id, token_hash, prefix, name, created_by, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.keyId,
        row.scopeId,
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
    // Only keys whose scope still has a live VFS dentry authenticate (unlinking auto-revokes keys).
    const r = this.db
      .prepare(
        `SELECT k.* FROM scope_agent_api_keys k
         WHERE k.token_hash = ?
           AND EXISTS (SELECT 1 FROM scope_dentries d WHERE d.target_id = k.scope_id)`,
      )
      .get(tokenHash);
    return r ? keyOf(r as Row) : null;
  }

  touchKey(keyId: string, at: string): void {
    this.db
      .prepare("UPDATE scope_agent_api_keys SET last_used_at = ? WHERE key_id = ?")
      .run(at, keyId);
  }

  deleteKey(scopeId: number, agentId: string, keyId: string): boolean {
    const res = this.db
      .prepare(
        "DELETE FROM scope_agent_api_keys WHERE key_id = ? AND scope_id = ? AND agent_id = ?",
      )
      .run(keyId, scopeId, agentId);
    return Number(res.changes) > 0;
  }

  deleteByAgent(scopeId: number, agentId: string): void {
    this.db
      .prepare("DELETE FROM scope_agent_api_keys WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
    this.db
      .prepare("DELETE FROM scope_agent_api WHERE scope_id = ? AND agent_id = ?")
      .run(scopeId, agentId);
  }

  deleteByScopeIds(scopeIds: readonly number[]): void {
    if (scopeIds.length === 0) return;
    const ph = scopeIds.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM scope_agent_api_keys WHERE scope_id IN (${ph})`).run(...scopeIds);
    this.db.prepare(`DELETE FROM scope_agent_api WHERE scope_id IN (${ph})`).run(...scopeIds);
  }
}
