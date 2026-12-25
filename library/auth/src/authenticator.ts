/**
 * Core authentication contract (`Authenticator`) and its extensible factor/verifier slots.
 *
 * Separates mechanism-agnostic session orchestration and request verification from concrete
 * authentication methods (password, local API token, and future factors). Adding a new
 * authentication method contributes to `AuthenticatorSlots` without modifying `Authenticator`,
 * `AuthSessions`, `Authorizer`, or HTTP middleware.
 */
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Opaque, Slot } from "@prismshadow/penguin-core/kernel";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AuthSessions, SessionRevokedEvent, SessionVia, UserFinder } from "./auth.js";
import { assertValidAmrTag, decodeSessionAmr, sessionTokenHash } from "./repos/auth-sessions.js";
import { LOCAL_API_TOKEN_VERIFIER_ID } from "./factors/local-api-token.js";
import type { AuthClock, AuthConfig } from "./service.js";

/** Legacy host-only session tags that contributed login factors/verifiers may not mint. */
const RESERVED_FACTOR_AMR = new Set(["setup", "desktop", "remote", "token"]);
/** Host-only session tags that no Bearer verifier (including the local token verifier) may emit. */
const RESERVED_BEARER_AMR = new Set(["setup", "desktop", "remote"]);

/** Verified identity context attached to an authenticated request or session. */
export interface AuthContext {
  readonly principalId: string;
  /** Authentication Methods References (RFC 8176), e.g. `["password"]`, `["token"]`. */
  readonly amr: readonly string[];
  /** ISO-8601 timestamp when authentication completed. */
  readonly authTime: string;
  /** Session token hash when backed by a persisted session; omitted for stateless credentials. */
  readonly sessionId?: string;
  /** Trusted verifier id when authenticated by a {@link TokenVerifier}; omitted for cookie sessions. */
  readonly verifierId?: string;
}

/**
 * Shared interactive-human policy: only persisted cookie sessions (including `password`,
 * `desktop`, `setup`, and `remote`) satisfy `human`; stateless Bearer verifiers (both the
 * local API token and any contributed machine/API verifier) are refused.
 */
export function isHumanAuthContext(context: AuthContext): boolean {
  return (
    context.sessionId !== undefined &&
    context.verifierId === undefined &&
    !context.amr.includes("token")
  );
}

/** Request-verification outcome returned to inbound HTTP/WS gates. */
export interface VerifiedAuth extends AuthContext {
  /** Legacy single-tag projection for compatibility with routes reading `SessionVia`. */
  readonly via: SessionVia;
  /** True when a cookie session had its expiry slid in place. */
  readonly renewed: boolean;
  /** Cookie that authenticated the request, when authenticated by cookie. */
  readonly matchedCookie?: { readonly name: string; readonly token: string };
}

/** Raw inbound credentials extracted from an HTTP or upgrade request. */
export interface RequestCredentials {
  readonly bearer?: string | null;
  readonly cookies?: readonly { readonly name: string; readonly token: string }[];
  /** When set, refuse cookie sessions and accept only the named {@link TokenVerifier.id}. */
  readonly verifierId?: string;
}

/** Result of completing an authentication flow. */
export interface AuthOutcome {
  readonly status: "authenticated";
  readonly context: AuthContext;
  readonly token: string;
  readonly expiresAt: string;
}

/** Pluggable authentication factor (e.g. "password", "webauthn", "oidc"). */
@Interface()
export abstract class AuthFactor {
  abstract readonly id: string;
  abstract verify(input: {
    readonly payload: unknown;
    readonly principalId?: string;
  }): Promise<{ readonly principalId: string; readonly amr: string }>;
  /** Optional hook to clear per-principal rate-limit state after credential rotation. */
  abstract resetThrottle?(principalId: string): void;
}

/** Pluggable stateless request credential verifier (e.g. local API token, PAT, federated JWT). */
@Interface()
export abstract class TokenVerifier {
  abstract readonly id: string;
  abstract verifyBearer(token: string): AuthContext | null;
}

/** Extension slots hosted by {@link Authenticator}. */
export interface AuthenticatorSlots {
  factors: Slot<{}, Opaque<"AuthFactor", AuthFactor>>;
  tokenVerifiers: Slot<{}, Opaque<"TokenVerifier", TokenVerifier>>;
}

