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
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectLifecycle,
  Projects,
  MemberInfo,
} from "./project.js";
import type { Users, UserDraftsStore } from "@prismshadow/penguin-library-auth";
import fs from "node:fs/promises";
import {
  DEFAULT_PROJECT_ID,
  linkProjectOldPlace,
  projectDir,
  projectRunDir,
  projectsDir,
  RESERVED_PROJECT_IDS,
  unlinkProjectOldPlace,
} from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ProjectRow } from "./repos/projects.js";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import { removeBelow } from "@prismshadow/penguin-library-agent/workbench-dirs";
import {
  isNewSemanticId,
  NEW_ID_RULE,
  PROJECT_ID_MAX_LENGTH,
  PROJECT_SUFFIX_PATTERN,
  SEMANTIC_ID_RULE,
} from "@prismshadow/penguin-library-agent/ids";
import { Component, Use, Interface } from "@prismshadow/penguin-core/kernel";
import type {
  ProjectPaths,
  ProjectPreinstall,
  ProjectAppSeeds,
  ProjectDataMigrationLedger,
  ProjectOrgCache,
} from "./ports.js";
import type { Schedules, SessionIndex, ProjectSummary } from "@prismshadow/penguin-library-session";
import type { ErrorLog, Errors, UsageStore } from "@prismshadow/penguin-library-observability";
import { removeTree } from "@prismshadow/penguin-library-http/remove-tree";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import { recordSkipped } from "@prismshadow/penguin-library-http/skipped-paths";
import type { TraceIndex } from "@prismshadow/penguin-library-trace";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";

/** Fallback timeout for waiting on runs to settle before deleting a Project. */
const ABORT_SETTLE_TIMEOUT_MS = 5000;

