/**
 * Fixed-width Base58 helpers over `@scure/base`'s audited implementation (PRFC-0029's two
 * encodings): a byte string written in exactly `width` characters, left-padded with `1` —
 * the alphabet's zero — so every well-formed encoding has the same length and a value that
 * round-trips byte for byte. 58^9 > 2^48 covers the serverId, 58^14 > 2^80 the instance
 * payload.
 */
import { base58 } from "@scure/base";

/** Encodes a fixed-length byte string as exactly `width` Base58 characters. Throws when the bytes need more than `width` characters. */
export function encodeFixedBase58(bytes: Uint8Array, width: number): string {
  if (!Number.isInteger(width) || width <= 0) {
    throw new RangeError(`width must be a positive integer, got ${width}`);
  }
  const text = base58.encode(bytes);
  if (text.length > width) {
    throw new RangeError(`${bytes.length} bytes need more than ${width} Base58 characters`);
  }
  return text.padStart(width, "1");
}

/**
 * Decodes exactly `charWidth`-character Base58 into `byteLength` bytes, big-endian,
 * zero-filled on the left — the mirror of {@link encodeFixedBase58}. Throws on a text whose
 * length is not `charWidth` (an empty string, an over- or under-padded one), on a character
 * outside the alphabet (as `@scure/base` reports it), or on a value that does not fit in
 * `byteLength` bytes.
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
  const decoded = base58.decode(text);
  // the left `1` padding decodes to zero bytes: drop them down to the byte length, and an
  // overflow is any byte the value still needs beyond it
  let start = 0;
  while (decoded.length - start > byteLength && decoded[start] === 0) start++;
  if (decoded.length - start > byteLength) {
    throw new RangeError(`'${text}' does not fit in ${byteLength} bytes`);
  }
  const out = new Uint8Array(byteLength);
  out.set(decoded.subarray(start), byteLength - (decoded.length - start));
  return out;
}
