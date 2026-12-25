/**
 * auth_sessions table repo (server-side sessions backing the HttpOnly cookie). Stores only
 * sha256(token); the raw token appears only in the cookie. `issue()` is the ONE minting point,
 * so a CLI-minted row cannot drift from one the server issues itself.
 */
import { createHash, randomBytes } from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { AuthSessions } from "../auth.js";

/** How a session was established, as stored. NULL on rows formed before the column existed. */
export type SessionViaValue = "password" | "desktop" | "setup" | "cli" | "remote";

const KNOWN_VIA_VALUES = new Set<string>(["password", "desktop", "setup", "cli", "remote"]);

/**
 * Emitted whenever one or more sessions are revoked, so long-lived stream transports can
 * terminate affected connections without auth knowing about SSE or WebSockets.
 */
export interface SessionRevokedEvent {
  readonly principalId: string;
  /** Present when a single session was revoked (e.g. logout or step-up rotation). */
  readonly tokenHash?: string;
  /** Present when revocation targeted one authentication method/via (e.g. "setup"). */
  readonly factor?: string;
}

const AMR_TAG_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

/** Validates a single RFC 8176 AMR identifier (string; no commas, whitespace, or mixed case). */
export function assertValidAmrTag(raw: unknown): string {
  if (typeof raw !== "string" || !AMR_TAG_PATTERN.test(raw)) {
    throw new Error(`Invalid AMR tag: ${JSON.stringify(raw)}`);
  }
  return raw;
}

/**
 * Encodes an AMR factor list into the `via` column while preserving full backward compatibility
 * with single-value legacy rows (`["password"]` -> `"password"`, `["password", "totp"]` -> `"password,totp"`).
 * Rejects empty or delimiter-containing tags so readback cannot synthesize unverified factors.
 */
export function encodeSessionAmr(amr: readonly string[]): string {
  const unique: string[] = [];
  for (const raw of amr) {
    const tag = assertValidAmrTag(raw);
    if (!unique.includes(tag)) unique.push(tag);
  }
  return unique.length > 0 ? unique.join(",") : "password";
}

/**
 * Decodes the `via` column into an ordered AMR list.
 * Legacy `NULL` rows read as `["password"]`; non-NULL rows must carry canonical comma-separated
 * AMR tags (matching the exact case-sensitive SQLite `GLOB` predicate in `deleteByUserAndVia`).
 */
export function decodeSessionAmr(via: string | null): readonly string[] {
  if (via === null) return ["password"];
  if (via === "") return [];
  const parts = via.split(",");
  if (!parts.every((p) => AMR_TAG_PATTERN.test(p))) return [];
  return parts;
}

function primaryViaOf(amr: readonly string[], rawVia: string | null): SessionViaValue | null {
  if (rawVia === null) return null;
  const first = amr[0];
  if (first !== undefined && KNOWN_VIA_VALUES.has(first)) return first as SessionViaValue;
  return "password";
}

export interface AuthSessionRow {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  via: SessionViaValue | null;
  /** Authentication Methods References (RFC 8176) recorded on the session. */
  amr?: readonly string[];
}

/** sha256 hex of a raw session token — the only form the database ever holds. */
export function sessionTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function safeErrorMessage(err: unknown): string {
  try {
    return String(err instanceof Error ? err.message : err);
  } catch {
    return "unknown error";
  }
}

function normalizeIsoUtc(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : iso;
}

@Component()
export class AuthSessionsRepo implements AuthSessions {
  @Use() private readonly db!: Db;
  private readonly revocationListeners = new Set<(event: SessionRevokedEvent) => void>();

  onRevoked(listener: (event: SessionRevokedEvent) => void): () => void {
    this.revocationListeners.add(listener);
    return () => {
      this.revocationListeners.delete(listener);
    };
  }

  private emitRevoked(event: SessionRevokedEvent): void {
    for (const listener of [...this.revocationListeners]) {
      try {
        void Promise.resolve(listener(event)).catch((err) => {
          console.error(`[auth] session revocation listener failed: ${safeErrorMessage(err)}`);
        });
      } catch (err) {
        console.error(`[auth] session revocation listener failed: ${safeErrorMessage(err)}`);
      }
    }
  }

