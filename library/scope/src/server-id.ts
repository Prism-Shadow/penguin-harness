/** 48-bit server identity encoded as fixed-width 9-char Base58 (58^9 > 2^48). */
import { base58 } from "@scure/base";

export const SERVER_ID_BYTES = 6;
export const SERVER_ID_CHARS = 9;
const SERVER_ID_MAX = 0xffff_ffff_ffffn;

export function encodeServerId(value: number | bigint): string {
  const n = typeof value === "bigint" ? value : Number.isSafeInteger(value) ? BigInt(value) : -1n;
  if (n < 0n || n > SERVER_ID_MAX) {
    throw new RangeError(`serverId must be a 48-bit unsigned integer, got ${String(value)}`);
  }
  const bytes = new Uint8Array(SERVER_ID_BYTES);
  let rem = n;
  for (let i = SERVER_ID_BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return base58.encode(bytes).padStart(SERVER_ID_CHARS, "1");
}

export function decodeServerId(text: string): number {
  if (text.length !== SERVER_ID_CHARS) {
    throw new RangeError(`serverId must be ${SERVER_ID_CHARS} characters, got ${text.length}`);
  }
  const decoded = base58.decode(text);
  let start = 0;
  while (decoded.length - start > SERVER_ID_BYTES && decoded[start] === 0) start++;
  if (decoded.length - start > SERVER_ID_BYTES) {
    throw new RangeError(`'${text}' overflows 48 bits`);
  }
  let value = 0;
  for (let i = start; i < decoded.length; i++) value = value * 256 + decoded[i]!;
  return value;
}

export function isValidServerIdText(text: string): boolean {
  try {
    decodeServerId(text);
    return true;
  } catch {
    return false;
  }
}

export function generateServerId(): number {
  const bytes = new Uint8Array(SERVER_ID_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  let value = 0;
  for (const b of bytes) value = value * 256 + b;
  return value;
}
