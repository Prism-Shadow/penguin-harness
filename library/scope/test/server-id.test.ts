import { describe, expect, it } from "vitest";
import {
  decodeServerId,
  encodeServerId,
  generateServerId,
  isValidServerIdText,
  isValidServerIdValue,
  SERVER_ID_CHARS,
  SERVER_ID_MAX,
  tryDecodeServerId,
} from "../src/server-id.js";
import { BASE58_ALPHABET } from "../src/base58.js";

describe("encodeServerId", () => {
  it("always answers exactly 9 characters", () => {
    const edges = [0n, 1n, 2n ** 47n, BigInt(SERVER_ID_MAX) - 1n];
    for (let i = 0; i < 200; i++) edges.push(BigInt(generateServerId()));
    for (const value of edges) {
      const text = encodeServerId(value);
      expect(text.length).toBe(SERVER_ID_CHARS);
      expect([...text].every((ch) => BASE58_ALPHABET.includes(ch))).toBe(true);
    }
  });

  it("pads the small end with '1'", () => {
    expect(encodeServerId(0)).toBe("111111111");
    expect(encodeServerId(1)).toBe("111111112");
    expect(encodeServerId(58)).toBe("111111121");
  });

  it("round-trips the boundaries and random values", () => {
    const values = [0, 1, 58 ** 2, 2 ** 31, SERVER_ID_MAX - 2, SERVER_ID_MAX - 1];
    for (let i = 0; i < 200; i++) values.push(generateServerId());
    for (const value of values) {
      expect(decodeServerId(encodeServerId(value))).toBe(value);
      expect(decodeServerId(encodeServerId(BigInt(value)))).toBe(value);
    }
  });

  it("rejects values outside 48 bits", () => {
    expect(() => encodeServerId(-1)).toThrow(RangeError);
    expect(() => encodeServerId(SERVER_ID_MAX)).toThrow(RangeError);
    expect(() => encodeServerId(BigInt(SERVER_ID_MAX) * 2n)).toThrow(RangeError);
    expect(() => encodeServerId(1.5)).toThrow(RangeError);
  });
});

describe("decodeServerId", () => {
  it("rejects the wrong width", () => {
    expect(() => decodeServerId("")).toThrow(TypeError);
    expect(() => decodeServerId("11111111")).toThrow(TypeError); // 8 chars
    expect(() => decodeServerId("1111111111")).toThrow(TypeError); // 10 chars
  });

  it("rejects non-alphabet characters and values that exceed 48 bits", () => {
    expect(() => decodeServerId("011111111")).toThrow();
    expect(() => decodeServerId("11111111-")).toThrow();
    // "zzzzzzzzz" is a valid Base58 number but wider than 48 bits
    expect(() => decodeServerId("zzzzzzzzz")).toThrow(RangeError);
  });

  it("answers null instead of throwing in the try form", () => {
    expect(tryDecodeServerId(encodeServerId(123456789))).toBe(123456789);
    expect(tryDecodeServerId("zzzzzzzzz")).toBeNull();
    expect(tryDecodeServerId("")).toBeNull();
    expect(tryDecodeServerId("deadbeef1")).toBeNull();
  });
});

describe("isValidServerIdText / isValidServerIdValue", () => {
  it("accepts only well-formed encoded serverIds", () => {
    expect(isValidServerIdText("111111111")).toBe(true);
    expect(isValidServerIdText(encodeServerId(generateServerId()))).toBe(true);
    expect(isValidServerIdText("4k9Tz2mPq".slice(0, 8))).toBe(false);
    expect(isValidServerIdText("deadbeef")).toBe(false);
    expect(isValidServerIdText("zzzzzzzzz")).toBe(false);
    expect(isValidServerIdText(undefined as unknown as string)).toBe(false);
  });

  it("accepts exactly the 48-bit unsigned integers", () => {
    expect(isValidServerIdValue(0)).toBe(true);
    expect(isValidServerIdValue(SERVER_ID_MAX - 1)).toBe(true);
    expect(isValidServerIdValue(SERVER_ID_MAX)).toBe(false);
    expect(isValidServerIdValue(-1)).toBe(false);
    expect(isValidServerIdValue(0n)).toBe(true);
    expect(isValidServerIdValue(BigInt(SERVER_ID_MAX))).toBe(false);
  });
});

describe("generateServerId", () => {
  it("mints distinct in-range values", () => {
    const minted = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const value = generateServerId();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(SERVER_ID_MAX);
      minted.add(value);
    }
    expect(minted.size).toBe(100);
  });

  it("mints values that encode and decode back", () => {
    for (let i = 0; i < 50; i++) {
      const value = generateServerId();
      expect(decodeServerId(encodeServerId(value))).toBe(value);
    }
  });
});
