import { describe, expect, it } from "vitest";
import { encodeFixedBase58 } from "../src/base58.js";
import {
  decodeInstancePayload,
  encodeInstancePayload,
  extractServerId,
  formatInstanceId,
  generateInstanceId,
  INSTANCE_ID_CHARS,
  isLegacyInstanceId,
  isSelfRoutingInstanceId,
  isValidInstanceIdDate,
  parseInstanceId,
  tryDecodeInstancePayload,
} from "../src/instance-id.js";
import { SERVER_ID_MAX } from "../src/server-id.js";

const RANDOM_4B = new Uint8Array([0x12, 0x34, 0x56, 0x78]);

describe("instance payload (80-bit packing)", () => {
  it("round-trips the boundaries losslessly", () => {
    const edges: [number | bigint, number | bigint][] = [
      [0, 0],
      [0n, 0xffffffffn],
      [BigInt(SERVER_ID_MAX) - 1n, 0],
      [BigInt(SERVER_ID_MAX) - 1n, 0xffffffffn],
      [123456789, 987654321],
    ];
    for (const [serverId, random] of edges) {
      const suffix = encodeInstancePayload(serverId, random);
      expect(suffix.length).toBe(INSTANCE_ID_CHARS);
      const decoded = decodeInstancePayload(suffix);
      expect(decoded.serverId).toBe(Number(serverId));
      expect(decoded.random).toBe(Number(random));
    }
  });

  it("round-trips random pairs", () => {
    for (let i = 0; i < 200; i++) {
      const serverId = Math.floor(Math.random() * SERVER_ID_MAX);
      const random = Math.floor(Math.random() * 2 ** 32);
      expect(decodeInstancePayload(encodeInstancePayload(serverId, random))).toEqual({
        serverId,
        random,
      });
    }
  });

  it("pads both ends with '1'", () => {
    expect(encodeInstancePayload(0, 0)).toBe("11111111111111");
  });

  it("rejects out-of-range halves", () => {
    expect(() => encodeInstancePayload(SERVER_ID_MAX, 0)).toThrow(RangeError);
    expect(() => encodeInstancePayload(0, 2 ** 32)).toThrow(RangeError);
    expect(() => encodeInstancePayload(-1, 0)).toThrow(RangeError);
    expect(() => encodeInstancePayload(0, -1)).toThrow(RangeError);
  });

  it("answers null in the try form for junk", () => {
    expect(tryDecodeInstancePayload("11111111111111")).toEqual({ serverId: 0, random: 0 });
    expect(tryDecodeInstancePayload("deadbeef")).toBeNull();
    expect(tryDecodeInstancePayload("01111111111111")).toBeNull();
    expect(tryDecodeInstancePayload("1111111111111")).toBeNull(); // 13 chars
  });
});

describe("generateInstanceId", () => {
  it("writes the kind, the UTC date and a 14-char suffix", () => {
    const id = generateInstanceId(123456789, "session", {
      date: new Date("2026-12-01T03:04:05Z"),
      random: RANDOM_4B,
    });
    const parts = id.split("-");
    expect(parts[0]).toBe("session");
    expect(parts.slice(1, 4).join("-")).toBe("2026-12-01");
    expect(parts[4]).toHaveLength(INSTANCE_ID_CHARS);
    expect(extractServerId(id)).toBe(123456789);
  });

  it("formats dates in UTC, not the local zone", () => {
    // 2026-01-01T00:30Z is 2025-12-31 in zones behind UTC
    const id = generateInstanceId(1, "ticket", {
      date: new Date("2026-01-01T00:30:00Z"),
      random: RANDOM_4B,
    });
    expect(id).toContain("2026-01-01-");
  });

  it("keeps the whole payload in the suffix", () => {
    const id = generateInstanceId(SERVER_ID_MAX - 1, "page", {
      random: new Uint8Array([255, 255, 255, 255]),
    });
    const payload = decodeInstancePayload(id.split("-").pop()!);
    expect(payload.serverId).toBe(SERVER_ID_MAX - 1);
    expect(payload.random).toBe(0xffffffff);
  });

  it("rejects a bad kind or a wrong-length random", () => {
    expect(() => generateInstanceId(1, "Session", { random: RANDOM_4B })).toThrow(TypeError);
    expect(() => generateInstanceId(1, "1st", { random: RANDOM_4B })).toThrow(TypeError);
    expect(() => generateInstanceId(1, "sess-", { random: RANDOM_4B })).toThrow(TypeError);
    expect(() => generateInstanceId(1, "session", { random: new Uint8Array(3) })).toThrow(
      TypeError,
    );
  });
});

