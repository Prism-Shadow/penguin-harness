/**
 * Auth service: admin seeding / login / logout / password change / session validation.
 *
 * No open registration: an empty users table seeds `admin` with a random password hashed and
 * discarded unseen, claimed through the first-login link; every other user is created by an
 * admin. Sessions are rows in auth_sessions (cookie holds the token, the row its sha256), so
 * they outlive a restart and renew in place.
 */
import type {
  UserInfo,
  SessionVia,
  Auth,
  AuthSessions,
  FirstAdminCreatedHook,
  Users,
} from "./auth.js";
import type { Authenticator } from "./authenticator.js";
import { randomBytes } from "node:crypto";
import { tokensEqual } from "./api-token.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { UserRow } from "./repos/users.js";
import type { SessionViaValue } from "./repos/auth-sessions.js";
import type { AuthRuntimeState } from "./runtime-state.js";
import { verifyPassword } from "./password.js";
import type { PasswordHasher } from "./password.js";
import { Component, Use, Interface } from "@prismshadow/penguin-core/kernel";

/** The auth session's settings (the server's `Config` capability satisfies it). */
@Interface()
export abstract class AuthConfig {
  /** Fixed initial password for the seeded admin; null generates a random one at seed time. */
  abstract seedAdminPassword: string | null;
  /** Session lifetime, for the cookie that must expire WITH the session, not before it. */
  abstract authSessionTtlMs: number;
  /** The window a session's own span must reach before its use slides the expiry. */
  abstract authSessionRenewMs: number;
}

/** What the service reads of the clock (the server's `Clock` capability satisfies it). */
@Interface()
export abstract class AuthClock {
  abstract now(): Date;
}

export const MIN_PASSWORD_LENGTH = 8;
export const REMOTE_SESSION_TTL_MS = 60 * 60_000;

/** Built-in admin user_id. */
export const ADMIN_USER_ID = "admin";

/** Characters of base64url in a seeded password — 18 random bytes, 144 bits. */
const SEED_PASSWORD_CHARS = 24;

/**
 * Never read or typed — hashed at once and discarded — which is what lets it be long enough
 * that the login endpoint, reachable the moment the account exists, has no search space.
 */
export function generateInitialAdminPassword(): string {
  return randomBytes(SEED_PASSWORD_CHARS).toString("base64url").slice(0, SEED_PASSWORD_CHARS);
}

/**
 * "desktop" and "setup" may set a password without the old one (theirs is random and was never
 * shown); desktop-only routes open to "desktop" alone. "remote" is the one-hour browser session
 * Penguin Remote exchanges the local API token for: it counts as the person wherever a check
 * tells a person from the token (human-only writes, identity claims, who drives a run), opens
 * no desktop-only route, and changes the password only with the old one. "token" is the local
 * API token presented as a Bearer header, and nothing else. Anything else reads as "password".
 */

/** Row -> DTO. The two profile columns are omitted rather than sent as null when unset. */
export function toUserInfo(row: UserRow): UserInfo {
  return {
    userId: row.userId,
    isAdmin: row.isAdmin,
    passwordIsInitial: row.passwordIsInitial,
    ...(row.displayName !== null ? { displayName: row.displayName } : {}),
    ...(row.avatar !== null ? { avatar: row.avatar } : {}),
    createdAt: row.createdAt,
  };
}

@Component({
  name: "AuthServiceImpl",
})
export class AuthService implements Auth {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly authenticator!: Authenticator;
  /**
   * Process-scoped auth values (runtime-state.ts). Held by the RUNTIME so the link a boot
   * printed survives a platform push; everything else about auth is rebuilt with the App.
   */
  @Use() private readonly state!: AuthRuntimeState;
  /**
   * What runs when the built-in admin is created at first seed (AuthService.firstAdminHooks
   * contributions, collected by the provider). Empty on an assembly that contributes none —
   * seeding then only creates the user row.
   */
  firstAdminHooks: FirstAdminCreatedHook[] = [];
  @Use() private readonly config!: AuthConfig;
  @Use() private readonly clock!: AuthClock;
  @Use() private readonly hasher!: PasswordHasher;
  /** Session lifetime, for the cookie that must expire WITH the session, not before it. */
  get sessionTtlMs(): number {
    return this.config.authSessionTtlMs;
  }
  /** Fixed initial password for the seeded admin; null generates a random one at seed time. */
  private get seedAdminPassword(): string | null {
    return this.config.seedAdminPassword;
  }

  setup(): void {
    this.authSessions.deleteExpired(this.clock.now().toISOString());
  }

