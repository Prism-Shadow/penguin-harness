/**
 * Repo for the projects table: an index of ownership relationships; visibility is governed
 * by live VFS mount edges in scope_dentries so soft-deleting (unlinking) a Project hides it
 * without deleting the row or triggering ON DELETE CASCADE.
 */
import crypto from "node:crypto";
import type { ProjectRole, Projects } from "../project.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";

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

  private ensureProjectDentry(projectId: string, createdAt: string): void {
    const rootRow = this.db.prepare("SELECT id FROM scope_inodes WHERE uid = 'root'").get() as
      { id: number } | undefined;
    let rootId: number;
    if (rootRow === undefined) {
      const res = this.db
        .prepare(
          "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
        )
        .run(createdAt);
      rootId =
        Number(res.lastInsertRowid) ||
        (this.db.prepare("SELECT id FROM scope_inodes WHERE uid = 'root'").get() as { id: number })
          .id;
    } else {
      rootId = Number(rootRow.id);
    }
    const existing = this.db
      .prepare(
        "SELECT target_id FROM scope_dentries WHERE parent_id = ? AND kind = 'project' AND slug = ?",
      )
      .get(rootId, projectId);
    if (existing !== undefined) return;
    const uid = `project:${projectId}:${crypto.randomBytes(6).toString("hex")}`;
    const ins = this.db
      .prepare(
        "INSERT INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, 'project', 1, ?)",
      )
      .run(uid, createdAt);
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, 'project', ?, ?)",
      )
      .run(rootId, projectId, Number(ins.lastInsertRowid));
  }

  insert(row: ProjectRow): void {
    this.db
      .prepare("INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, ?, ?)")
      .run(row.projectId, row.ownerUserId, row.createdAt);
    this.ensureProjectDentry(row.projectId, row.createdAt);
  }

  findById(projectId: string): ProjectRow | null {
    const r = this.db
      .prepare(
        `SELECT p.* FROM projects p
         JOIN scope_dentries d ON d.kind = 'project' AND d.slug = p.project_id
         WHERE p.project_id = ?`,
      )
      .get(projectId);
    return r ? mapRow(r) : null;
  }

  /** All live Projects (used by the scheduler's reconciliation scan), ascending by creation time. */
  listAll(): ProjectRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.* FROM projects p
         JOIN scope_dentries d ON d.kind = 'project' AND d.slug = p.project_id
         ORDER BY p.created_at ASC, p.project_id ASC`,
      )
      .all();
    return rows.map((r) => mapRow(r as Record<string, unknown>));
  }

  /** Live Projects owned by or shared with the current user (including their role). */
  listAccessible(userId: string): AccessibleProjectRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.project_id, p.owner_user_id, p.created_at,
                CASE WHEN p.owner_user_id = :uid THEN 'owner' ELSE 'member' END AS role
         FROM projects p
         JOIN scope_dentries d ON d.kind = 'project' AND d.slug = p.project_id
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

  /** All live Projects owned by a given user. */
  listByOwner(userId: string): ProjectRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.* FROM projects p
         JOIN scope_dentries d ON d.kind = 'project' AND d.slug = p.project_id
         WHERE p.owner_user_id = ?
         ORDER BY p.created_at ASC`,
      )
      .all(userId);
    return rows.map(mapRow);
  }

  delete(projectId: string): void {
    this.db
      .prepare("DELETE FROM scope_dentries WHERE kind = 'project' AND slug = ?")
      .run(projectId);
    this.db.prepare("DELETE FROM projects WHERE project_id = ?").run(projectId);
  }
}