describe("formatInstanceId", () => {
  it("joins the parts and validates them", () => {
    const suffix = encodeInstancePayload(7, 8);
    expect(formatInstanceId("session", new Date("2026-12-01T00:00:00Z"), suffix)).toBe(
      `session-2026-12-01-${suffix}`,
    );
    expect(() => formatInstanceId("session", new Date("2026-12-01T00:00:00Z"), "deadbeef")).toThrow(
      TypeError,
    );
  });

  it("rejects a suffix whose value reaches 2^80 (MAJOR-6)", () => {
    // the value exactly 2^80, built from 11 bytes and padded into the 14-character width:
    // it fits the character width but not the payload, which is the whole point of the check
    const overflow = encodeFixedBase58(
      new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      INSTANCE_ID_CHARS,
    );
    expect(overflow).toHaveLength(INSTANCE_ID_CHARS);
    expect(() => formatInstanceId("session", new Date("2026-12-01T00:00:00Z"), overflow)).toThrow(
      TypeError,
    );
    // and the largest text of all: 58^14 - 1, far above 2^80 - 1
    expect(() =>
      formatInstanceId("session", new Date("2026-12-01T00:00:00Z"), "zzzzzzzzzzzzzz"),
    ).toThrow(TypeError);
  });

  it("keeps the boundary value 2^80 - 1 (ten 0xff bytes) decodable", () => {
    const boundary = encodeFixedBase58(new Uint8Array(10).fill(255), INSTANCE_ID_CHARS);
    expect(boundary).toHaveLength(INSTANCE_ID_CHARS);
    const payload = decodeInstancePayload(boundary);
    expect(payload.serverId).toBe(0xffffffffffff);
    expect(payload.random).toBe(0xffffffff);
    expect(formatInstanceId("session", new Date("2026-12-01T00:00:00Z"), boundary)).toBe(
      `session-2026-12-01-${boundary}`,
    );
  });

  it("rejects a UTC date that is not a real calendar day (MAJOR-6)", () => {
    const suffix = encodeInstancePayload(7, 8);
    // an invalid Date formats to 'NaN-NaN-NaN' — not a real calendar day
    expect(() => formatInstanceId("session", new Date("not a date"), suffix)).toThrow(TypeError);
    // a year beyond 9999 writes a five-digit year — the text is not a date the model can carry
    expect(() => formatInstanceId("session", new Date(Date.UTC(10000, 0, 1)), suffix)).toThrow(
      TypeError,
    );
    // Feb 30 never exists: the text form is rejected at parse time (see the parse tests below);
    // a Date cannot lie about Feb 30 because the constructor already rolled it over.
  });

  it("keeps the leap-day and century rules straight", () => {
    expect(isValidInstanceIdDate("2024-02-29")).toBe(true); // leap year
    expect(isValidInstanceIdDate("2000-02-29")).toBe(true); // century divisible by 400
    expect(isValidInstanceIdDate("1900-02-29")).toBe(false); // century not divisible by 400
    expect(isValidInstanceIdDate("2026-02-30")).toBe(false);
    expect(isValidInstanceIdDate("2026-13-01")).toBe(false);
    expect(isValidInstanceIdDate("2026-00-10")).toBe(false);
    expect(isValidInstanceIdDate("2026-04-31")).toBe(false);
    expect(isValidInstanceIdDate("2026-12-00")).toBe(false);
    expect(isValidInstanceIdDate("2026-1-01")).toBe(false); // not zero-padded
    expect(isValidInstanceIdDate("2026-12-01")).toBe(true);
    expect(isValidInstanceIdDate("0000-01-01")).toBe(true); // year 0000 is a real UTC day
  });
});

