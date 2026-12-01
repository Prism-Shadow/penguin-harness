/**
 * Base58 over the Bitcoin alphabet: `123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz`.
 * No `0`, `O`, `I` or `l`, no punctuation — URL-safe, double-click selectable, and free of the
 * glyph pairs that turn copied identifiers wrong. The two fixed-width helpers are what the
 * PRFC-0029 encodings build on: a number written in exactly `width` characters (left-padded
 * with `1`, the alphabet's zero), so every well-formed encoding has the same length and a
 * value that round-trips byte for byte.
 */
export const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const DIGIT_OF = new Map<string, bigint>(
  [...BASE58_ALPHABET].map((ch, digit) => [ch, BigInt(digit)]),
);

/** One character of the input is not in the Base58 alphabet. */
export class Base58DecodeError extends Error {
  constructor(
    message: string,
    readonly index: number,
  ) {
    super(message);
    this.name = "Base58DecodeError";
  }
}

/** Whether every character of `text` is in the Base58 alphabet (the empty string passes). */
export function isBase58Text(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (!DIGIT_OF.has(text[i]!)) return false;
  }
  return true;
}

/** Encodes bytes as Base58, big-endian; every leading zero byte becomes one leading `1`. */
export function base58Encode(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  if (value === 0n) return "1".repeat(zeros);
  const digits: number[] = [];
  while (value > 0n) {
    digits.push(Number(value % 58n));
    value /= 58n;
  }
  return (
    "1".repeat(zeros) +
    digits
      .reverse()
      .map((digit) => BASE58_ALPHABET[digit])
      .join("")
  );
}

/** Decodes Base58 back to bytes; the mirror of {@link base58Encode}. Throws on a character outside the alphabet. */
export function base58Decode(text: string): Uint8Array {
  let value = 0n;
  let zeros = 0;
  for (let i = 0; i < text.length; i++) {
    const digit = DIGIT_OF.get(text[i]!);
    if (digit === undefined) {
      throw new Base58DecodeError(`'${text[i]}' is not a Base58 character`, i);
    }
    if (digit === 0n && value === 0n) zeros++;
    value = value * 58n + digit;
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  const out = new Uint8Array(zeros + bytes.length);
  out.set(bytes, zeros);
  return out;
}

/**
 * Encodes a fixed-length byte string as exactly `width` Base58 characters: the encoded value,
 * left-padded with `1` (the alphabet's zero) to the width. Padding on the left adds zero-valued
 * digits, so the value is unchanged and the round-trip is lossless whenever `58^width` covers
 * the bytes (58^9 > 2^48, 58^14 > 2^80).
 */
export function encodeFixedBase58(bytes: Uint8Array, width: number): string {
  if (!Number.isInteger(width) || width <= 0) {
    throw new RangeError(`width must be a positive integer, got ${width}`);
  }
  const text = base58Encode(bytes);
  if (text.length > width) {
    throw new RangeError(`${bytes.length} bytes need more than ${width} Base58 characters`);
  }
  return text.padStart(width, "1");
}

/**
 * Decodes exactly `charWidth`-character Base58 (see {@link encodeFixedBase58}) into
 * `byteLength` bytes, big-endian, zero-filled on the left. Throws on a text whose length is
 * not `charWidth` (an empty string, an over- or under-padded one), on a character outside
 * the alphabet, or on a value that does not fit in `byteLength` bytes.
 */
export function decodeFixedBase58(text: string, byteLength: number, charWidth: number): Uint8Array {
  if (!Number.isInteger(byteLength) || byteLength <= 0) {
    throw new RangeError(`byteLength must be a positive integer, got ${byteLength}`);
  }
  if (!Number.isInteger(charWidth) || charWidth <= 0) {
    throw new RangeError(`charWidth must be a positive integer, got ${charWidth}`);
  }
  if (text.length !== charWidth) {
    throw new RangeError(`'${text}' is ${text.length} characters, expected exactly ${charWidth}`);
  }
  let value = 0n;
  for (let i = 0; i < text.length; i++) {
    const digit = DIGIT_OF.get(text[i]!);
    if (digit === undefined) {
      throw new Base58DecodeError(`'${text[i]}' is not a Base58 character`, i);
    }
    value = value * 58n + digit;
  }
  if (value >= 1n << BigInt(byteLength * 8)) {
    throw new RangeError(`'${text}' does not fit in ${byteLength} bytes`);
  }
  const out = new Uint8Array(byteLength);
  for (let i = byteLength - 1; i >= 0 && value > 0n; i--) {
    out[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return out;
}
