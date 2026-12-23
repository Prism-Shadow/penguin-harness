import { describe, expect, it } from "vitest";
import {
  SERVER_ID_CHARS,
  decodeServerId,
  encodeServerId,
  generateServerId,
  isValidServerIdText,
} from "../src/server-id.js";

describe("server-id", () => {
  it("round-trips boundary and generated 48-bit values as fixed 9-char Base58", () => {
    for (const n of [0, 1, 58, 0xffff_ffff_ffff, generateServerId()]) {
      const text = encodeServerId(n);
      expect(text).toHaveLength(SERVER_ID_CHARS);
      expect(decodeServerId(text)).toBe(n);
      expect(isValidServerIdText(text)).toBe(true);
    }
    expect(encodeServerId(0)).toBe("111111111");
  });

  it("rejects out-of-range numbers, wrong widths, bad characters, and 48-bit overflows", () => {
    for (const bad of [-1, 0x1_0000_0000_0000, 1.5, Number.NaN]) {
      expect(() => encodeServerId(bad)).toThrow(RangeError);
    }
    for (const bad of ["", "11111111", "1111111111", "000000000", "zzzzzzzzz"]) {
      expect(() => decodeServerId(bad)).toThrow();
      expect(isValidServerIdText(bad)).toBe(false);
    }
  });
});
