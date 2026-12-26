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

const ACCESSIBLE_SELECT = `SELECT p.project_id, p.owner_user_id, p.created_at,
          CASE WHEN p.owner_user_id = :uid THEN 'owner' ELSE 'member' END AS role
   FROM projects p`;
const ACCESSIBLE_FILTER = `(p.owner_user_id = :uid
      OR EXISTS (SELECT 1 FROM project_members m
                 WHERE m.project_id = p.project_id AND m.user_id = :uid))
     AND NOT EXISTS (SELECT 1 FROM temp.project_reservations r
                     WHERE r.project_id = p.project_id)`;

function mapRow(r: Record<string, unknown>): ProjectRow {
  return {
    projectId: r.project_id as string,
    ownerUserId: r.owner_user_id as string,
    createdAt: r.created_at as string,
  };
}

function mapAccessibleRow(r: Record<string, unknown>): AccessibleProjectRow {
  return { ...mapRow(r), role: r.role as ProjectRole };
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
        if (this.isReserved(row.projectId)) continue;
        directory.create(row.projectId);
      }
    }
  }

  insert(row: ProjectRow): void {
    withSavepoint(this.db, () => {
      if (this.isReserved(row.projectId)) throw new Error("Project creation in progress");
      this.insertRow(row);
      this.#fs().create(row.projectId);
    });
  }

  private insertRow(row: ProjectRow): void {
    this.db
      .prepare("INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, ?, ?)")
      .run(row.projectId, row.ownerUserId, row.createdAt);
  }

  // Connection-local: a new repo during hot reload must see in-flight creates.
  private ensureReservations(): void {
    this.db.exec(
      "CREATE TEMP TABLE IF NOT EXISTS project_reservations (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL UNIQUE)",
    );
  }

  private isReserved(projectId: string): boolean {
    this.ensureReservations();
    return !!this.db
      .prepare("SELECT 1 FROM temp.project_reservations WHERE project_id = ?")
      .get(projectId);
  }

  reserve(row: ProjectRow): { publish(): void; release(): void } {
    const { projectId } = row;
    this.ensureReservations();
    const id = withSavepoint(this.db, () => {
      this.insertRow(row);
      return this.db
        .prepare("INSERT INTO temp.project_reservations (project_id) VALUES (?)")
        .run(projectId).lastInsertRowid;
    });
    const clear = () =>
      this.db.prepare("DELETE FROM temp.project_reservations WHERE id = ?").run(id).changes;
    return {
      publish: () => {
        withSavepoint(this.db, () => {
          if (!clear() || !this.findById(projectId)) throw new Error("Project reservation lost");
          this.#fs().create(projectId);
        });
      },
      release: () => {
        withSavepoint(this.db, () => {
          if (clear()) this.db.prepare("DELETE FROM projects WHERE project_id = ?").run(projectId);
        });
      },
    };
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

  /** One published Project owned by or shared with the user (with their role), or null. */
  findAccessible(userId: string, projectId: string): AccessibleProjectRow | null {
    this.ensureReservations();
    const r = this.db
      .prepare(`${ACCESSIBLE_SELECT} WHERE p.project_id = :pid AND ${ACCESSIBLE_FILTER}`)
      .get({ uid: userId, pid: projectId });
    return r ? mapAccessibleRow(r) : null;
  }

  /** Published Projects owned by or shared with the current user (including their role), ascending by creation time. */
  listAccessible(userId: string): AccessibleProjectRow[] {
    this.ensureReservations();
    const rows = this.db
      .prepare(
        `${ACCESSIBLE_SELECT} WHERE ${ACCESSIBLE_FILTER} ORDER BY p.created_at ASC, p.project_id ASC`,
      )
      .all({ uid: userId });
    return rows.map(mapAccessibleRow);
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
