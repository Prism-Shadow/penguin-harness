/**
 * Core authentication contract (`Authenticator`) and its extensible factor slot.
 */
import { Component, Interface, ModuleBootError, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Opaque, Slot } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { tokensEqual } from "./api-token.js";
import type { AuthSessions, SessionVia, Users } from "./auth.js";
import { assertValidAmrTag, sessionTokenHash } from "./repos/auth-sessions.js";
import type { UserRow } from "./repos/users.js";
import type { AuthRuntimeState } from "./runtime-state.js";
import { ADMIN_USER_ID } from "./service.js";
import type { AuthClock, AuthConfig } from "./service.js";

/** Host-only session tags that contributed login factors may not mint. */
const RESERVED_FACTOR_AMR = new Set(["setup", "desktop", "remote", "token", "human"]);

/** Verified identity context attached to an authenticated request. */
export interface AuthContext {
  readonly principalId: string;
  readonly isAdmin: boolean;
  /** Authentication Methods References (RFC 8176), e.g. `["password"]`, `["token"]`. */
  readonly amr: readonly string[];
}

/** Request-verification outcome returned to inbound HTTP/WS gates. */
export interface VerifiedAuth {
  readonly user: UserRow;
  readonly context: AuthContext;
  /** Legacy single-tag projection for routes still reading `SessionVia`. */
  readonly via: SessionVia;
  /** Present only when a renewable cookie session had its expiry slid in place. */
  readonly renewed?: {
    readonly cookie: { readonly name: string; readonly token: string };
    readonly ttlMs: number;
  };
}

/** Raw inbound credentials extracted from an HTTP or upgrade request. */
export interface RequestCredentials {
  readonly bearer?: string | null;
  readonly cookies?: readonly { readonly name: string; readonly token: string }[];
  /** When true, refuse cookie sessions and accept only the boot-scoped local API token. */
  readonly apiTokenOnly?: boolean;
  /** When false, check liveness without sliding expiry (default true). */
  readonly renew?: boolean;
}

/** Result of completing a primary authentication flow. */
export interface AuthOutcome {
  readonly user: UserRow;
  readonly context: AuthContext;
  readonly token: string;
  readonly expiresAt: string;
  readonly ttlMs: number;
}

/** Pluggable authentication factor (e.g. "password", "webauthn", "oidc"). */
@Interface()
export abstract class AuthFactor {
  abstract readonly id: string;
  abstract verify(payload: unknown): Promise<{
    readonly principalId: string;
    readonly amr: string;
  }>;
}

/** Child-only interface carrying the `Authenticator.factors` slot (not re-exported by parent modules). */
@Interface()
export abstract class AuthFactorHost {}

/** Extension slots hosted by {@link AuthFactorHost} on the `Authenticator` module node. */
export interface AuthFactorHostSlots {
  factors: Slot<{}, Opaque<"AuthFactor", AuthFactor>>;
}

/** Mechanism-agnostic authentication contract: request verification, factor login, and logout. */
@Interface()
export abstract class Authenticator {
  abstract verifyRequest(credentials: RequestCredentials): VerifiedAuth | null;
  abstract authenticate(input: {
    readonly factor: string;
    readonly payload: unknown;
  }): Promise<AuthOutcome>;
  abstract logout(token: string): void;
}

function projectSessionVia(amr: readonly string[]): SessionVia {
  if (amr.includes("token")) return "token";
  if (amr.includes("remote")) return "remote";
  if (amr.includes("desktop")) return "desktop";
  if (amr.includes("setup")) return "setup";
  return "password";
}

@Component()
export class AuthenticatorService implements Authenticator {
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly users!: Users;
  @Use() private readonly state!: AuthRuntimeState;
  @Use() private readonly config!: AuthConfig;
  @Use() private readonly clock!: AuthClock;

  private readonly factors = new Map<string, AuthFactor>();

