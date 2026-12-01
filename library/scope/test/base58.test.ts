import { describe, expect, it } from "vitest";
import {
  base58Decode,
  base58Encode,
  decodeFixedBase58,
  encodeFixedBase58,
  isBase58Text,
  Base58DecodeError,
} from "../src/base58.js";

const bytesOf = (...byteValues: number[]) => new Uint8Array(byteValues);

describe("base58Encode", () => {
  it("maps the Bitcoin alphabet's anchors exactly", () => {
    expect(base58Encode(bytesOf())).toBe("");
    expect(base58Encode(bytesOf(0))).toBe("1");
    expect(base58Encode(bytesOf(0, 0))).toBe("11");
    expect(base58Encode(bytesOf(1))).toBe("2");
    // 255 = 4*58 + 23; alphabet[4] = '5', alphabet[23] = 'Q'
    expect(base58Encode(bytesOf(255))).toBe("5Q");
    expect(base58Encode(bytesOf(58))).toBe("21");
  });

  it("turns every leading zero byte into one leading '1'", () => {
    expect(base58Encode(bytesOf(0, 0, 7))).toBe("118");
    expect(base58Encode(bytesOf(0, 0, 0, 0, 0, 1))).toBe("111112");
  });
});

describe("base58Decode", () => {
  it("mirrors encode", () => {
    expect([...base58Decode("1")]).toEqual([0]);
    expect([...base58Decode("11")]).toEqual([0, 0]);
    expect([...base58Decode("2")]).toEqual([1]);
    expect([...base58Decode("5Q")]).toEqual([255]);
    expect([...base58Decode("118")]).toEqual([0, 0, 7]);
  });

  it("rejects the excluded glyphs and any non-alphabet character", () => {
    for (const bad of ["0", "O", "I", "l", "-12", "1 2", "1+2", "12.3", "_1"]) {
      expect(() => base58Decode(bad)).toThrow(Base58DecodeError);
    }
  });

  it("reports the offending index", () => {
    try {
      base58Decode("12O");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(Base58DecodeError);
      expect((err as Base58DecodeError).index).toBe(2);
    }
  });
});

describe("isBase58Text", () => {
  it("accepts alphabet text and rejects everything else", () => {
    expect(isBase58Text("")).toBe(true);
    expect(isBase58Text("4k9Tz2mPq")).toBe(true);
    expect(isBase58Text("0")).toBe(false);
    expect(isBase58Text("deadb0ef")).toBe(false);
    expect(isBase58Text("4k9Tz2mP-")).toBe(false);
  });
});

describe("fixed-width encode/decode", () => {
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

  it("zero-fills the high bytes when the value is small", () => {
    expect([...decodeFixedBase58("111111111", 6, 9)]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([...decodeFixedBase58("111111112", 6, 9)]).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it("refuses a value wider than the byte length", () => {
    // 58^2 - 1 = 3363 fits in two bytes; 3364 would need three
    const wide = base58Encode(bytesOf(0x0d, 0x24)).padStart(2, "1");
    expect(() => decodeFixedBase58(wide, 1, wide.length)).toThrow(RangeError);
    expect(() => encodeFixedBase58(bytesOf(255, 255, 255, 255, 255, 255, 255), 9)).toThrow(
      RangeError,
    );
  });

  it("refuses a text whose length is not the exact character width", () => {
    // an unpadded value: 3396 needs "1Un"-shaped text, but a 6-byte field is always 9 characters
    expect(() => decodeFixedBase58("2", 6, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("", 6, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("1111111111", 6, 9)).toThrow(RangeError); // 10 chars, one too many
    expect([...decodeFixedBase58("111111111", 6, 9)]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("rejects non-alphabet characters and non-positive widths", () => {
    expect(() => decodeFixedBase58("012345678", 6, 9)).toThrow(Base58DecodeError);
    expect(() => decodeFixedBase58("111111111", 0, 9)).toThrow(RangeError);
    expect(() => decodeFixedBase58("111111111", 6, 0)).toThrow(RangeError);
    expect(() => encodeFixedBase58(bytesOf(1), 0)).toThrow(RangeError);
  });
});