/**
 * Mechanism-agnostic authentication contract: inbound credential verification (data plane)
 * plus factor authentication and session lifecycle (control plane).
 */
@Interface()
export abstract class Authenticator {
  abstract readonly sessionTtlMs: number;
  abstract verifyRequest(credentials: RequestCredentials): VerifiedAuth | null;
  abstract sessionIsLive(token: string): boolean;
  abstract sessionIdIsLive(sessionId: string, principalId: string): boolean;
  abstract onSessionRevoked(listener: (event: SessionRevokedEvent) => void): () => void;
  abstract authenticate(input: {
    readonly factor: string;
    readonly payload: unknown;
  }): Promise<AuthOutcome>;
  abstract logout(token: string): void;
  abstract resetThrottle(principalId: string): void;
}

/** Projects an extensible AMR list onto the legacy single-value `SessionVia` tag. */
export function projectSessionVia(amr: readonly string[]): SessionVia {
  if (amr.includes("token")) return "token";
  if (amr.includes("remote")) return "remote";
  if (amr.includes("desktop")) return "desktop";
  if (amr.includes("setup")) return "setup";
  return "password";
}

@Component({ name: "AuthenticatorImpl" })
export class AuthenticatorService implements Authenticator {
  @Use() private readonly authSessions!: AuthSessions;
  @Use() private readonly users!: UserFinder;
  @Use() private readonly config!: AuthConfig;
  @Use() private readonly clock!: AuthClock;

  private readonly factors = new Map<string, AuthFactor>();
  private readonly tokenVerifiers = new Map<string, TokenVerifier>();

  get sessionTtlMs(): number {
    return this.config.authSessionTtlMs;
  }

  private get sessionRenewMs(): number {
    return this.config.authSessionRenewMs;
  }

  setup(ctx?: ClassCtx): void {
    if (ctx?.contributions) {
      for (const c of ctx.contributions.factors ?? []) {
        this.registerFactor(c.code as AuthFactor);
      }
      for (const c of ctx.contributions.tokenVerifiers ?? []) {
        this.registerTokenVerifier(c.code as TokenVerifier);
      }
    }
    this.authSessions.deleteExpired(this.clock.now().toISOString());
  }

  registerFactor(factor: AuthFactor): void {
    const id = factor.id;
    if (this.factors.has(id)) {
      throw new Error(`Duplicate AuthFactor id: "${id}".`);
    }
    this.factors.set(id, factor);
  }

  registerTokenVerifier(verifier: TokenVerifier): void {
    const id = verifier.id;
    if (this.tokenVerifiers.has(id)) {
      throw new Error(`Duplicate TokenVerifier id: "${id}".`);
    }
    this.tokenVerifiers.set(id, verifier);
  }

  verifyRequest(credentials: RequestCredentials): VerifiedAuth | null {
    // Explicit Bearer outranks ambient cookies and fails closed on mismatch.
    if (credentials.bearer !== undefined && credentials.bearer !== null) {
      if (credentials.bearer.length === 0) return null;
      const entries: ReadonlyArray<readonly [string, TokenVerifier]> =
        credentials.verifierId !== undefined
          ? (() => {
              const matched = this.tokenVerifiers.get(credentials.verifierId);
              return matched ? [[credentials.verifierId, matched]] : [];
            })()
          : [...this.tokenVerifiers.entries()];
      for (const [registeredId, verifier] of entries) {
        const verified = verifier.verifyBearer(credentials.bearer);
        if (verified !== null) {
          if (!Array.isArray(verified.amr)) {
            throw new Error(`TokenVerifier "${registeredId}" returned non-array AMR.`);
          }
          const amr: string[] = [];
          for (const tag of verified.amr) {
            const valid = assertValidAmrTag(tag);
            if (
              RESERVED_BEARER_AMR.has(valid) ||
              (valid === "token" && registeredId !== LOCAL_API_TOKEN_VERIFIER_ID)
            ) {
              throw new Error(`TokenVerifier "${registeredId}" returned reserved AMR "${valid}".`);
            }
            amr.push(valid);
          }
          return {
            principalId: verified.principalId,
            amr,
            authTime: verified.authTime,
            verifierId: registeredId,
            // Bearer credentials always project to "token" in the legacy SessionVia enum so a
            // contributed verifier can never confer cookie-only privileges ("setup" / "desktop").
            via: "token",
            renewed: false,
          };
        }
      }
      return null;
    }

    if (credentials.verifierId !== undefined) return null;

    for (const cookie of credentials.cookies ?? []) {
      const session = this.verifySessionCookie(cookie.token);
      if (session !== null) {
        return { ...session, matchedCookie: cookie };
      }
    }
    return null;
  }