  /**
   * Null once the server is claimed, so the only setup session that exists is a printed one.
   * On demand rather than in the constructor: seedAdmin() runs after it, so "claimed?" has no
   * answer there. A cached link whose row is gone is re-minted, not handed out dead.
   */
  mintFirstLogin(): string | null {
    if (!this.adminPasswordIsInitial()) return null;
    if (
      this.state.firstLoginToken !== null &&
      this.authenticateWithMeta(this.state.firstLoginToken) === null
    ) {
      this.state.firstLoginToken = null;
    }
    this.state.firstLoginToken ??= this.issueSession(ADMIN_USER_ID, "setup");
    return this.state.firstLoginToken;
  }

  /**
   * For the startup notice's pinned-seed gate (index.ts): a pin usually means the operator
   * knows the password, but an offline reset makes it stale, and the gate must see through
   * that or the rescue link stays suppressed.
   */
  async adminPasswordIs(password: string): Promise<boolean> {
    const row = this.users.findById(ADMIN_USER_ID);
    return row !== null && (await verifyPassword(password, row.passwordHash));
  }

  /**
   * Startup seeding (idempotent): creates the built-in admin and runs every contributed
   * first-admin step (the initial Project's provisioning among them) when the users table is
   * empty. A step that fails unwinds the steps that completed before it — each handed back
   * its undo (FirstAdminCreatedHook), run newest-first BEFORE the user row is removed, so no
   * row a step left referencing this user can turn the delete into a foreign-key error that
   * masks the failure and leaves the seed half-done for good. The delete happens LAST and
   * any failure it itself hits is attached as a note; the original error stays the thrown
   * one, and the server retries the whole seed on the next startup.
   *
   * A step may re-assemble the App mid-loop (the fresh root's first Project lists its
   * preinstalled modules, hmr/platform.ts): that disposes the tree this service belongs to
   * and builds its successor. The repos are the shared database either way, so the loop
   * finishes against the same rows; the guard only keeps two seeds from interleaving when
   * the re-assembled App's own boot reaches this method again.
   */
  private seeding = false;
  async seedAdmin(): Promise<void> {
    if (this.seeding) return;
    this.seeding = true;
    try {
      if (this.users.count() > 0) return;
      const password = this.seedAdminPassword ?? generateInitialAdminPassword();
      // A pinned override must meet the same policy as every other password — rejected before
      // any insert, so a configuration typo cannot create a trivially weak privileged account.
      if (password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(
          `PENGUIN_SEED_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`,
        );
      }
      const user: UserRow = {
        userId: ADMIN_USER_ID,
        passwordHash: await this.hasher.hash(password),
        isAdmin: true,
        passwordIsInitial: true,
        displayName: null,
        avatar: null,
        createdAt: this.clock.now().toISOString(),
      };
      this.users.insert(user);
      // What the completed steps handed back to undo themselves, in completion order; a
      // later step's failure unwinds them newest-first (see the doc above).
      const undos: Array<() => void | Promise<void>> = [];
      try {
        for (const hook of this.firstAdminHooks) {
          const undo = await hook.onFirstAdminCreated(user, true);
          if (typeof undo === "function") undos.push(undo);
        }
      } catch (err) {
        for (const undo of undos.reverse()) {
          try {
            await undo();
          } catch (undoErr) {
            // Best effort, newest-first: a step whose undo failed has its rows reported
            // here, and the user delete below answers whatever still references it.
            console.error(
              `[auth] seeding rollback: a completed step's undo failed ` +
                `(${undoErr instanceof Error ? undoErr.message : String(undoErr)}); continuing`,
            );
          }
        }
        // The seeded user is removed so the next startup retries the whole seed. A delete
        // that still fails is named for what it is; the hook's diagnosis stays the error.
        try {
          this.users.delete(user.userId);
        } catch (rollbackErr) {
          console.error(
            `[auth] seeding rollback: the seeded user row could not be removed ` +
              `(${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}); ` +
              "the next startup cannot re-seed until it is gone",
          );
        }
        throw err;
      }
    } finally {
      this.seeding = false;
    }
  }

  /**
   * Compared against the printed value, not merely verified: a cookie made out of ANY valid
   * token would let one person hand another a link into the sender's account. Not single-use,
   * because a prefetching browser would burn it before its reader clicked.
   */
  redeemFirstLogin(given: string): string | null {
    const expected = this.state.firstLoginToken;
    if (expected === null || given === "" || !tokensEqual(given, expected)) return null;
    return this.authenticateWithMeta(expected) === null ? null : expected;
  }

  /** Whether the built-in admin still runs on its initial password (gates the first-login link). */
  adminPasswordIsInitial(): boolean {
    return this.users.findById(ADMIN_USER_ID)?.passwordIsInitial === true;
  }

