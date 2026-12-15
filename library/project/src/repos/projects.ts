/**
 * Repo for the projects table: an index of ownership
 * relationships; the display name lives in project_config.toml.
 */
import type { ProjectRole, Projects } from "../project.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";

export interface ProjectRow {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}

export interface AccessibleProjectRow extends ProjectRow {
  role: ProjectRole;
}

function mapRow(r: Record<string, unknown>): ProjectRow {
  return {
    projectId: r.project_id as string,
    ownerUserId: r.owner_user_id as string,
    createdAt: r.created_at as string,
  };
}

@Component()
export class ProjectsRepo implements Projects {
  @Use() private readonly db!: Db;
  @Use() private readonly scopeNodes!: ScopeNodes;
  private spSeq = 0;

  private withSavepoint<T>(fn: () => T): T {
    const sp = `projects_scope_${++this.spSeq}`;
    this.db.exec(`SAVEPOINT ${sp}`);
    try {
      const out = fn();
      this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      return out;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
        this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Preserve original error if enclosing transaction already rolled back.
      }
      throw err;
    }
  }

  /**
   * COMPAT(0.3.0): Backfill pre-Scope 0.2.x `projects` rows that have neither a live Scope
   * binding nor an existing tombstone. Tombstoned slugs are skipped so Scope `unlink` is never
   * resurrected across restarts or reloads.
   * Removal owner: L1 and Scope.
   */
  setup(): void {
    for (const row of this.listAll()) {
      if (
        this.scopeNodes.walk([{ kind: "project", id: row.projectId }]) === null &&
        this.scopeNodes.tombstonedIds("project", row.projectId).length === 0
      ) {
        this.scopeNodes.ensure([{ kind: "project", id: row.projectId }]);
      }
    }
  }

  insert(row: ProjectRow): void {
    this.withSavepoint(() => {
      this.db
        .prepare("INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, ?, ?)")
        .run(row.projectId, row.ownerUserId, row.createdAt);
      this.scopeNodes.ensure([{ kind: "project", id: row.projectId }]);
    });
  }

  findById(projectId: string): ProjectRow | null {
    const r = this.db.prepare("SELECT * FROM projects WHERE project_id = ?").get(projectId);
    return r ? mapRow(r) : null;
  }

  /** All Projects (used by the scheduler's reconciliation scan), ascending by creation time. */
  listAll(): ProjectRow[] {
    const rows = this.db
      .prepare("SELECT * FROM projects ORDER BY created_at ASC, project_id ASC")
      .all();
    return rows.map((r) => mapRow(r as Record<string, unknown>));
  }

  /** Projects owned by or shared with the current user (including their role), ascending by creation time. */
  listAccessible(userId: string): AccessibleProjectRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.project_id, p.owner_user_id, p.created_at,
                CASE WHEN p.owner_user_id = :uid THEN 'owner' ELSE 'member' END AS role
         FROM projects p
         WHERE p.owner_user_id = :uid
            OR EXISTS (SELECT 1 FROM project_members m
                       WHERE m.project_id = p.project_id AND m.user_id = :uid)
         ORDER BY p.created_at ASC, p.project_id ASC`,
      )
      .all({ uid: userId });
    return rows.map((r) => ({
      ...mapRow(r),
      role: r.role as ProjectRole,
    }));
  }

  /** All Projects owned by a given user (used for cascading cleanup when an admin deletes a user). */
  listByOwner(userId: string): ProjectRow[] {
    const rows = this.db
      .prepare("SELECT * FROM projects WHERE owner_user_id = ? ORDER BY created_at ASC")
      .all(userId);
    return rows.map(mapRow);
  }

  delete(projectId: string): void {
    this.withSavepoint(() => {
      this.db.prepare("DELETE FROM projects WHERE project_id = ?").run(projectId);
      // One-way retirement: Project deletion soft-unlinks its Scope binding;
      // Scope unlink never deletes physical project directories or projects rows.
      this.scopeNodes.unlink(this.scopeNodes.root().id, "project", projectId);
    });
  }
}