  sessionIsLive(token: string): boolean {
    const session = this.authSessions.findByTokenHash(sessionTokenHash(token));
    if (!session) return false;
    if (!(Date.parse(session.expiresAt) > this.clock.now().getTime())) return false;
    return this.users.findById(session.userId) !== null;
  }

  sessionIdIsLive(sessionId: string, principalId: string): boolean {
    const session = this.authSessions.findByTokenHash(sessionId);
    if (!session || session.userId !== principalId) return false;
    if (!(Date.parse(session.expiresAt) > this.clock.now().getTime())) return false;
    return this.users.findById(session.userId) !== null;
  }

  onSessionRevoked(listener: (event: SessionRevokedEvent) => void): () => void {
    return this.authSessions.onRevoked(listener);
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
    const verified = await factor.verify({ payload: input.payload });
    const amrTag = assertValidAmrTag(verified.amr);
    if (RESERVED_FACTOR_AMR.has(amrTag)) {
      throw new HttpError(
        500,
        "invalid_factor_amr",
        `Factor "${input.factor}" returned reserved AMR "${amrTag}".`,
      );
    }
    if (this.users.findById(verified.principalId) === null) {
      throw new HttpError(401, "invalid_credentials", "Invalid username or password.");
    }
    const now = this.clock.now();
    this.authSessions.deleteExpired(now.toISOString());
    const amr = [amrTag];
    const issued = this.authSessions.issue({
      userId: verified.principalId,
      amr,
      now,
      ttlMs: this.sessionTtlMs,
    });
    return {
      status: "authenticated",
      context: {
        principalId: verified.principalId,
        amr,
        authTime: now.toISOString(),
        sessionId: issued.tokenHash,
      },
      token: issued.token,
      expiresAt: issued.expiresAt,
    };
  }

  logout(token: string): void {
    this.authSessions.delete(sessionTokenHash(token));
  }

  resetThrottle(principalId: string): void {
    const formatErr = (err: unknown): string => {
      try {
        return String(err instanceof Error ? err.message : err);
      } catch {
        return "unknown error";
      }
    };
    for (const [id, factor] of this.factors) {
      try {
        void Promise.resolve(factor.resetThrottle?.(principalId)).catch((err) => {
          console.error(`[auth] factor "${id}" resetThrottle failed: ${formatErr(err)}`);
        });
      } catch (err) {
        console.error(`[auth] factor "${id}" resetThrottle failed: ${formatErr(err)}`);
      }
    }
  }

  private verifySessionCookie(token: string): VerifiedAuth | null {
    const tokenHash = sessionTokenHash(token);
    const session = this.authSessions.findByTokenHash(tokenHash);
    if (!session) return null;
    const now = this.clock.now();
    const expiresAt = Date.parse(session.expiresAt);
    // Reject stale/malformed expiry without running a textual sweep that could drop an unrelated
    // row with a non-Z timezone offset; expired rows are swept on boot and login.
    if (!(expiresAt > now.getTime())) return null;
    // Check principal existence before accepting or renewing so an orphaned session on a legacy
    // database without the users FK does not shadow a valid fallback cookie or renew a deleted user.
    if (this.users.findById(session.userId) === null) return null;
    const renewable = expiresAt - Date.parse(session.createdAt) >= this.sessionRenewMs;
    let renewed = false;
    if (renewable && expiresAt - now.getTime() < this.sessionRenewMs) {
      this.authSessions.touch(tokenHash, new Date(now.getTime() + this.sessionTtlMs).toISOString());
      renewed = true;
    }
    const amr = session.amr ?? decodeSessionAmr(session.via);
    return {
      principalId: session.userId,
      amr,
      authTime: session.createdAt,
      sessionId: tokenHash,
      via: projectSessionVia(amr),
      renewed,
    };
  }
}
