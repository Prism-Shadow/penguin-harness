/**
 * PRFC-0029 80-bit server resource suffix codec and durable per-day unique allocator.
 *
 * Layout (10 bytes, big-endian, single fixed-width 14-char Base58 encoding):
 * - High 48 bits (6 bytes): authoritative `ServerIdentity` (9 fixed-width Base58 chars).
 * - Low 32 bits (4 bytes): random resource entropy (8 hex digits).
 *
 * Uniqueness is enforced durably in the shared `web.db` (`scope_id_reservations`) per
 * `(kind, local_date)` across apps, agents, reopens, and overlapping writers.
 */
import { base58 } from "@scure/base";
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import { decodeServerId, encodeServerId, SERVER_ID_BYTES } from "./server-id.js";
import type { ServerIdentity } from "./server-identity.js";

export const RESOURCE_ENTROPY_BYTES = 4;
export const RESOURCE_SUFFIX_BYTES = SERVER_ID_BYTES + RESOURCE_ENTROPY_BYTES;
export const RESOURCE_SUFFIX_CHARS = 14;
export const MAX_RESOURCE_ALLOCATE_ATTEMPTS = 64;

const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_ID_RE = /^page-(\d{4}-\d{2}-\d{2})-([1-9A-HJ-NP-Za-km-z]{14})$/;

export interface DecodedScopeSuffix {
  readonly serverId: string;
  readonly serverIdNum: number;
  readonly entropy: number;
  readonly entropyHex: string;
}

export interface ParsedPageId extends DecodedScopeSuffix {
  readonly localDate: string;
  readonly suffix: string;
}

