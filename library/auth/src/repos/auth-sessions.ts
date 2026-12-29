/**
 * auth_sessions table repo (server-side sessions backing the HttpOnly cookie). Stores only
 * sha256(token); the raw token appears only in the cookie. `issue()` is the ONE minting point,
 * so a CLI-minted row cannot drift from one the server issues itself.
 */
import { createHash, randomBytes } from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { AuthSessions } from "../auth.js";

/** Legacy single-value session origins (still valid AMR tags). */
export type SessionViaValue = "password" | "desktop" | "setup" | "cli" | "remote";

function isAmrTag(tag: unknown): tag is string {
  return typeof tag === "string" && /^[a-z0-9][a-z0-9._-]*$/.test(tag);
}

export function assertValidAmrTag(tag: unknown): string {
  if (!isAmrTag(tag)) throw new Error("Invalid AMR identifier.");
  return tag;
}

// Keep single tags in the old format for desktop/CLI and existing Home databases.
function encodeSessionAmr(amr: readonly string[]): string {
  const tags = [...new Set(amr.map(assertValidAmrTag))];
  if (tags.length === 0) throw new Error("Session AMR must be non-empty.");
  return tags.length === 1 ? tags[0]! : JSON.stringify(tags);
}

function decodeSessionAmr(via: string | null): readonly string[] {
  if (via === null) return ["password"];
  if (isAmrTag(via)) return [via];
  try {
    const tags: unknown = JSON.parse(via);
    return Array.isArray(tags) && tags.every(isAmrTag) ? tags : [];
  } catch {
    return [];
  }
}

export interface AuthSessionRow {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  /** Authentication Methods References (RFC 8176) recorded on the session. */
  amr: readonly string[];
}

/** sha256 hex of a raw session token — the only form the database ever holds. */
export function sessionTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

@Component()
export class AuthSessionsRepo implements AuthSessions {
  @Use() private readonly db!: Db;

  /**
   * Mints a session and returns the raw token for a cookie or the terminal. `maxTtlMs` caps a
   * caller-supplied lifetime (CLI `--ttl`).
   */
  issue(opts: {
    userId: string;
    amr: readonly string[];
    now: Date;
    ttlMs: number;
    maxTtlMs?: number;
  }): { token: string; expiresAt: string } {
    const ttlMs = Math.max(1_000, Math.min(opts.ttlMs, opts.maxTtlMs ?? opts.ttlMs));
    const token = randomBytes(32).toString("base64url");
    const createdAt = opts.now.toISOString();
    const expiresAt = new Date(opts.now.getTime() + ttlMs).toISOString();
    this.deleteExpired(createdAt);
    this.insert({
      tokenHash: sessionTokenHash(token),
      userId: opts.userId,
      createdAt,
      expiresAt,
      amr: opts.amr,
    });
    return { token, expiresAt };
  }

  insert(row: AuthSessionRow): void {
    this.db
      .prepare(
        "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, via) VALUES (?, ?, ?, ?, ?)",
      )
      .run(row.tokenHash, row.userId, row.createdAt, row.expiresAt, encodeSessionAmr(row.amr));
  }

  findByTokenHash(tokenHash: string): AuthSessionRow | null {
    const r = this.db
      .prepare(
        "SELECT token_hash, user_id, created_at, expires_at, via FROM auth_sessions WHERE token_hash = ?",
      )
      .get(tokenHash);
    if (!r) return null;
    return {
      tokenHash: r.token_hash as string,
      userId: r.user_id as string,
      createdAt: r.created_at as string,
      expiresAt: r.expires_at as string,
      amr: decodeSessionAmr((r.via as string | null) ?? null),
    };
  }

  /** Sliding renewal: extends a session's expiry in place without changing its token. */
  touch(tokenHash: string, expiresAt: string): void {
    this.db
      .prepare("UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?")
      .run(expiresAt, tokenHash);
  }

  delete(tokenHash: string): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(tokenHash);
  }

  /** Opportunistically clean up expired sessions (called during boot and issue). */
  deleteExpired(nowIso: string): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").run(nowIso);
  }

  /** Clear all sessions for a user (forces re-login after an admin resets the password). */
  deleteByUser(userId: string): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(userId);
  }

  /** Clear a user's sessions containing an exact AMR tag (including legacy NULL -> "password"). */
  deleteByUserAndAmr(userId: string, factor: string): void {
    this.db
      .prepare(
        `DELETE FROM auth_sessions WHERE user_id = ? AND EXISTS (
          SELECT 1 FROM json_each(
            CASE WHEN substr(via, 1, 1) = '[' AND json_valid(via) THEN via
                 ELSE json_array(COALESCE(via, 'password')) END
          ) WHERE value = ?
        )`,
      )
      .run(userId, assertValidAmrTag(factor));
  }
}
