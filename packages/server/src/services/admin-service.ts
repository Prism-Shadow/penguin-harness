/**
 * Admin user backend: user list / create / reset password / delete.
 *
 * Orchestrates user-directory records (`@prismshadow/penguin-library-principal`), password
 * hashing and session revocation (`@prismshadow/penguin-library-auth`), live SSE stream
 * teardown (`@prismshadow/penguin-library-trace`), and default/owned Project lifecycle
 * (`@prismshadow/penguin-library-project`).
 *
 * - Create: username is the user_id (^[a-z][a-z0-9_]{1,31}$); admin sets the initial
 *   password, flagged with password_is_initial; a default Project `<username>-default_project`
 *   is auto-created, rolling back the user row on failure.
 * - Reset password: also flags the password as initial (except admin self-reset) and clears
 *   all of the user's login sessions and live SSE streams.
 * - Delete: the built-in admin cannot be deleted; Projects owned by the user are deleted
 *   along with it (including data directories), with sessions/memberships/UI preferences
 *   cascade-deleted via foreign keys.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { ADMIN_USER_ID, toUserInfo } from "@prismshadow/penguin-library-principal";
import type { Admin, UserInfo, UserRow, Users } from "@prismshadow/penguin-library-principal";
import type { AuthSessions } from "@prismshadow/penguin-library-auth";
import type { PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { MIN_PASSWORD_LENGTH } from "@prismshadow/penguin-library-auth/service";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Clock } from "@prismshadow/penguin-library-sys";
import { SEMANTIC_ID_RULE, USERNAME_PATTERN } from "@prismshadow/penguin-library-http/ids";
import type { ProjectLifecycle, Projects } from "@prismshadow/penguin-library-project";
import type { LiveStreams } from "@prismshadow/penguin-library-trace/history-stream";

@Component()
export class AdminService implements Admin {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly projects!: Projects;
  @Use() private readonly projectService!: ProjectLifecycle;
  @Use() private readonly clock!: Clock;
  @Use() private readonly hasher!: PasswordHasher;

  /**
   * Every account, for the admin user backend. The avatar is dropped on the way out: a stored
   * avatar is a data URL of up to 128 KiB and this list is unpaged, so carrying one per account
   * would answer a table that only shows the nickname with megabytes.
   */
  listUsers(): UserInfo[] {
    return this.users.list().map((row) => {
      const { avatar: _avatar, ...info } = toUserInfo(row);
      return info;
    });
  }

  async createUser(userId: string, password: string, byProgram: boolean): Promise<UserInfo> {
    if (!USERNAME_PATTERN.test(userId)) {
      throw new HttpError(
        400,
        "invalid_user_id",
        `Username must be 2–32 characters: ${SEMANTIC_ID_RULE}.`,
      );
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new HttpError(400, "invalid_password", "Password must be at least 8 characters.");
    }
    if (this.users.findById(userId)) {
      throw new HttpError(409, "user_exists", `User already exists: ${userId}.`);
    }
    const user: UserRow = {
      userId,
      passwordHash: await this.hasher.hash(password),
      isAdmin: false,
      passwordIsInitial: true,
      displayName: null,
      avatar: null,
      createdAt: this.clock.now().toISOString(),
    };
    this.users.insert(user);
    this.users.notePasswordSetBy(userId, byProgram);
    try {
      await this.projectService.provisionInitialProject(user, false);
    } catch (err) {
      // Compensation: roll back the user row if default Project creation fails (e.g. default project id already taken).
      this.users.delete(user.userId);
      throw err;
    }
    return toUserInfo(user);
  }

  /**
   * Reset a user's password and clear all their sessions (prompts a password change on next
   * login). Only an admin reaches this route, so `userId === admin` is the admin resetting
   * ITSELF: it chose a KNOWN password, which is a claimed state — not the unclaimed one the
   * first-login link exists for — so the initial flag stays off and no link is re-opened.
   * Every other user gets the flag, to be prompted to change the password their admin picked.
   */
  async resetPassword(userId: string, password: string, byProgram: boolean): Promise<void> {
    if (!this.users.findById(userId)) {
      throw new HttpError(404, "user_not_found", `User does not exist: ${userId}.`);
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new HttpError(400, "invalid_password", "Password must be at least 8 characters.");
    }
    const isSelfAdminReset = userId === ADMIN_USER_ID;
    this.users.updatePassword(userId, await this.hasher.hash(password), !isSelfAdminReset);
    this.users.notePasswordSetBy(userId, byProgram);
    this.signOutEverywhere(userId);
  }

  /**
   * Sign a user out of every window: the session rows go, and so does every SSE stream
   * those sessions authorised. The two belong together — a stream is authorised once, when
   * it connects, so dropping the rows on their own leaves the window streaming happily
   * until its reader happens to make a request. Anything that revokes a user's sessions
   * calls this rather than the repo directly. Forgetting it is not fatal: each stream
   * re-checks its own session on the next heartbeat (http/sse.ts), which costs the window
   * one beat instead of ending it at once.
   */
  private signOutEverywhere(userId: string): void {
    this.authSessions.deleteByUser(userId);
    this.liveStreams.endForUser(userId);
  }

  /** Delete user: the built-in admin cannot be deleted; owned Projects (including data directories) are deleted along with it. */
  async deleteUser(userId: string, byPerson = false): Promise<void> {
    const target = this.users.findById(userId);
    if (!target) {
      throw new HttpError(404, "user_not_found", `User does not exist: ${userId}.`);
    }
    if (target.isAdmin) {
      throw new HttpError(409, "cannot_delete_admin", "The built-in admin cannot be deleted.");
    }
    for (const project of this.projects.listByOwner(userId)) {
      await this.projectService.destroyProject(project.projectId, byPerson);
    }
    this.users.delete(userId); // project_members / ui_prefs cascade-deleted
    // The session rows went with the user row (ON DELETE CASCADE), so this is about the
    // connections they authorised: a window left open on a deleted account would go on
    // streaming until it tried to fetch something.
    this.signOutEverywhere(userId);
  }
}
