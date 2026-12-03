/**
 * Project service.
 *
 * The single implementation point for authorization rules: `requireProjectAccess`
 * (owner or member, otherwise 404 without leaking existence) and
 * `requireProjectOwner` (owner only; 403 when known to be accessible, 404 when not)
 * are reused by every route; the non-throwing `canAccess` (for error attribution)
 * is likewise just a sibling wrapper around them — all three share the single
 * `resolveAccess` decision, with no second rule set maintained separately.
 * Also handles Project create / list / delete, member authorization, and initial
 * Project provisioning at signup.
 */
import type {
  ProjectRole,
  Access,
  Members,
  ProjectConfigStore,
  ProjectLifecycle,
  Projects,
  MemberInfo,
} from "./project.js";
import type { Users } from "@prismshadow/penguin-library-auth";
import fs from "node:fs/promises";
import {
  DEFAULT_PROJECT_ID,
  projectDir,
  projectRunDir,
  projectsDir,
  RESERVED_PROJECT_IDS,
} from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ProjectRow } from "./repos/projects.js";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import {
  isNewSemanticId,
  NEW_ID_RULE,
  PROJECT_ID_MAX_LENGTH,
  PROJECT_SUFFIX_PATTERN,
  SEMANTIC_ID_RULE,
} from "@prismshadow/penguin-library-agent/ids";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ScopeDeletionMode,
  ScopeDeletionReason,
  ScopeLifecycle,
} from "@prismshadow/penguin-library-scope/lifecycle";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { ScopeRegistry } from "@prismshadow/penguin-library-scope/registry";
import { PROJECT_SCOPE_KIND } from "./scope-provider.js";
import type { Scope } from "@prismshadow/penguin-library-scope/scope";
import type { ProjectPaths, ProjectAppSeeds, ProjectDataMigrationLedger } from "./ports.js";
import type { ProjectSummary } from "@prismshadow/penguin-library-session";

/** Fallback timeout for waiting on runs to settle before deleting a Project. */