  /**
   * Mints a session and returns the raw token for a cookie or the terminal. `maxTtlMs` caps a
   * caller-supplied lifetime (`--ttl-seconds`): one longer than an ordinary session would make
   * a leaked token file outlive every other credential, sliding forever. Expired rows are
   * swept here too, so a cron that only mints does not accumulate them.
   */
  issue(opts: {
    userId: string;
    via?: SessionViaValue;
    amr?: readonly string[];
    now: Date;
    ttlMs: number;
    maxTtlMs?: number;
  }): { token: string; tokenHash: string; expiresAt: string } {
    const ttlMs = Math.max(1_000, Math.min(opts.ttlMs, opts.maxTtlMs ?? opts.ttlMs));
    const token = randomBytes(32).toString("base64url");
    const tokenHash = sessionTokenHash(token);
    const createdAt = opts.now.toISOString();
    const expiresAt = new Date(opts.now.getTime() + ttlMs).toISOString();
    if (opts.amr !== undefined && !Array.isArray(opts.amr)) {
      throw new Error("AuthSessions.issue expects `amr` to be an array of canonical AMR tags.");
    }
    const amr = opts.amr && opts.amr.length > 0 ? opts.amr : opts.via ? [opts.via] : null;
    if (amr === null) {
      throw new Error("AuthSessions.issue requires explicit `via` or non-empty `amr`.");
    }
    const encoded = encodeSessionAmr(amr);
    this.deleteExpired(createdAt);
    this.db
      .prepare(
        "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, via) VALUES (?, ?, ?, ?, ?)",
      )
      .run(tokenHash, opts.userId, createdAt, expiresAt, encoded);
    return { token, tokenHash, expiresAt };
  }

  insert(row: AuthSessionRow): void {
    const storedVia = row.amr && row.amr.length > 0 ? encodeSessionAmr(row.amr) : row.via;
    this.db
      .prepare(
        "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, via) VALUES (?, ?, ?, ?, ?)",
      )
      .run(row.tokenHash, row.userId, row.createdAt, normalizeIsoUtc(row.expiresAt), storedVia);
  }

  findByTokenHash(tokenHash: string): AuthSessionRow | null {
    const r = this.db
      .prepare(
        "SELECT token_hash, user_id, created_at, expires_at, CASE WHEN instr(via, char(0)) > 0 THEN '' ELSE via END AS via FROM auth_sessions WHERE token_hash = ?",
      )
      .get(tokenHash);
    if (!r) return null;
    const rawVia = (r.via as string | null) ?? null;
    const amr = decodeSessionAmr(rawVia);
    return {
      tokenHash: r.token_hash as string,
      userId: r.user_id as string,
      createdAt: r.created_at as string,
      expiresAt: r.expires_at as string,
      via: primaryViaOf(amr, rawVia),
      amr,
    };
  }

  /** Sliding renewal: update the expiration time. */
  touch(tokenHash: string, expiresAt: string): void {
    this.db
      .prepare("UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?")
      .run(normalizeIsoUtc(expiresAt), tokenHash);
  }

  delete(tokenHash: string): void {
    const existing = this.db
      .prepare("SELECT user_id FROM auth_sessions WHERE token_hash = ?")
      .get(tokenHash) as { user_id: string } | undefined;
    this.db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(tokenHash);
    if (existing) {
      this.emitRevoked({ principalId: existing.user_id, tokenHash });
    }
  }

  /** Opportunistically clean up expired sessions (called during login/validation). Does not emit explicit revocation events. */
  deleteExpired(nowIso: string): void {
    const ms = Date.parse(nowIso);
    if (!Number.isFinite(ms)) return;
    // All repo write paths store `expires_at` as canonical UTC `.toISOString()`, so indexed
    // lexicographical range deletion matches UTC instant order without defeating idx_auth_sessions_expires.
    this.db
      .prepare("DELETE FROM auth_sessions WHERE expires_at <= ?")
      .run(new Date(ms).toISOString());
  }

  /** Clear all sessions for a user (forces re-login after an admin resets the password). */
  deleteByUser(userId: string): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(userId);
    this.emitRevoked({ principalId: userId });
  }

  /**
   * Clear a user's sessions matching an exact canonical AMR tag (including legacy NULL -> "password").
   * Noncanonical rows (matching `decodeSessionAmr` returning `[]`) are excluded so revocation and
   * decoding stay strictly aligned.
   */
  deleteByUserAndVia(userId: string, via: string): void {
    const tag = assertValidAmrTag(via);
    // SQLite GLOB is case-sensitive and `tag` is validated to [a-z0-9._-] (no GLOB metachars).
    // Canonical list check mirrors `decodeSessionAmr` (including rejecting embedded NUL bytes).
    const canonical =
      "(instr(via, char(0)) = 0 AND via NOT GLOB '*[^a-z0-9._,-]*' AND via GLOB '[a-z0-9]*' AND via NOT GLOB '*,' AND via NOT GLOB '*,[^a-z0-9]*')";
    const matchTag = "(via = ? OR via GLOB ? OR via GLOB ? OR via GLOB ?)";
    const sql =
      tag === "password"
        ? `DELETE FROM auth_sessions WHERE user_id = ? AND (via IS NULL OR (${canonical} AND ${matchTag}))`
        : `DELETE FROM auth_sessions WHERE user_id = ? AND (${canonical} AND ${matchTag})`;
    this.db.prepare(sql).run(userId, tag, `${tag},*`, `*,${tag}`, `*,${tag},*`);
    this.emitRevoked({ principalId: userId, factor: tag });
  }
}
