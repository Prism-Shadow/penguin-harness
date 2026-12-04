/**
 * The self-routing generated instance ids (PRFC-0029): `<kind>-YYYY-MM-DD-<14-char Base58>`,
 * for machine-generated resources such as sessions, tickets and pages. The 14-character
 * suffix packs 80 bits losslessly (`58^14 > 2^80`), big-endian:
 *
 *   - the high 48 bits are the owning server's `serverId`, and
 *   - the low 32 bits are per-server per-day random bits the owner checks against its store.
 *
 * Decoding the suffix recovers the owner in constant time, with no lookup table — a bare
 * instance id routes itself to its owning server. A legacy id (`session-2026-12-01-deadbeef`,
 * the old 8-hex form) is still a valid resource identifier; {@link extractServerId} answers
 * null for it instead of throwing, because an id without the encoded owner simply does not
 * carry one.
 */
import { decodeFixedBase58, encodeFixedBase58 } from "./base58.js";
import { SERVER_ID_BYTES, isValidServerIdValue } from "./server-id.js";

/** The suffix's width in bytes: serverId (6) || random (4). */
export const INSTANCE_ID_BYTES = 10;
/** The suffix's width in bits. */
export const INSTANCE_ID_BITS = 80;
/** The random half's width in bytes. */
export const INSTANCE_RANDOM_BYTES = 4;
/** The random half's width in bits. */
export const INSTANCE_RANDOM_BITS = 32;
/** The suffix's exact character count. */
export const INSTANCE_ID_CHARS = 14;

/** What a generated instance may be named: lowercase letters and digits, hyphens between words, no leading digit or trailing hyphen. */
export const INSTANCE_KIND_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/;

const INSTANCE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** The legacy generated id's suffix: the old 8-hex form. */
const LEGACY_SUFFIX_PATTERN = /^[0-9a-f]{8}$/;

/**
 * Whether `date` is a real UTC calendar day written `YYYY-MM-DD`: years `0000`–`9999`, months
 * `01`–`12`, and a day that exists in that month — leap years included, so `2024-02-29` is a
 * date while `2026-02-30` is not. The one validator every instance id's date segment goes
 * through, shared by formatting, generating and parsing: build the `Date` from the parts and
 * let the round-trip through `toISOString` reject anything the calendar rolled over.
 * (`Date.UTC` maps years 0–99 onto 1900+, so the real year is set explicitly afterwards.)
 */
export function isValidInstanceIdDate(date: string): boolean {
  if (typeof date !== "string") return false;
  const match = INSTANCE_DATE_PATTERN.exec(date);
  if (match === null) return false;
  const parsed = new Date(Date.UTC(2000, Number(match[2]) - 1, Number(match[3])));
  parsed.setUTCFullYear(Number(match[1]));
  return parsed.toISOString().slice(0, 10) === date;
}

/** One decoded suffix: who owns the resource, and its per-server per-day random bits. */
export interface InstancePayload {
  serverId: number;
  random: number;
}

/** One parsed self-routing instance id. */
export interface ParsedInstanceId extends InstancePayload {
  kind: string;
  /** The id's date segment, as written (`YYYY-MM-DD`, UTC when generated here). */
  date: string;
  /** The id's 14-character Base58 suffix, as written. */
  suffix: string;
}

export interface InstanceIdOptions {
  /** The date segment; the current date (UTC) when omitted. */
  date?: Date;
  /** The 4 random bytes to pack behind the serverId; crypto-random when omitted. Tests pass fixed bytes. */
  random?: Uint8Array;
}

function isValidRandomValue(random: number | bigint): boolean {
  if (typeof random === "number") {
    return Number.isSafeInteger(random) && random >= 0 && random < 2 ** INSTANCE_RANDOM_BITS;
  }
  return random >= 0n && random < 1n << BigInt(INSTANCE_RANDOM_BITS);
}

/**
 * Packs `serverId` (48 bits) and `random` (32 bits), big-endian, into the 14-character Base58
 * suffix. Throws when either half is out of range.
 */
export function encodeInstancePayload(serverId: number | bigint, random: number | bigint): string {
  if (!isValidServerIdValue(serverId)) {
    throw new RangeError(`serverId must be a 48-bit unsigned integer, got ${serverId}`);
  }
  if (!isValidRandomValue(random)) {
    throw new RangeError(`random must be a 32-bit unsigned integer, got ${random}`);
  }
  const bytes = new Uint8Array(INSTANCE_ID_BYTES);
  const view = new DataView(bytes.buffer);
  const high = BigInt(serverId);
  view.setUint16(0, Number(high >> 32n), false);
  view.setUint16(2, Number((high >> 16n) & 0xffffn), false);
  view.setUint16(4, Number(high & 0xffffn), false);
  view.setUint32(SERVER_ID_BYTES, Number(BigInt(random)), false);
  return encodeFixedBase58(bytes, INSTANCE_ID_CHARS);
}