async function dirExists(path: string): Promise<boolean> {
  try {
    const stat = await fs.stat(path);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

@Component({ name: "ProjectServiceImpl" })
export class ProjectService implements ProjectLifecycle {
  @Use() private readonly paths!: ProjectPaths;
  private get root(): string {
    return this.paths.root;
  }
  @Use() private readonly access!: Access;
  @Use() private readonly users!: Users;
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Use() private readonly agents!: AgentIndex;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly usage!: UsageStore;
  @Use() private readonly errors!: ErrorLog;
  /** Where a destroyed Project that left files on disk is recorded. */
  @Use() private readonly errorRecorder!: Errors;
  @Use() private readonly schedules!: Schedules;
  /** Company-mode caches: a destroyed Project takes its organization projections with it. */
  @Use() private readonly orgCache!: ProjectOrgCache;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  /** What destroying a Project needs of the session runtime — declared at the consumer. */
  @Use() private readonly manager!: ProjectRuns;
  /** Trace-index cleanup on Project destruction (rows describe files removed with the Project dir). */
  @Use() private readonly traceIndex!: TraceIndex;
  /** The Project's Agents' API settings and keys (web.db): a destroyed Project exposes nothing. */
  @Use() private readonly agentApi!: AgentApi;
  /** Users' unsent drafts of the Project and of its Sessions: nowhere left to send them. */
  @Use() private readonly drafts!: UserDraftsStore;
  /** The one-time migrations of a Project's files: a Project created here has nothing to migrate. */
  @Use() private readonly dataMigrations!: ProjectDataMigrationLedger;
  /** The preinstalled built-in modules a new Project lists (PRFC-0030). */
  @Use() private readonly pluginModules!: ProjectPreinstall;
  /** The seeds built-in plugins ship for their system apps' data, written once at creation. */
  @Use() private readonly appSeeds!: ProjectAppSeeds;
  /**
   * The Project preset writer, injected by the assembly: the host's core instance owns the
   * plugin library host a hot-pushed platform configures — a library-bundled core would
   * preset from its own unconfigured defaults (`No plugin library`).
   */
  private readonly provisionAgents!: (opts: {
    root: string;
    projectId: string;
  }) => Promise<string[]>;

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
      await this.linkOldPlace(projectId);
      await this.projectConfig.writeInitialConfig(projectId, displayName);
      // The presets' promotions live in web.db, keyed to the row inserted above (and removed
      // with it by the rollback below).
      await this.projectConfig.seedPresetPromotions(projectId);
      await this.provisionProjectDefaults(projectId);
    } catch (err) {
      this.projects.delete(projectId);
      await fs
        .rm(projectDir(this.root, projectId), { recursive: true, force: true })
        .catch(() => {});
      await unlinkProjectOldPlace(this.root, projectId).catch(() => {});
      throw err;
    }
    // Made by this build, so already in the Self-Evolution Workbench's shape: the startup migration
    // never acts on it, so a removal of the workbench stands.
    this.dataMigrations.recordMigrated(projectId, createdAt);
    await this.pluginModules.preinstall(projectId);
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
  async provisionInitialProject(
    user: UserRow,
    isAdmin: boolean,
  ): Promise<void | (() => void | Promise<void>)> {
    if (!isAdmin) {
      await this.createProject(user, `${user.userId}-${DEFAULT_PROJECT_ID}`, user.userId);
      return;
    }
    const projectId = DEFAULT_PROJECT_ID;
    const adopted = await dirExists(projectDir(this.root, projectId));
    // Initialize the built-in Agent (loaded without overwriting if it already exists); this also
    // ensures the directory exists.
    await this.provisionProjectDefaults(projectId);
    await this.linkOldPlace(projectId);
    // A directory made just now is in the Self-Evolution Workbench's shape; an adopted one may be
    // older, and the startup migration looks at it.
    if (!adopted) this.dataMigrations.recordMigrated(projectId, new Date().toISOString());
    // Adopting an existing directory doesn't go through writeInitialConfig: preset
    // models and the default model are backfilled instead (only when there are no
    // models at all; a default_project already configured via the CLI is left
    // as-is).
    const seeded = await this.projectConfig.ensurePresetModels(projectId);
    // The seed's re-run (an earlier attempt failed after this row landed, and the auth
    // service re-runs its hooks on the next start) finds the row in place and goes on —
    // every step below is idempotent, this insert is the one that would throw.
    let inserted = false;
    if (this.projects.findById(projectId) === null) {
      this.projects.insert({
        projectId,
        ownerUserId: user.userId,
        createdAt: new Date().toISOString(),
      });
      inserted = true;
    }
    try {
      // Presets written just now bring their promotions, once the row they reference exists; a
      // Project that kept its own models keeps its own pricing.
      if (seeded) await this.projectConfig.seedPresetPromotions(projectId);
      // Adopted, it is a new Project here: it lists the preinstalled modules (PRFC-0030), then
      // gets the system apps' seeds of the built-in packages its table lists, where their names
      // are free.
      await this.pluginModules.preinstall(projectId);
      await this.appSeeds.seedProject(projectId);
    } catch (err) {
      this.projects.delete(projectId);
      if (!adopted) {
        await fs
          .rm(projectDir(this.root, projectId), { recursive: true, force: true })
          .catch(() => {});
      }
      throw err;
    }
    // What undoes this step when a LATER first-admin step fails (the auth service unwinds
    // the completed steps newest-first before it removes the seeded user): the row goes (so
    // the user delete cannot hit the owner FK), and if this attempt created the directory
    // fresh, removing it lets the retry re-seed both preset models and their promotions.
    return inserted
      ? async () => {
          this.projects.delete(projectId);
          if (!adopted) {
            await fs
              .rm(projectDir(this.root, projectId), { recursive: true, force: true })
              .catch(() => {});
          }
        }
      : undefined;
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
  async deleteProject(userId: string, projectId: string): Promise<SkippedPath[]> {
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
    return this.destroyProject(projectId);
  }

  /**
   * The actual deletion (no authorization or protection checks): shared by
   * deleteProject and the cascade cleanup when an admin deletes a user.
   * Abort follow-up (writing the abort event to Trace, etc.) happens
   * asynchronously: waits for runs to settle (capped at 5s) before deleting the
   * directory, to avoid the Trace writer recreating the directory after deletion.
   *
   * The records go first and the directory after them, removed as far as the OS allows
   * (`removeTree`): anything a Project's commands wrote may sit in it, another user's folder
   * included, and an entry the server may not remove must not turn a deleted Project into a
   * failed request. What stays is returned and recorded once, unattributed — the Project is gone,
   * and only an admin can act on its leftovers.
   */
  async destroyProject(projectId: string): Promise<SkippedPath[]> {
    const runnings = this.manager.abortProject(projectId);
    if (runnings.length > 0) {
      await Promise.race([
        Promise.allSettled(runnings).then(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, ABORT_SETTLE_TIMEOUT_MS).unref?.()),
      ]);
    }
    this.projects.delete(projectId); // project_members, machine_project, model_promotions and model_off_peak cascade-deleted
    this.agents.deleteByProject(projectId);
    // Reads the Session index to find the Sessions' drafts, so before its rows go.
    this.drafts.deleteByProject(projectId);
    this.sessions.deleteByProject(projectId);
    this.usage.deleteByProject(projectId);
    this.errors.deleteByProject(projectId);
    this.schedules.deleteByProject(projectId);
    // Before the owner's user row can go (deleteUser destroys their Projects first): a key
    // names its creator.
    this.agentApi.deleteByProject(projectId);
    this.orgCache.deleteProject(projectId);
    this.traceIndex.removeProject(projectId);
    const skipped = await removeTree(projectDir(this.root, projectId));
    // The link at its old place, from the migration or from linkOldPlace, now reaches nothing.
    await unlinkProjectOldPlace(this.root, projectId).catch(() => {});
    // Its workbenches' runtime files (sockets, locks) sit apart, at a short path (core's runDir).
    // A link where a level belongs is left alone rather than followed; the deletion stands.
    await removeBelow(this.root, projectRunDir(this.root, projectId)).catch(() => undefined);
    recordSkipped(this.errorRecorder, {
      source: "project",
      what: `Deleting Project ${projectId}`,
      skipped,
    });
    return skipped;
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

  /**
   * The link at the Project's old place, `<root>/<id>`, for a build from before the `projects/`
   * level that opens it there (core's old-place-link.ts, until 1.0). Without it that build's first
   * write makes a second folder for the Project, and this build's next start stops on the two
   * (issue #2192). A compatibility aid only: when it cannot be made, the Project is still created.
   */
  private async linkOldPlace(projectId: string): Promise<void> {
    await linkProjectOldPlace(this.root, projectId).catch(() => false);
  }

  /**
   * The Project's built-in Agent; existing directories are adopted, never overwritten. The
   * built-in Agent (the sole one, default_agent) is initialized if its directory is empty,
   * otherwise loaded, and indexed: createdAt increments by 1ms in preset order, so built-in
   * Agents stably sort first; other Agents backfilled by directory scanning are sorted by
   * their own createdAt and are outside the scope of this guarantee.
   */
  private async provisionProjectDefaults(projectId: string): Promise<void> {
    const agentIds = await this.provisionAgents({ root: this.root, projectId });
    const base = Date.now();
    agentIds.forEach((agentId, i) => {
      this.agents.insertOrIgnore({
        projectId,
        agentId,
        createdAt: new Date(base + i).toISOString(),
      });
    });
  }
}

/** What destroying a Project needs of the session runtime — declared at the consumer. */
@Interface()
export abstract class ProjectRuns {
  abstract abortProject(projectId: string): Promise<void>[];
}
