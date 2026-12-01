/**
 * The server identity (PRFC-0029, "Two node identities"): a server data root owns a 48-bit
 * `serverId` — the routing and ownership anchor of the server mesh, separate from the host's
 * `machineId`. Encoded it is a fixed-width 9-character Base58 string (`58^9 > 2^48`), which
 * keeps it URL-safe, unambiguous to read aloud, and always the same length.
 *
 * This module is pure arithmetic over that encoding; where the stored id comes from (the data
 * root's own record) is the server assembly's decision, not this package's.
 */
import { decodeFixedBase58, encodeFixedBase58, isBase58Text } from "./base58.js";

/** The id's width in bytes. */
export const SERVER_ID_BYTES = 6;
/** The id's width in bits. */
export const SERVER_ID_BITS = 48;
/** The encoded form's exact character count. */
export const SERVER_ID_CHARS = 9;
/** Exclusive upper bound: one more than the largest 48-bit value. */
export const SERVER_ID_MAX = 281474976710656;

/** Whether `serverId` is a 48-bit unsigned integer this module can encode. */
export function isValidServerIdValue(serverId: number | bigint): boolean {
  if (typeof serverId === "number") {
    return Number.isSafeInteger(serverId) && serverId >= 0 && serverId < SERVER_ID_MAX;
  }
  return serverId >= 0n && serverId < BigInt(SERVER_ID_MAX);
}

/** Encodes a 48-bit `serverId` as its fixed-width 9-character Base58 form. Throws on anything wider or negative. */
export function encodeServerId(serverId: number | bigint): string {
  if (!isValidServerIdValue(serverId)) {
    throw new RangeError(`serverId must be a 48-bit unsigned integer, got ${serverId}`);
  }
  const bytes = new Uint8Array(SERVER_ID_BYTES);
  let value = BigInt(serverId);
  for (let i = SERVER_ID_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return encodeFixedBase58(bytes, SERVER_ID_CHARS);
}

/** Decodes a 9-character Base58 `serverId` back to its number. Throws on any other shape. */
export function decodeServerId(text: string): number {
  if (typeof text !== "string" || text.length !== SERVER_ID_CHARS) {
    throw new TypeError(
      `a serverId encodes as exactly ${SERVER_ID_CHARS} Base58 characters, got ${text.length}`,
    );
  }
  const bytes = decodeFixedBase58(text, SERVER_ID_BYTES, SERVER_ID_CHARS);
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return Number(value);
}

/** The non-throwing {@link decodeServerId}: null for any text that is not a well-formed serverId. */
export function tryDecodeServerId(text: string): number | null {
  try {
    return decodeServerId(text);
  } catch {
    return null;
  }
}

/** Whether `text` is a well-formed encoded serverId (9 Base58 characters carrying a 48-bit value). */
export function isValidServerIdText(text: string): boolean {
  return (
    typeof text === "string" &&
    text.length === SERVER_ID_CHARS &&
    isBase58Text(text) &&
    tryDecodeServerId(text) !== null
  );
}

/** Mints a random 48-bit `serverId`. A new data root takes one of these; uniqueness across a mesh comes from the 48 bits' width. */
export function generateServerId(): number {
  const bytes = new Uint8Array(SERVER_ID_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return Number(value);
}