/** Unpacks a suffix back to its 80 bits. Throws on any other shape. */
export function decodeInstancePayload(suffix: string): InstancePayload {
  if (typeof suffix !== "string" || suffix.length !== INSTANCE_ID_CHARS) {
    throw new TypeError(
      `an instance payload encodes as exactly ${INSTANCE_ID_CHARS} Base58 characters, got ${suffix.length}`,
    );
  }
  const bytes = decodeFixedBase58(suffix, INSTANCE_ID_BYTES, INSTANCE_ID_CHARS);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    serverId:
      view.getUint16(0, false) * 2 ** 32 +
      view.getUint16(2, false) * 2 ** 16 +
      view.getUint16(4, false),
    random: view.getUint32(SERVER_ID_BYTES, false),
  };
}

function decodeInstancePayloadOrNull(suffix: string): InstancePayload | null {
  try {
    return decodeInstancePayload(suffix);
  } catch {
    return null;
  }
}

/** Writes the full id around a validated kind, UTC calendar date and 14-character suffix. */
export function formatInstanceId(kind: string, date: Date, suffix: string): string {
  if (!INSTANCE_KIND_PATTERN.test(kind)) {
    throw new TypeError(
      `an instance kind must match ${INSTANCE_KIND_PATTERN.source}, got '${kind}'`,
    );
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError("an instance id's date must be a valid UTC Date");
  }
  const dateText = date.toISOString().slice(0, 10);
  if (!isValidInstanceIdDate(dateText)) {
    throw new TypeError(
      `an instance id's date is a UTC calendar day YYYY-MM-DD, got '${dateText}'`,
    );
  }
  if (decodeInstancePayloadOrNull(suffix) === null) {
    throw new TypeError(
      `an instance payload encodes as exactly ${INSTANCE_ID_CHARS} Base58 characters under 2^${INSTANCE_ID_BITS}, got '${suffix}'`,
    );
  }
  return `${kind}-${dateText}-${suffix}`;
}

/** Mints a fresh self-routing instance id for `serverId` (see the module header). */
export function generateInstanceId(
  serverId: number | bigint,
  kind: string,
  options: InstanceIdOptions = {},
): string {
  const random = options.random ?? new Uint8Array(INSTANCE_RANDOM_BYTES);
  if (random.length !== INSTANCE_RANDOM_BYTES) {
    throw new TypeError(
      `random must be exactly ${INSTANCE_RANDOM_BYTES} bytes, got ${random.length}`,
    );
  }
  if (options.random === undefined) globalThis.crypto.getRandomValues(random);
  return formatInstanceId(
    kind,
    options.date ?? new Date(),
    encodeInstancePayload(
      serverId,
      new DataView(random.buffer, random.byteOffset, random.byteLength).getUint32(0, false),
    ),
  );
}

/**
 * Splits `<kind>-YYYY-MM-DD-<suffix>` from the right: the date's two hyphens fix the last
 * four segments, and the kind — itself hyphenated — is everything before them. Null when the
 * date segment is not a real calendar day.
 */
function parseInstanceParts(id: string): { kind: string; date: string; suffix: string } | null {
  if (typeof id !== "string") return null;
  const segments = id.split("-");
  if (segments.length < 4) return null;
  const suffix = segments.pop()!;
  const day = segments.pop()!;
  const month = segments.pop()!;
  const year = segments.pop()!;
  const date = `${year}-${month}-${day}`;
  if (!isValidInstanceIdDate(date)) return null;
  return { kind: segments.join("-"), date, suffix };
}

/** Parses a self-routing instance id; null for anything else (a legacy id, a bare suffix, any other text). */
export function parseInstanceId(id: string): ParsedInstanceId | null {
  const parts = parseInstanceParts(id);
  if (parts === null || !INSTANCE_KIND_PATTERN.test(parts.kind)) return null;
  const payload = decodeInstancePayloadOrNull(parts.suffix);
  if (payload === null) return null;
  return { ...parts, ...payload };
}

/** Whether `id` carries its owner in the suffix (the self-routing form). */
export function isSelfRoutingInstanceId(id: string): boolean {
  return parseInstanceId(id) !== null;
}

/**
 * Whether `id` is a legacy generated id — the `<kind>-YYYY-MM-DD-<8-hex>` form, real calendar
 * date included. A malformed or overflowing self-routing suffix is neither self-routing nor
 * legacy: it is just a broken id.
 */
export function isLegacyInstanceId(id: string): boolean {
  const parts = parseInstanceParts(id);
  return (
    parts !== null &&
    INSTANCE_KIND_PATTERN.test(parts.kind) &&
    LEGACY_SUFFIX_PATTERN.test(parts.suffix)
  );
}

/**
 * The owning `serverId` of a self-routing instance id, recovered straight from the suffix.
 * Also accepts the bare 14-character suffix. Everything else — a legacy id, a slug, garbage —
 * answers null: those ids simply do not carry an owner, and asking for one must not throw.
 */
export function extractServerId(id: string): number | null {
  if (typeof id !== "string") return null;
  if (id.length === INSTANCE_ID_CHARS) {
    return decodeInstancePayloadOrNull(id)?.serverId ?? null;
  }
  return parseInstanceId(id)?.serverId ?? null;
}