describe("parseInstanceId / isSelfRoutingInstanceId / isLegacyInstanceId", () => {
  it("parses its own output back, owner included", () => {
    const id = generateInstanceId(424242, "session", {
      date: new Date("2026-12-01T00:00:00Z"),
      random: RANDOM_4B,
    });
    const parsed = parseInstanceId(id);
    expect(parsed).not.toBeNull();
    expect(parsed!.kind).toBe("session");
    expect(parsed!.date).toBe("2026-12-01");
    expect(parsed!.serverId).toBe(424242);
    expect(parsed!.random).toBe(0x12345678);
    expect(parsed!.suffix).toHaveLength(INSTANCE_ID_CHARS);
    expect(isSelfRoutingInstanceId(id)).toBe(true);
    expect(isLegacyInstanceId(id)).toBe(false);
  });

  it("answers null for anything that is not the self-routing shape", () => {
    for (const text of [
      "",
      "session",
      "session-2026-12-01",
      "session-2026-12-01-",
      "DEADBEEF",
      "@srv/session/x",
    ]) {
      expect(parseInstanceId(text)).toBeNull();
    }
  });

  it("answers null for an impossible UTC date (MAJOR-6)", () => {
    const suffix = encodeInstancePayload(7, 8);
    expect(parseInstanceId(`session-2026-02-30-${suffix}`)).toBeNull();
    expect(parseInstanceId(`session-2025-02-29-${suffix}`)).toBeNull();
    expect(parseInstanceId(`session-99999-12-01-${suffix}`)).toBeNull();
    expect(isSelfRoutingInstanceId(`session-2026-02-30-${suffix}`)).toBe(false);
  });

  it("answers null for a suffix that overflows 2^80 (MAJOR-6)", () => {
    const overflow = encodeFixedBase58(
      new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      INSTANCE_ID_CHARS,
    );
    expect(parseInstanceId(`session-2026-12-01-zzzzzzzzzzzzzz`)).toBeNull();
    expect(parseInstanceId(`session-2026-12-01-${overflow}`)).toBeNull();
    expect(isSelfRoutingInstanceId(`session-2026-12-01-zzzzzzzzzzzzzz`)).toBe(false);
  });

  it("counts only the legacy 8-hex form as legacy, with a real calendar date", () => {
    expect(isLegacyInstanceId("session-2026-12-01-deadbeef")).toBe(true);
    expect(isLegacyInstanceId("session-2026-02-30-deadbeef")).toBe(false); // impossible date: broken, not legacy
    expect(isLegacyInstanceId("session-2026-12-01-deadbeef0")).toBe(false); // 9 hex chars: broken
    expect(isLegacyInstanceId("session-2026-12-01-zzzzzzzzzzzzzz")).toBe(false); // self-routing shape, overflowing value: broken
    expect(isLegacyInstanceId(generateInstanceId(1, "session", { random: RANDOM_4B }))).toBe(false);
    expect(isLegacyInstanceId("not-an-id")).toBe(false);
  });
});

describe("extractServerId", () => {
  it("recovers the owner from a full id and from a bare suffix", () => {
    const id = generateInstanceId(0xabcdef, "ticket", {
      date: new Date("2026-12-01T00:00:00Z"),
      random: RANDOM_4B,
    });
    expect(extractServerId(id)).toBe(0xabcdef);
    expect(extractServerId(id.split("-").pop()!)).toBe(0xabcdef);
    expect(extractServerId("11111111111111")).toBe(0);
  });

  it("answers null for a legacy id without throwing", () => {
    const legacy = "session-2026-12-01-deadbeef";
    expect(extractServerId(legacy)).toBeNull();
    expect(isLegacyInstanceId(legacy)).toBe(true);
    expect(isSelfRoutingInstanceId(legacy)).toBe(false);
  });

  it("answers null for slugs and garbage without throwing", () => {
    for (const text of [
      "",
      "coder",
      "agent/coder",
      "session-2026-13-99-deadbeef",
      "zzzzzzzzzzzzzz",
      "session-2026-12-01-01111111111111",
    ]) {
      expect(extractServerId(text)).toBeNull();
    }
    expect(extractServerId(undefined as unknown as string)).toBeNull();
  });
});
