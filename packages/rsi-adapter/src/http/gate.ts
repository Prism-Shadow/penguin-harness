/**
 * Control-token gate. The presented secret is hashed and compared, in constant time, with every
 * stored hash. A miss is 401. A hit that lacks the route's scope is 403. Cookies are never read.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { RsiError, type RsiErrorPhase } from "@prismshadow/rsi-protocol";

export interface StoredControlToken {
  tokenHash: string;
  scopes: readonly string[];
}

export function hashControlToken(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function controlCredential(token: string, scopes: readonly string[]): StoredControlToken {
  return { tokenHash: hashControlToken(token), scopes };
}

export function requireControl(
  tokens: readonly StoredControlToken[],
  opts: { scope: string; phase: RsiErrorPhase },
): MiddlewareHandler {
  const unauthorized = () =>
    new RsiError("unauthorized", "A valid Bearer token is required.", { phase: opts.phase });
  return async (c, next) => {
    const secret = bearer(c.req.header("authorization"));
    if (secret === null) throw unauthorized();
    const presented = hashControlToken(secret);
    let matched: StoredControlToken | undefined;
    for (const token of tokens) {
      if (hashesEqual(presented, token.tokenHash)) matched = token;
    }
    if (matched === undefined) throw unauthorized();
    if (!matched.scopes.includes(opts.scope)) {
      throw new RsiError("permission_denied", `The token lacks the ${opts.scope} scope.`, {
        phase: opts.phase,
      });
    }
    await next();
  };
}

function bearer(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (match === null) return null;
  return match[1] === "" ? null : match[1]!;
}

function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
