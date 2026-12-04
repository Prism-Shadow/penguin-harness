import { describe, expect, it } from "vitest";
import { decodeFixedBase58, encodeFixedBase58 } from "../src/base58.js";

const bytesOf = (...byteValues: number[]) => new Uint8Array(byteValues);

describe("encodeFixedBase58", () => {
  it("left-pads with '1' to the exact width", () => {
    expect(encodeFixedBase58(bytesOf(0, 0, 0, 0, 0, 0), 9)).toBe("111111111");
    expect(encodeFixedBase58(bytesOf(0, 0, 0, 0, 0, 1), 9)).toBe("111111112");
    expect(encodeFixedBase58(bytesOf(255, 255, 255, 255, 255, 255), 9).length).toBe(9);
  });

  it("round-trips losslessly across the whole byte range", () => {
    for (let i = 0; i < 256; i++) {
      const bytes = bytesOf(i, 255 - i, i ^ 0x5a, 0, 42, 7);
      const text = encodeFixedBase58(bytes, 9);
      expect(text.length).toBe(9);
      expect([...decodeFixedBase58(text, 6, 9)]).toEqual([...bytes]);
    }
  });

  it("rejects bytes that need more than the width", () => {
    expect(() => encodeFixedBase58(bytesOf(255, 255, 255, 255, 255, 255, 255), 9)).toThrow(
      RangeError,
    );
    expect(() => encodeFixedBase58(bytesOf(1), 0)).toThrow(RangeError);
  });
});

describe("decodeFixedBase58", () => {
  it("zero-fills the high bytes when the value is small", () => {
    expect([...decodeFixedBase58("111111111", 6, 9)]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([...decodeFixedBase58("111111112", 6, 9)]).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it("refuses a value wider than the byte length", () => {
    // 58^2 - 1 = 3363 fits in two bytes; 3364 would need three
    const wide = encodeFixedBase58(bytesOf(0x0d, 0x23), 2);
    expect(() => decodeFixedBase58(wide, 1, wide.length)).toThrow(RangeError);
  });

  it("refuses a text whose length is not the exact character width", () => {
    expect(() => decodeFixedBase58("2", 6, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("", 6, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("1111111111", 6, 9)).toThrow(RangeError); // 10 chars, one too many
    expect([...decodeFixedBase58("111111111", 6, 9)]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("rejects non-alphabet characters (the audited decoder's error) and non-positive widths", () => {
    expect(() => decodeFixedBase58("012345678", 6, 9)).toThrow();
    expect(() => decodeFixedBase58("111111111", 0, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("111111111", 6, 0)).toThrow(RangeError);
  });
});
