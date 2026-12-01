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
import { decodeFixedBase58, encodeFixedBase58, isBase58Text } from "./base58.js";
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

const KIND_SOURCE = INSTANCE_KIND_PATTERN.source.replace(/^\^|\$/g, "");
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const INSTANCE_ID_PATTERN = new RegExp(
  `^(${KIND_SOURCE})-(\\d{4}-\\d{2}-\\d{2})-([${ALPHABET}]{${INSTANCE_ID_CHARS}})$`,
);
/** The legacy generated id: the same shape with the old 8-hex suffix. */
const LEGACY_INSTANCE_ID_PATTERN = new RegExp(
  `^(${KIND_SOURCE})-(\\d{4}-\\d{2}-\\d{2})-([0-9a-f]{8})$`,
);

const INSTANCE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANCE_MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Whether `date` is a real UTC calendar day written `YYYY-MM-DD`: years `0000`–`9999`, months
 * `01`–`12`, and a day that exists in that month — leap years included, so `2024-02-29` is a
 * date while `2026-02-30` is not. The one validator every instance id's date segment goes
 * through, shared by formatting, generating and parsing.
 */
export function isValidInstanceIdDate(date: string): boolean {
  if (typeof date !== "string") return false;
  const match = INSTANCE_DATE_PATTERN.exec(date);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const monthDays = month === 2 && isLeap ? 29 : INSTANCE_MONTH_DAYS[month - 1]!;
  return day >= 1 && day <= monthDays;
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

function formatDateUtc(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function numberFromBytes(bytes: Uint8Array): number {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return Number(value);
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
  let high = BigInt(serverId);
  let low = BigInt(random);
  for (let i = SERVER_ID_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(high & 0xffn);
    high >>= 8n;
  }
  for (let i = INSTANCE_ID_BYTES - 1; i >= SERVER_ID_BYTES; i--) {
    bytes[i] = Number(low & 0xffn);
    low >>= 8n;
  }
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
  return {
    serverId: numberFromBytes(bytes.subarray(0, SERVER_ID_BYTES)),
    random: numberFromBytes(bytes.subarray(SERVER_ID_BYTES)),
  };
}

/** The non-throwing {@link decodeInstancePayload}: null for any other shape. */
export function tryDecodeInstancePayload(suffix: string): InstancePayload | null {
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
  const dateText = formatDateUtc(date);
  if (!isValidInstanceIdDate(dateText)) {
    throw new TypeError(
      `an instance id's date is a UTC calendar day YYYY-MM-DD, got '${dateText}'`,
    );
  }
  if (tryDecodeInstancePayload(suffix) === null) {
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
  let random = options.random;
  if (random === undefined) {
    random = new Uint8Array(INSTANCE_RANDOM_BYTES);
    globalThis.crypto.getRandomValues(random);
  }
  if (random.length !== INSTANCE_RANDOM_BYTES) {
    throw new TypeError(
      `random must be exactly ${INSTANCE_RANDOM_BYTES} bytes, got ${random.length}`,
    );
  }
  return formatInstanceId(
    kind,
    options.date ?? new Date(),
    encodeInstancePayload(serverId, numberFromBytes(random)),
  );
}

/** Parses a self-routing instance id; null for anything else (a legacy id, a bare suffix, any other text). */
export function parseInstanceId(id: string): ParsedInstanceId | null {
  const match = INSTANCE_ID_PATTERN.exec(id);
  if (match === null) return null;
  if (!isValidInstanceIdDate(match[2]!)) return null;
  const payload = tryDecodeInstancePayload(match[3]!);
  if (payload === null) return null;
  return {
    kind: match[1]!,
    date: match[2]!,
    suffix: match[3]!,
    serverId: payload.serverId,
    random: payload.random,
  };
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
  const match = LEGACY_INSTANCE_ID_PATTERN.exec(id);
  return match !== null && isValidInstanceIdDate(match[2]!);
}

/**
 * The owning `serverId` of a self-routing instance id, recovered straight from the suffix.
 * Also accepts the bare 14-character suffix. Everything else — a legacy id, a slug, garbage —
 * answers null: those ids simply do not carry an owner, and asking for one must not throw.
 */
export function extractServerId(id: string): number | null {
  if (typeof id !== "string") return null;
  if (id.length === INSTANCE_ID_CHARS && isBase58Text(id)) {
    return tryDecodeInstancePayload(id)?.serverId ?? null;
  }
  return parseInstanceId(id)?.serverId ?? null;
}