  setup(ctx?: ClassCtx): void {
    for (const c of ctx?.contributions?.factors ?? []) {
      if (this.factors.has(c.id)) {
        throw new ModuleBootError(
          `duplicate AuthFactor id "${c.id}" contributed by ${c.from}`,
          [{ path: c.from, kind: "duplicate-id", id: c.id, other: "Authenticator" }],
        );
      }
      this.factors.set(c.id, c.code as AuthFactor);
    }
  }

  registerFactor(factor: AuthFactor): void {
    if (this.factors.has(factor.id)) {
      throw new Error(`Duplicate AuthFactor id: "${factor.id}".`);
    }
    this.factors.set(factor.id, factor);
  }

  verifyRequest(credentials: RequestCredentials): VerifiedAuth | null {
    // Explicit Bearer outranks ambient cookies and fails closed on mismatch.
    if (credentials.bearer !== undefined && credentials.bearer !== null) {
      const expected = this.state.apiToken;
      if (expected === null || credentials.bearer.length === 0) return null;
      if (!tokensEqual(credentials.bearer, expected)) return null;
      const admin = this.users.findById(ADMIN_USER_ID);
      if (admin === null) return null;
      return {
        user: admin,
        context: { principalId: admin.userId, isAdmin: admin.isAdmin, amr: ["token"] },
        via: "token",
      };
    }

    if (credentials.apiTokenOnly) return null;

    const allowRenew = credentials.renew !== false;
    for (const cookie of credentials.cookies ?? []) {
      const verified = this.verifySessionCookie(cookie, allowRenew);
      if (verified !== null) return verified;
    }
    return null;
  }

  async authenticate(input: {
    readonly factor: string;
    readonly payload: unknown;
  }): Promise<AuthOutcome> {
    const factor = this.factors.get(input.factor);
    if (!factor) {
      throw new HttpError(
        400,
        "unknown_auth_factor",
        `Unsupported authentication factor: ${input.factor}.`,
      );
    }
    const verified = await factor.verify(input.payload);
    const amrTag = assertValidAmrTag(verified.amr);
    if (RESERVED_FACTOR_AMR.has(amrTag)) {
      throw new HttpError(
        500,
        "invalid_factor_amr",
        `Factor "${input.factor}" returned reserved AMR "${amrTag}".`,
      );
    }
    const user = this.users.findById(verified.principalId);
    if (user === null) {
      throw new HttpError(401, "invalid_credentials", "Incorrect username or password.");
    }
    const ttlMs = this.config.authSessionTtlMs;
    const amr = [amrTag];
    const issued = this.authSessions.issue({
      userId: user.userId,
      amr,
      now: this.clock.now(),
      ttlMs,
    });
    return {
      user,
      context: { principalId: user.userId, isAdmin: user.isAdmin, amr },
      token: issued.token,
      expiresAt: issued.expiresAt,
      ttlMs,
    };
  }

  logout(token: string): void {
    this.authSessions.delete(sessionTokenHash(token));
  }

  private verifySessionCookie(
    cookie: { readonly name: string; readonly token: string },
    allowRenew: boolean,
  ): VerifiedAuth | null {
    const tokenHash = sessionTokenHash(cookie.token);
    const session = this.authSessions.findByTokenHash(tokenHash);
    if (!session) return null;
    const nowMs = this.clock.now().getTime();
    const expiresAt = Date.parse(session.expiresAt);
    if (!(expiresAt > nowMs)) {
      if (allowRenew) this.authSessions.delete(tokenHash);
      return null;
    }
    const user = this.users.findById(session.userId);
    if (user === null) return null;

    let renewed: VerifiedAuth["renewed"];
    if (allowRenew) {
      const ttlMs = this.config.authSessionTtlMs;
      const renewMs = this.config.authSessionRenewMs;
      const renewable = expiresAt - Date.parse(session.createdAt) >= renewMs;
      if (renewable && expiresAt - nowMs < renewMs) {
        this.authSessions.touch(tokenHash, new Date(nowMs + ttlMs).toISOString());
        renewed = { cookie, ttlMs };
      }
    }

    return {
      user,
      context: { principalId: user.userId, isAdmin: user.isAdmin, amr: session.amr },
      via: projectSessionVia(session.amr),
      ...(renewed ? { renewed } : {}),
    };
  }
}
