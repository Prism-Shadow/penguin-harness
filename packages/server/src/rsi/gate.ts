/**
 * The `/api/rsi/v1` gate: who a request is for, and whether it may be made. It reads the
 * `Authorization: Bearer` header and nothing else — a cookie is never looked at, so a request
 * that carries only a cookie is as anonymous here as one with no credential.
 *
 * A token that does not resolve (missing, malformed, unknown, revoked, expired, or whose source
 * is gone) is 401 `unauthorized`, one answer for all of them. A token that resolves but lacks the
 * route's role or scope is 403 `permission_denied`.
 */
import type { MiddlewareHandler } from "hono";
import { RsiError } from "@prismshadow/rsi-protocol";
import type { RsiErrorPhase } from "@prismshadow/rsi-protocol";
import type {
  RsiSourceRow,
  RsiStore,
  RsiTokenRole,
  RsiTokenRow,
} from "@prismshadow/penguin-library-rsi";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { bearerToken } from "@prismshadow/penguin-library-auth/middleware";
import { hashRsiToken } from "./keys.js";

/** What the gate resolved a request to: the token it presented and the source that token is bound to. */
export interface RsiAuthContext {
  token: RsiTokenRow;
  source: RsiSourceRow;
}

/** The group's Hono env: the app's, plus the gate's resolution. */
export type RsiEnv = { Variables: AppEnv["Variables"] & { rsiAuth: RsiAuthContext } };

export interface RsiGateDeps {
  store: Pick<RsiStore, "findTokenByHash" | "getSource" | "touchToken">;
  now: () => Date;
}

export interface RsiAuthOptions {
  role?: RsiTokenRole;
  scope?: string;
  /** Names the failure when the gate refuses. */
  phase: RsiErrorPhase;
}

export function requireRsiAuth(deps: RsiGateDeps, opts: RsiAuthOptions): MiddlewareHandler<RsiEnv> {
  const unauthorized = () =>
    new RsiError("unauthorized", "A valid Bearer token is required.", { phase: opts.phase });
  return async (c, next) => {
    const secret = bearerToken(c.req.header("authorization"));
    if (secret === null || secret === "") throw unauthorized();
    const token = deps.store.findTokenByHash(hashRsiToken(secret));
    const now = deps.now();
    if (
      token === null ||
      token.revokedAt !== null ||
      (token.expiresAt !== null && !(Date.parse(token.expiresAt) > now.getTime()))
    ) {
      throw unauthorized();
    }
    const source = deps.store.getSource(token.sourceId);
    if (source === null || source.projectId !== token.projectId) throw unauthorized();
    if (opts.role !== undefined && token.role !== opts.role) {
      throw new RsiError("permission_denied", `This route takes a ${opts.role} token.`, {
        phase: opts.phase,
      });
    }
    if (opts.scope !== undefined && !token.scopes.includes(opts.scope)) {
      throw new RsiError("permission_denied", `The token lacks the ${opts.scope} scope.`, {
        phase: opts.phase,
      });
    }
    deps.store.touchToken(token.tokenId, now.toISOString());
    c.set("rsiAuth", { token, source });
    await next();
  };
}
