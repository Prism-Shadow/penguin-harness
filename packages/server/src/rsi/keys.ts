/**
 * RSI tokens: `rsi_ing_` (ingest) or `rsi_ctl_` (control) + 43 base64url characters (32 random
 * bytes), shown once at creation. Only the sha256 of a token is stored, so authenticating a
 * request is a lookup of a fixed-length digest (the same rule as the Agent API's keys, amsp/keys.ts).
 */
import { createHash, randomBytes } from "node:crypto";
import type { RsiTokenRole } from "@prismshadow/penguin-library-rsi";

const TOKEN_PREFIXES: Record<RsiTokenRole, string> = {
  ingest: "rsi_ing_",
  control: "rsi_ctl_",
};

/** How many leading characters of a token the list shows (the marker + 8). */
const SHOWN_PREFIX_LENGTH = 16;

/** sha256 of a presented token, hex: what `rsi_tokens.token_hash` holds. */
export function hashRsiToken(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** The leading characters the token list shows to tell tokens apart. */
export function tokenPrefix(secret: string): string {
  return secret.slice(0, SHOWN_PREFIX_LENGTH);
}

/** A fresh token: the secret (handed to the caller once), its hash and the prefix the list shows. */
export function generateRsiToken(role: RsiTokenRole): {
  tokenId: string;
  secret: string;
  tokenHash: string;
  prefix: string;
} {
  const secret = TOKEN_PREFIXES[role] + randomBytes(32).toString("base64url");
  return {
    tokenId: randomBytes(12).toString("base64url"),
    secret,
    tokenHash: hashRsiToken(secret),
    prefix: tokenPrefix(secret),
  };
}
