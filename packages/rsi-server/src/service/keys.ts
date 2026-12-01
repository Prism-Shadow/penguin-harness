import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { RsiTokenRole } from "../store/types.js";

const TOKEN_PREFIXES: Record<RsiTokenRole, string> = {
  ingest: "rsi_ing_",
  control: "rsi_ctl_",
};

const SHOWN_PREFIX_LENGTH = 16;

export function hashRsiToken(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function tokenPrefix(secret: string): string {
  return secret.slice(0, SHOWN_PREFIX_LENGTH);
}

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

/** SHA-256 both sides so a length mismatch cannot skip the compare or throw. */
export function tokensEqual(a: string, b: string): boolean {
  return timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
}
