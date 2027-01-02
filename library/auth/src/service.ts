/**
 * Auth service: admin seeding / login / logout / password change / session validation.
 *
 * No open registration: an empty users table seeds `admin` with a random password hashed and
 * discarded unseen, claimed through the first-login link; every other user is created by an
 * admin. Sessions are rows in auth_sessions (cookie holds the token, the row its sha256), so
 * they outlive a restart and renew in place.
 */
import { randomBytes } from "node:crypto";
import { Amr } from "./app-env.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { ADMIN_USER_ID, toUserInfo } from "@prismshadow/penguin-library-principal";
import type { UserInfo, UserRow, Users } from "@prismshadow/penguin-library-principal";
import type { SessionVia, Auth, AuthSessions } from "./auth.js";
import type { Authenticator } from "./authenticator.js";
import { tokensEqual } from "./api-token.js";
import { sessionTokenHash } from "./repos/auth-sessions.js";
import type { SessionViaValue } from "./repos/auth-sessions.js";
import type { AuthRuntimeState } from "./runtime-state.js";
import { verifyPassword } from "./password.js";
import type { PasswordHasher } from "./password.js";
import { Component, Use, Interface } from "@prismshadow/penguin-core/kernel";

import type { Clock } from "@prismshadow/penguin-library-sys";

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

/** Reset the built-in factor after a successful password change. */
@Interface()
export abstract class PasswordThrottle {
  abstract resetThrottle(userId: string): void;
}

export const MIN_PASSWORD_LENGTH = 8;
export const REMOTE_SESSION_TTL_MS = 60 * 60_000;

/** Built-in admin user_id (canonical definition lives in `@prismshadow/penguin-library-principal`). */
export { ADMIN_USER_ID };

/** Characters of base64url in a seeded password — 18 random bytes, 144 bits. */
const SEED_PASSWORD_CHARS = 24;

/**
 * Never read or typed — hashed at once and discarded — which is what lets it be long enough
 * that the login endpoint, reachable the moment the account exists, has no search space.
 */
export function generateInitialAdminPassword(): string {
  return randomBytes(SEED_PASSWORD_CHARS).toString("base64url").slice(0, SEED_PASSWORD_CHARS);
}

// SessionVia semantics: "desktop" and "setup" may set a password without the old one (theirs is
// random and was never shown); desktop-only routes open to "desktop" alone. "remote" is the
// one-hour browser session Penguin Remote exchanges the local API token for: it counts as the
// person wherever a check tells a person from the token (human-only writes, identity claims, who
// drives a run), opens no desktop-only route, and changes the password only with the old one.
// "token" is the local API token presented as a Bearer header, and nothing else. Anything else
// reads as "password".

/** Auth service: admin seeding / login / logout / password change / session validation. */

@Component({
  name: "AuthServiceImpl",
})
export class AuthService implements Auth {
  @Use() private readonly users!: Users;
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly authenticator!: Authenticator;
  @Use() private readonly passwordThrottle!: PasswordThrottle;
  /**
   * Process-scoped auth values (runtime-state.ts). Held by the RUNTIME so the link a boot
   * printed survives a platform push; everything else about auth is rebuilt with the App.
   */
  @Use() private readonly state!: AuthRuntimeState;
  /** Provisions the initial Project at signup — declared at the consumer, below. */
  @Use() private readonly provisioner!: InitialProjectProvisioner;
  @Use() private readonly config!: AuthConfig;
  @Use() private readonly clock!: Clock;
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
   * Startup seeding (idempotent): creates the built-in admin and adopts default_project when
   * the users table is empty; if the initial Project fails, the user row is rolled back and
   * the server retries on next startup.
   */
  async seedAdmin(): Promise<void> {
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
    // The account and its deferred first Project must survive a restart together.
    this.users.insert(user, this.provisioner.deferred);
    if (this.provisioner.deferred) return;
    try {
      await this.provisioner.provisionInitialProject(user, true);
    } catch (err) {
      this.users.delete(user.userId);
      throw err;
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
    return { user: toUserInfo(outcome.user), token: outcome.token };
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
        amr: ["remote"],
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
    // EVERY first-login session for this account, not just the link this process printed: an
    // earlier boot's link can still be live in a terminal scrollback, and a `setup` session is
    // allowed to change the password without knowing the old one — so one left behind is an
    // account takeover waiting to happen. Complete mandatory cleanup BEFORE invoking throttle
    // reset hooks so a faulty extension can never leave setup sessions alive.
    if (userId === ADMIN_USER_ID) {
      this.authSessions.deleteByUserAndAmr(userId, "setup");
      this.state.firstLoginToken = null;
    }
    this.passwordThrottle.resetThrottle(userId);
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
    const verified = this.authenticator.verifyRequest({ bearer: token, apiTokenOnly: true });
    return verified ? { user: verified.user, via: verified.via } : null;
  }

  authenticateWithMeta(token: string): { user: UserRow; via: SessionVia; renewed: boolean } | null {
    const verified = this.authenticator.verifyRequest({ cookies: [{ name: "", token }] });
    return verified
      ? { user: verified.user, via: verified.via, renewed: verified.renewed !== undefined }
      : null;
  }

  /** Trace heartbeats check the session row without renewing it or reloading the user. */
  sessionIsLive(token: string): boolean {
    const session = this.authSessions.findByTokenHash(sessionTokenHash(token));
    if (session === null || !(Date.parse(session.expiresAt) > this.clock.now().getTime())) {
      return false;
    }
    try {
      const amr = Amr.from(session.amr);
      return amr.values.length > 0 && !amr.isToken;
    } catch {
      return false;
    }
  }

  private issueSession(userId: string, via: SessionViaValue): string {
    return this.authSessions.issue({
      userId,
      amr: [via],
      now: this.clock.now(),
      ttlMs: this.sessionTtlMs,
    }).token;
  }
}

/** What signing a new user in needs of project administration — declared at the consumer. */
@Interface()
export abstract class InitialProjectProvisioner {
  abstract readonly deferred?: boolean;
  abstract provisionInitialProject(user: UserRow, isAdmin: boolean): Promise<void>;
}