async function dirExists(path: string): Promise<boolean> {
  try {
    const stat = await fs.stat(path);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

@Component({ name: "ProjectServiceImpl", key: "@prismshadow/penguin-server#ProjectService" })
export class ProjectService implements ProjectLifecycle {
  @Use() private readonly paths!: ProjectPaths;
  private get root(): string {
    return this.paths.root;
  }
  @Use() private readonly access!: Access;
  @Use() private readonly users!: Users;
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  /**
   * The scope domain's services, as the cascade driver and the root-scope answerer
   * (PRFC-0029): optional, so a tree built without the ScopeModule falls back to the
   * owner's own removal.
   */
  @Use() private readonly scopeLifecycle?: ScopeLifecycle;
  @Use() private readonly scopeRegistry?: ScopeRegistry;
  @Use() private readonly scopeNodes?: ScopeNodes;
  /** The one-time migrations of a Project's files: a Project created here has nothing to migrate. */
  @Use() private readonly dataMigrations!: ProjectDataMigrationLedger;
  /** The seeds built-in plugins ship for their system apps' data, written once at creation. */
  @Use() private readonly appSeeds!: ProjectAppSeeds;

  // Access control lives in ProjectAccess (access.ts); these delegate so
  // in-package callers keep one entry point.
  requireProjectAccess(userId: string, projectId: string): ProjectRow & { role: ProjectRole } {
    return this.access.requireProjectAccess(userId, projectId);
  }

  canAccess(userId: string, projectId: string): boolean {
    return this.access.canAccess(userId, projectId);
  }

  requireProjectOwner(userId: string, projectId: string): ProjectRow {
    return this.access.requireProjectOwner(userId, projectId);
  }

  accessibleProjectIds(userId: string): string[] {
    return this.access.accessibleProjectIds(userId);
  }

  listProjects(userId: string): Promise<ProjectSummary[]> {
    return this.access.listProjects(userId);
  }

  /**
   * Create a Project: the id is chosen by the creator (a semantic id, checked for
   * duplicates against both the DB and the directory — 409 if taken), the initial
   * config is written (display name defaults to the id), the built-in Agent is
   * initialized.
   * A non-admin's id is forced to be "<username>-<suffix>", where the suffix is
   * lowercase letters, digits, and underscores only — the hyphen is a reserved
   * separator, usernames never contain a hyphen, so the first hyphen is the
   * ownership boundary and the prefix can never be crafted from another username;
   * an admin's id contains no hyphen (occupying no user's namespace). Then the preinstalled
   * built-in modules are listed in the Project's own plugin table (PRFC-0030), which may
   * re-assemble the App: nothing after it reads this generation's state. Last, the seeds built-in
   * plugins ship for their system apps' data are written for the built-in packages that table now
   * lists (app-seeds), from the data root alone.
   */
  async createProject(owner: UserRow, projectId: string, name?: string): Promise<ProjectSummary> {
    if (owner.isAdmin) {
      if (!isNewSemanticId(projectId)) {
        throw new HttpError(
          400,
          "invalid_project_id",
          `Project id must be 2–64 characters: ${SEMANTIC_ID_RULE}; ${NEW_ID_RULE} (the hyphen is reserved as the user namespace separator).`,
        );
      }
      if (RESERVED_PROJECT_IDS.includes(projectId)) {
        throw new HttpError(
          400,
          "invalid_project_id",
          `Project id ${projectId} is the name of the folder the data root keeps its Projects in; choose another.`,
        );
      }
    } else {
      const prefix = `${owner.userId}-`;
      const suffix = projectId.startsWith(prefix) ? projectId.slice(prefix.length) : "";
      if (!PROJECT_SUFFIX_PATTERN.test(suffix) || projectId.length > PROJECT_ID_MAX_LENGTH) {
        throw new HttpError(
          400,
          "project_id_prefix_required",
          `Project id must start with ${prefix}, followed by lowercase letters, digits or underscores (at most ${PROJECT_ID_MAX_LENGTH} in total).`,
        );
      }
    }
    if (
      this.projects.findById(projectId) !== null ||
      (await dirExists(projectDir(this.root, projectId)))
    ) {
      throw new HttpError(409, "project_exists", `Project id is already taken: ${projectId}.`);
    }
    const displayName = name ?? projectId;
    const createdAt = new Date().toISOString();
    // Insert the DB row first: the primary key is the final arbiter for concurrent
    // creation with the same id (the duplicate check above has an await gap), and a
    // conflict is mapped to 409 with **no cleanup** — the directory belongs to the
    // winner, and cleaning up here would wrongly delete the other side's data.
    try {
      this.projects.insert({ projectId, ownerUserId: owner.userId, createdAt });
    } catch (err) {
      if (err instanceof Error && err.message.includes("UNIQUE")) {
        throw new HttpError(409, "project_exists", `Project id is already taken: ${projectId}.`);
      }
      throw err;
    }
    // If file initialization fails, roll back the DB row and clean up the
    // directory: an orphaned directory would make retries with this id 409 forever
    // (a typical scenario: signup failure rolled back the user row, but the
    // <username>-default_project directory was left behind).
    try {
      await fs.mkdir(projectDir(this.root, projectId), { recursive: true });
      await this.projectConfig.writeInitialConfig(projectId, displayName);
      // The presets' promotions live in web.db, keyed to the row inserted above (and removed
      // with it by the rollback below).
      await this.projectConfig.seedPresetPromotions(projectId);
    } catch (err) {
      this.projects.delete(projectId);
      await fs
        .rm(projectDir(this.root, projectId), { recursive: true, force: true })
        .catch(() => {});
      throw err;
    }
    // Made by this build, so already in the Self-Evolution Workbench's shape: the startup migration
    // never acts on it, so a removal of the workbench stands.
    this.scopeNodes?.ensure([{ kind: PROJECT_SCOPE_KIND, id: projectId }]);
    this.dataMigrations.recordMigrated(projectId, createdAt);
    await this.notifyProjectCreated(projectId);
    // Last, with the Project in place and its preinstalled modules listed: never a reason to roll
    // it back (the app seeds).
    await this.appSeeds.seedProject(projectId);
    return {
      projectId,
      name: displayName,
      role: "owner",
      ownerUserId: owner.userId,
      createdAt,
    };
  }

  /**
   * Every id `createProject` refuses as taken, as names only: every row, and every name already
   * under the data root's `projects/`, where the Project's directory would go — a directory with
   * no row included, which no Project list shows. What sits at the data root's top level is the
   * server's own and takes no id.
   */
  async takenProjectIds(): Promise<string[]> {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(projectsDir(this.root));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return [...new Set([...this.projects.listAll().map((p) => p.projectId), ...entries])];
  }

  /**
   * Initial Project provisioned at signup:
   * the built-in admin adopts `default_project` (if the directory already exists,
   * it's adopted directly without overwriting existing config — shared with the
   * CLI); other users get `<username>-default_project` created, with display name
   * defaulting to the username.
   */
  async provisionInitialProject(user: UserRow, isAdmin: boolean): Promise<void> {
    if (!isAdmin) {
      await this.createProject(user, `${user.userId}-${DEFAULT_PROJECT_ID}`, user.userId);
      return;
    }
    const projectId = DEFAULT_PROJECT_ID;
    const adopted = await dirExists(projectDir(this.root, projectId));
    await fs.mkdir(projectDir(this.root, projectId), { recursive: true });
    // A directory made just now is in the Self-Evolution Workbench's shape; an adopted one may be
    // older, and the startup migration looks at it.
    if (!adopted) this.dataMigrations.recordMigrated(projectId, new Date().toISOString());
    // Adopting an existing directory doesn't go through writeInitialConfig: preset
    // models and the default model are backfilled instead (only when there are no
    // models at all; a default_project already configured via the CLI is left
    // as-is).
    const seeded = await this.projectConfig.ensurePresetModels(projectId);
    this.projects.insert({
      projectId,
      ownerUserId: user.userId,
      createdAt: new Date().toISOString(),
    });
    // Presets written just now bring their promotions, once the row they reference exists; a
    // Project that kept its own models keeps its own pricing.
    if (seeded) await this.projectConfig.seedPresetPromotions(projectId);
    this.scopeNodes?.ensure([{ kind: PROJECT_SCOPE_KIND, id: projectId }]);
    // Adopted, it is a new Project here: it lists the preinstalled modules (PRFC-0030), then gets
    // the system apps' seeds of the built-in packages its table lists, where their names are free.
    await this.notifyProjectCreated(projectId);
    await this.appSeeds.seedProject(projectId);
  }

  /**
   * Rename a Project's display name (owner): the id stays immutable — it names the directory,
   * the Workspace paths and every stored reference — so only the label in project_config.toml
   * changes. Returns the refreshed summary so the caller can swap it into its list without a
   * reload.
   */
  async renameProject(userId: string, projectId: string, name: string): Promise<ProjectSummary> {
    const row = this.requireProjectOwner(userId, projectId);
    await this.projectConfig.setName(projectId, name);
    // requireProjectOwner already established the role; it returns the plain row.
    return {
      projectId,
      name,
      role: "owner",
      ownerUserId: row.ownerUserId,
      createdAt: row.createdAt,
    };
  }

  /**
   * Delete a Project (owner): default_project is refused; deleting the user's
   * **last accessible Project** is refused too (deleting it would leave the list
   * empty, with no Project to select in the Web client and the page stuck on a
   * skeleton screen — a typical case being a non-first user deleting the initial
   * Project provisioned at signup); active runs are drained first, then the DB and
   * directory are cleared.
   */
  async deleteProject(
    userId: string,
    projectId: string,
    mode: ScopeDeletionMode = "soft",
  ): Promise<void> {
    this.requireProjectOwner(userId, projectId);
    if (projectId === DEFAULT_PROJECT_ID) {
      throw new HttpError(
        409,
        "cannot_delete_default_project",
        "default_project is shared with the CLI and cannot be deleted from the web.",
      );
    }
    if (this.projects.listAccessible(userId).length <= 1) {
      throw new HttpError(
        409,
        "cannot_delete_last_project",
        "This is the account's last Project; deleting it would leave no Project available. Create a new Project first.",
      );
    }
    await this.destroyProject(projectId, "user_delete", mode);
  }

  /**
   * The actual deletion (no authorization or protection checks): shared by
   * deleteProject and the cascade cleanup when an admin deletes a user.
   * Abort follow-up (writing the abort event to Trace, etc.) happens
   * asynchronously: waits for runs to settle (capped at 5s) before deleting the
   * directory, to avoid the Trace writer recreating the directory after deletion.
   *
   * The removal runs as the unified cascade (PRFC-0029's ScopeLifecycle): this domain is
   * the project scope's single-writer owner — the owner-supplied step removes the scope's
   * own data (the Projects row, its Agents' index rows and the folder) — and every other
   * domain that held data inside the scope tears its own down in the participants' phases.
   * The owner still drains active runs first: aborting a run is the owner's settling of
   * the scope, not a participant's cleanup. A cascade that was aborted in the deleting
   * phase, or whose removal failed, reports the failure — the scope's fate is the caller's
   * to surface, not cleanup's to guess. Where the scope services are absent (a tree built
   * without them), the removal falls back to the owner's own step alone.
   */
  async destroyProject(
    projectId: string,
    reason: ScopeDeletionReason = "cascade",
    mode: ScopeDeletionMode = "soft",
  ): Promise<void> {
    const scope = this.projectScope(projectId);
    if (this.scopeLifecycle === undefined || scope === null) {
      await this.removeProjectData(projectId, undefined, mode);
      return;
    }
    const layout =
      this.scopeRegistry === undefined
        ? null
        : await this.scopeRegistry.layout(scope).catch(() => null);
    const liveInode = this.scopeNodes?.walk([{ kind: PROJECT_SCOPE_KIND, id: projectId }]) ?? null;
    const tombstoned =
      liveInode === null && mode === "purge" && this.scopeNodes !== undefined
        ? this.scopeNodes.tombstonedIds(PROJECT_SCOPE_KIND, projectId)
        : [];
    const scopeId = liveInode?.id ?? tombstoned[0];
    const subtreeIds =
      liveInode !== null && this.scopeNodes !== undefined
        ? this.scopeNodes.subtreeIds(liveInode.id)
        : tombstoned.length > 0
          ? tombstoned
          : undefined;
    const fallbackLayout = layout ?? {
      dir: projectDir(this.root, projectId),
      runDir: projectRunDir(this.root, projectId),
    };
    const outcome = await this.scopeLifecycle.deleteScope(
      scope,
      { reason, mode, scopeId, subtreeIds, layout: fallbackLayout },
      () => this.removeProjectData(projectId, fallbackLayout.dir, mode),
    );
    if (!outcome.deleted) {
      throw new HttpError(
        500,
        outcome.phase === "removing" ? "project_delete_failed" : "project_delete_aborted",
        outcome.error ?? `the ${outcome.failed} step of the cascade did not complete`,
      );
    }
  }

  /** Notifies scope-lifecycle participants that a new Project scope was created or adopted. */
  private async notifyProjectCreated(projectId: string): Promise<void> {
    const scope = this.projectScope(projectId);
    if (this.scopeLifecycle !== undefined && scope !== null) {
      await this.scopeLifecycle.notifyCreated(scope);
    }
  }

  /** The project scope this service owns, addressed through the server's own identity. */
  private projectScope(projectId: string): Scope | null {
    const root = this.scopeRegistry?.rootScope() ?? null;
    if (root === null) return null;
    return { serverId: root.serverId, containers: [{ kind: PROJECT_SCOPE_KIND, id: projectId }] };
  }

  /**
   * The owner's own removal: the Projects row (project_members, machine_project and
   * model_promotions cascade-deleted in the database), the Project's Agents' index rows,
   * and the folder — addressed by the scope's resolved layout when the caller resolved it,
   * the core helper otherwise. Everything else inside the scope belongs to the participants.
   */
  private async removeProjectData(
    projectId: string,
    dir?: string,
    mode: ScopeDeletionMode = "soft",
  ): Promise<void> {
    if (this.scopeNodes !== undefined) {
      this.scopeNodes.ensure([{ kind: PROJECT_SCOPE_KIND, id: projectId }]);
      this.scopeNodes.unlink(this.scopeNodes.root().id, PROJECT_SCOPE_KIND, projectId);
    }
    if (mode === "purge") {
      this.projects.delete(projectId);
      await fs.rm(dir ?? projectDir(this.root, projectId), { recursive: true, force: true });
    } else if (this.scopeNodes === undefined) {
      // Fallback when ScopeNodes is not mounted in a minimal test tree.
      this.projects.delete(projectId);
    }
  }

  // —— Member authorization ——

  /** Member list: owner (role=owner) + members. */
  listMembers(userId: string, projectId: string): MemberInfo[] {
    const project = this.requireProjectAccess(userId, projectId);
    const members = this.members.list(projectId);
    return [
      { userId: project.ownerUserId, role: "owner", createdAt: project.createdAt },
      ...members.map((m) => ({
        userId: m.userId,
        role: "member" as const,
        createdAt: m.createdAt,
      })),
    ];
  }

  /** Grant member access (owner): invites by username; 404 if the user doesn't exist, 409 for the owner themself or an existing member. */
  addMember(userId: string, projectId: string, targetUserId: string): MemberInfo {
    const project = this.requireProjectOwner(userId, projectId);
    const target = this.users.findById(targetUserId);
    if (!target) {
      throw new HttpError(404, "user_not_found", `User does not exist: ${targetUserId}.`);
    }
    if (target.userId === project.ownerUserId) {
      throw new HttpError(
        409,
        "already_owner",
        "The owner does not need to grant access to themselves.",
      );
    }
    if (this.members.isMember(projectId, target.userId)) {
      throw new HttpError(
        409,
        "already_member",
        `${targetUserId} is already a member of this Project.`,
      );
    }
    const createdAt = new Date().toISOString();
    this.members.insert({ projectId, userId: target.userId, createdAt });
    return { userId: target.userId, role: "member", createdAt };
  }

  /** Revoke member access (owner). */
  removeMember(userId: string, projectId: string, targetUserId: string): void {
    this.requireProjectOwner(userId, projectId);
    if (!this.members.isMember(projectId, targetUserId)) {
      throw new HttpError(404, "member_not_found", `This Project has no member: ${targetUserId}.`);
    }
    this.members.delete(projectId, targetUserId);
  }
}
