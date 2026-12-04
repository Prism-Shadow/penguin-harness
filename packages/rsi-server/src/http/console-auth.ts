import type { MiddlewareHandler } from "hono";
import { hashRsiToken } from "../service/keys.js";
import type { ConsoleScope } from "../service/keys.js";
import type { RsiSourceRow, RsiTokenRow } from "../store/types.js";
import { bearerToken } from "./gate.js";

export class ConsoleError extends Error {
  readonly name = "ConsoleError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ConsoleAuthContext {
  token: RsiTokenRow;
  projectId: string;
  agentId: string | null;
  scopes: readonly string[];
  actor: string;
}

export type ConsoleEnv = { Variables: { consoleAuth: ConsoleAuthContext } };

export interface ConsoleGateDeps {
  findTokenByHash: (tokenHash: string) => RsiTokenRow | null;
  touchToken: (tokenId: string, at: string) => void;
  now: () => Date;
}

export interface ConsoleDeniedContext {
  token: RsiTokenRow;
  scope: ConsoleScope;
  code: string;
}

export function requireConsoleAuth(
  deps: ConsoleGateDeps,
  opts: { scope: ConsoleScope; onDenied?: (ctx: ConsoleDeniedContext) => void },
): MiddlewareHandler<ConsoleEnv> {
  return async (c, next) => {
    const secret = bearerToken(c.req.header("authorization"));
    if (secret === null || secret === "") {
      throw new ConsoleError(401, "unauthorized", "A valid console Bearer token is required.");
    }
    const token = deps.findTokenByHash(hashRsiToken(secret));
    const now = deps.now();
    if (
      token === null ||
      token.revokedAt !== null ||
      (token.expiresAt !== null && !(Date.parse(token.expiresAt) > now.getTime()))
    ) {
      throw new ConsoleError(401, "unauthorized", "A valid console Bearer token is required.");
    }
    if (token.role !== "console") {
      opts.onDenied?.({ token, scope: opts.scope, code: "permission_denied" });
      throw new ConsoleError(403, "permission_denied", "This route takes a console token.");
    }
    if (!token.scopes.includes(opts.scope)) {
      opts.onDenied?.({ token, scope: opts.scope, code: "permission_denied" });
      throw new ConsoleError(403, "permission_denied", `The token lacks the ${opts.scope} scope.`);
    }
    deps.touchToken(token.tokenId, now.toISOString());
    c.set("consoleAuth", {
      token,
      projectId: token.projectId,
      agentId: token.agentId ?? null,
      scopes: token.scopes,
      actor: `token:${token.tokenId}`,
    });
    await next();
  };
}

export function assertConsoleSourceAccess(
  auth: ConsoleAuthContext,
  source: RsiSourceRow | null,
): asserts source is RsiSourceRow {
  if (source === null || source.projectId !== auth.projectId) {
    throw new ConsoleError(404, "source_not_found", "No source with that id.");
  }
  if (auth.agentId !== null && source.agentId !== auth.agentId) {
    throw new ConsoleError(
      403,
      "permission_denied",
      "This console token is bound to another Agent.",
    );
  }
}