  async login(userId: string, password: string): Promise<{ user: UserInfo; token: string }> {
    const outcome = await this.authenticator.authenticate({
      factor: "password",
      payload: { userId, password },
    });
    const row = this.users.findById(outcome.context.principalId);
    if (!row) {
      this.authenticator.logout(outcome.token);
      throw new HttpError(401, "invalid_credentials", "Incorrect username or password.");
    }
    return { user: toUserInfo(row), token: outcome.token };
  }

  /**
   * Whether a user is an admin, by id — for a caller that has a user's NAME rather than an
   * authenticated request: the terminal relay reads the owner out of a pty reference the
   * runtime has already matched against the signed-in user (machines/terminal-relay.ts), and
   * what is left to decide is whether that user may reach machines at all. Unknown users are
   * not admins.
   */
  isAdmin(userId: string): boolean {
    return this.users.findById(userId)?.isAdmin === true;
  }

  issueRemoteSession(): { token: string; expiresAt: string; maxAgeSeconds: number } {
    const row = this.users.findById(ADMIN_USER_ID);
    if (!row) {
      throw new HttpError(500, "internal", "Built-in admin has not been seeded.");
    }
    const maxAgeSeconds = Math.floor(REMOTE_SESSION_TTL_MS / 1000);
    return {
      ...this.authSessions.issue({
        userId: row.userId,
        via: "remote",
        now: this.clock.now(),
        ttlMs: REMOTE_SESSION_TTL_MS,
      }),
      maxAgeSeconds,
    };
  }

  /** Self password change (user settings): validates the old password first; the current session stays valid. */
  async changePassword(userId: string, oldPassword: string, newPassword: string): Promise<void> {
    const row = this.users.findById(userId);
    if (!row || !(await verifyPassword(oldPassword, row.passwordHash))) {
      throw new HttpError(400, "password_mismatch", "Current password is incorrect.");
    }
    await this.setPassword(userId, newPassword);
  }

  /** No old-password check; the me route gates which sessions may call this. */
  async setInitialPassword(userId: string, newPassword: string): Promise<void> {
    await this.setPassword(userId, newPassword);
  }

  /**
   * Validation comes FIRST, so a rejected password leaves the first-login link alive: burning
   * it on a typo would strand the claimer until a restart.
   */
  private async setPassword(userId: string, newPassword: string): Promise<void> {
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new HttpError(400, "invalid_password", "Password must be at least 8 characters.");
    }
    this.users.updatePassword(userId, await this.hasher.hash(newPassword), false);
    // A successful set proves at least what the successful login that resets the counter
    // proves (the old password, or a desktop/setup session), so it resets it too. Without
    // this, anyone spamming the login endpoint holds the backoff window open, and the sign-in
    // that follows a first-login claim (routes/me.ts) would 429 AFTER the password committed —
    // reporting failure for a change that took, with the claimer's setup session already gone.
    this.authenticator.resetThrottle(userId);
    // EVERY first-login session for this account, not just the link this process printed: an
    // earlier boot's link can still be live in a terminal scrollback, and a `setup` session is
    // allowed to change the password without knowing the old one — so one left behind is an
    // account takeover waiting to happen.
    if (userId === ADMIN_USER_ID) {
      this.authSessions.deleteByUserAndVia(userId, "setup");
      this.state.firstLoginToken = null;
    }
  }

  /** Ends a session: delegates to {@link Authenticator.logout}. */
  logout(token: string): void {
    this.authenticator.logout(token);
  }

  /**
   * The current boot's local API token (what control-env injection hands to tool
   * subprocesses); null when none was minted. It lives on the runtime state, not on this
   * service: the token was written to `<root>/api-token` by the process, so it must
   * outlive the App a push replaces (auth/runtime-state.ts).
   */
  localApiToken(): string | null {
    return this.state.apiToken;
  }

  authenticateApiToken(token: string): { user: UserRow; via: SessionVia } | null {
    const verified = this.authenticator.verifyRequest({ bearer: token, bearerOnly: true });
    if (!verified) return null;
    const user = this.users.findById(verified.principalId);
    return user === null ? null : { user, via: verified.via };
  }

  authenticateWithMeta(token: string): { user: UserRow; via: SessionVia; renewed: boolean } | null {
    const verified = this.authenticator.verifyRequest({ cookies: [{ name: "", token }] });
    if (!verified) return null;
    const user = this.users.findById(verified.principalId);
    return user === null ? null : { user, via: verified.via, renewed: verified.renewed };
  }

  sessionIsLive(token: string): boolean {
    return this.authenticator.sessionIsLive(token);
  }

  private issueSession(userId: string, via: SessionViaValue): string {
    return this.authSessions.issue({
      userId,
      via,
      now: this.clock.now(),
      ttlMs: this.sessionTtlMs,
    }).token;
  }
}