/** Local calendar date (`YYYY-MM-DD`, zero-padded in local timezone). */
export function formatLocalCalendarDate(date: Date = new Date()): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Cryptographically random 32-bit unsigned integer (4 bytes = 8 hex digits). */
export function generateResourceEntropy(): number {
  const bytes = new Uint8Array(RESOURCE_ENTROPY_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  return ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
}

/**
 * Encode a 48-bit `ServerIdentity` and 32-bit resource entropy into a single fixed-width
 * 14-char Base58 string (10 bytes, big-endian). Reversible even when leading bytes are zero.
 */
export function encodeScopeSuffix(serverId: string | number | bigint, entropy: number): string {
  const serverIdNum =
    typeof serverId === "string"
      ? decodeServerId(serverId)
      : decodeServerId(encodeServerId(serverId));
  if (!Number.isInteger(entropy) || entropy < 0 || entropy > 0xffff_ffff) {
    throw new RangeError(
      `resource entropy must be a 32-bit unsigned integer, got ${String(entropy)}`,
    );
  }
  const bytes = new Uint8Array(RESOURCE_SUFFIX_BYTES);
  let rem = BigInt(serverIdNum);
  for (let i = SERVER_ID_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  bytes[6] = (entropy >>> 24) & 0xff;
  bytes[7] = (entropy >>> 16) & 0xff;
  bytes[8] = (entropy >>> 8) & 0xff;
  bytes[9] = entropy & 0xff;
  return base58.encode(bytes).padStart(RESOURCE_SUFFIX_CHARS, "1");
}

/** Decode a fixed-width 14-char Base58 80-bit suffix back into serverId and 32-bit entropy. */
export function decodeScopeSuffix(suffix: string): DecodedScopeSuffix {
  if (suffix.length !== RESOURCE_SUFFIX_CHARS) {
    throw new RangeError(
      `scope suffix must be ${RESOURCE_SUFFIX_CHARS} characters, got ${suffix.length}`,
    );
  }
  const decoded = base58.decode(suffix);
  let start = 0;
  while (decoded.length - start > RESOURCE_SUFFIX_BYTES && decoded[start] === 0) start++;
  if (decoded.length - start > RESOURCE_SUFFIX_BYTES) {
    throw new RangeError(`'${suffix}' overflows 80 bits`);
  }
  const bytes = new Uint8Array(RESOURCE_SUFFIX_BYTES);
  bytes.set(decoded.subarray(start), RESOURCE_SUFFIX_BYTES - (decoded.length - start));

  let serverIdNum = 0;
  for (let i = 0; i < SERVER_ID_BYTES; i++) {
    serverIdNum = serverIdNum * 256 + bytes[i]!;
  }
  const serverId = encodeServerId(serverIdNum);
  const entropy = ((bytes[6]! << 24) | (bytes[7]! << 16) | (bytes[8]! << 8) | bytes[9]!) >>> 0;
  const entropyHex = entropy.toString(16).padStart(8, "0");
  return { serverId, serverIdNum, entropy, entropyHex };
}

export function isValidScopeSuffix(suffix: string): boolean {
  try {
    decodeScopeSuffix(suffix);
    return true;
  } catch {
    return false;
  }
}

/** Format a PRFC-0029 page id (`page-YYYY-MM-DD-<14-char Base58>`) from a validated date and suffix. */
export function formatServerPageId(localDate: string, suffix: string): `page-${string}` {
  if (!LOCAL_DATE_RE.test(localDate)) {
    throw new RangeError(`localDate must be YYYY-MM-DD, got '${localDate}'`);
  }
  decodeScopeSuffix(suffix);
  return `page-${localDate}-${suffix}`;
}

/**
 * Parse a PRFC-0029 page id (`page-YYYY-MM-DD-<14-char Base58>`). Returns `null` for legacy
 * `page-YYYY-MM-DD-HH-mm-ss-<8 hex>` ids or malformed strings.
 */
export function parsePageId(pageId: string): ParsedPageId | null {
  const match = PAGE_ID_RE.exec(pageId);
  if (!match) return null;
  const localDate = match[1]!;
  const suffix = match[2]!;
  try {
    return { localDate, suffix, ...decodeScopeSuffix(suffix) };
  } catch {
    return null;
  }
}

/** Durable server-owned allocator for PRFC-0029 80-bit Base58 resource suffixes. */
@Interface()
export abstract class ScopeIds {
  /**
   * Atomically reserve and return a unique 14-char fixed-width Base58 suffix for
   * `(kind, localDate)` in the shared `web.db`, encoding the authoritative `ServerIdentity`
   * in the high 48 bits and random resource entropy in the low 32 bits.
   */
  abstract allocateSuffix(kind: string, localDate: string): string;
}

/**
 * SQLite-backed {@link ScopeIds} implementation using `scope_id_reservations` on the shared
 * `web.db`. Retries only on actual `(kind, local_date, suffix)` primary-key conflicts; real
 * database errors propagate immediately.
 */
@Component()
export class ScopeIdsRepo implements ScopeIds {
  @Use() private readonly db!: Db;
  @Use() private readonly identity!: ServerIdentity;

  constructor(private readonly nextEntropy: () => number = generateResourceEntropy) {}

  allocateSuffix(kind: string, localDate: string): string {
    if (!kind) {
      throw new RangeError("ScopeIds: kind must be a non-empty string");
    }
    if (!LOCAL_DATE_RE.test(localDate)) {
      throw new RangeError(`ScopeIds: localDate must be YYYY-MM-DD, got '${localDate}'`);
    }
    if (!this.identity || typeof this.identity.serverId !== "string") {
      throw new Error("ScopeIds: authoritative ServerIdentity is required");
    }
    const serverIdNum = decodeServerId(this.identity.serverId);
    const stmt = this.db.prepare(
      `INSERT INTO scope_id_reservations (kind, local_date, suffix, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(kind, local_date, suffix) DO NOTHING`,
    );
    for (let attempt = 0; attempt < MAX_RESOURCE_ALLOCATE_ATTEMPTS; attempt++) {
      const suffix = encodeScopeSuffix(serverIdNum, this.nextEntropy());
      const res = stmt.run(kind, localDate, suffix, new Date().toISOString());
      if (Number(res.changes) === 1) return suffix;
    }
    throw new Error(
      `ScopeIds: failed to allocate unique suffix for ${kind}/${localDate} after ${MAX_RESOURCE_ALLOCATE_ATTEMPTS} attempts`,
    );
  }
}
