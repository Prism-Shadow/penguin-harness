/**
 * Repo for the projects table: an index of ownership
 * relationships; the display name lives in project_config.toml.
 */
import type { ProjectRole, Projects } from "../project.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { withSavepoint, type Db } from "@prismshadow/penguin-library-db";
import {
  Directory,
  type ScopeFs,
  type ScopeInode,
  type ScopeNodes,
} from "@prismshadow/penguin-library-scope";

export interface ProjectRow {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}

export interface AccessibleProjectRow extends ProjectRow {
  role: ProjectRole;
}

interface ProjectsFs extends ScopeFs {
  readonly id: number;
  create(projectId: string): ScopeInode;
}

const PROJECTS = "projects";
const projectsDirectory = new Directory();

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

  #fs(): ProjectsFs {
    return this.scopeNodes.register(PROJECTS, projectsDirectory);
  }

  /**
   * COMPAT(0.3.0): Backfill pre-Scope 0.2.x `projects` rows that have neither a live Scope
   * binding nor a tombstone under /projects. A deletion under another parent must not block
   * backfill of a project with the same name.
   * Removal owner: L1 and Scope.
   */
  setup(): void {
    const directory = this.#fs();
    const projectsId = directory.id;
    // A detached /projects ends legacy backfill, even if the directory was later recreated.
    if (this.scopeNodes.tombstonedIds(this.scopeNodes.root().id, PROJECTS).length) return;
    for (const row of this.listAll()) {
      if (
        directory.walk([row.projectId]) === null &&
        this.scopeNodes.tombstonedIds(projectsId, row.projectId).length === 0
      ) {
        directory.create(row.projectId);
      }
    }
  }

  insert(row: ProjectRow): void {
    withSavepoint(this.db, () => {
      this.db
        .prepare("INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, ?, ?)")
        .run(row.projectId, row.ownerUserId, row.createdAt);
      this.#fs().create(row.projectId);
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

  /** Admins have member access without a grant. Only the actual owner gets the owner role. */
  listAccessible(userId: string, projectId?: string): AccessibleProjectRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.project_id, p.owner_user_id, p.created_at,
                CASE WHEN p.owner_user_id = :uid THEN 'owner' ELSE 'member' END AS role
         FROM projects p
         WHERE ${projectId === undefined ? "" : "p.project_id = :pid AND "}
               (p.owner_user_id = :uid
                OR EXISTS (SELECT 1 FROM users WHERE user_id = :uid AND is_admin = 1)
                OR EXISTS (SELECT 1 FROM project_members m
                       WHERE m.project_id = p.project_id AND m.user_id = :uid))
         ORDER BY p.created_at ASC, p.project_id ASC`,
      )
      .all(projectId === undefined ? { uid: userId } : { uid: userId, pid: projectId });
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
    withSavepoint(this.db, () => {
      this.db.prepare("DELETE FROM projects WHERE project_id = ?").run(projectId);
      // One-way retirement: Project deletion soft-unlinks its Scope binding;
      // Scope unlink never deletes physical project directories or projects rows.
      this.scopeNodes.unlink(this.#fs().id, projectId);
    });
  }
}
