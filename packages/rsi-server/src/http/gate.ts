import type { MiddlewareHandler } from "hono";
import { RsiError, type RsiErrorPhase } from "@prismshadow/rsi-protocol";
import { hashRsiToken } from "../service/keys.js";
import type { RsiSourceRow, RsiTokenRole, RsiTokenRow } from "../store/types.js";

export interface RsiAuthContext {
  token: RsiTokenRow;
  source: RsiSourceRow;
}

export type RsiEnv = { Variables: { rsiAuth: RsiAuthContext } };

export interface RsiGateDeps {
  findTokenByHash: (tokenHash: string) => RsiTokenRow | null;
  getSource: (sourceId: string) => RsiSourceRow | null;
  touchToken: (tokenId: string, at: string) => void;
  now: () => Date;
}

export interface RsiAuthOptions {
  role?: RsiTokenRole;
  scope?: string;
  phase: RsiErrorPhase;
}

/** `Authorization: Bearer <token>`, scheme matched case-insensitively. Anything else is anonymous. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match === null ? null : match[1]!.trim();
}

export function requireRsiAuth(deps: RsiGateDeps, opts: RsiAuthOptions): MiddlewareHandler<RsiEnv> {
  const unauthorized = () =>
    new RsiError("unauthorized", "A valid Bearer token is required.", { phase: opts.phase });
  return async (c, next) => {
    const secret = bearerToken(c.req.header("authorization"));
    if (secret === null || secret === "") throw unauthorized();
    const token = deps.findTokenByHash(hashRsiToken(secret));
    const now = deps.now();
    if (
      token === null ||
      token.sourceId === null ||
      token.revokedAt !== null ||
      (token.expiresAt !== null && !(Date.parse(token.expiresAt) > now.getTime()))
    ) {
      throw unauthorized();
    }
    const source = deps.getSource(token.sourceId);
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
    deps.touchToken(token.tokenId, now.toISOString());
    c.set("rsiAuth", { token, source });
    await next();
  };
}
