import { describe, expect, it } from "vitest";
import { Amr, assertValidAmrTag, hasConflictingSessionOrigins, isAmrTag } from "../src/amr.js";
import { resolveRequestAmr } from "../src/app-env.js";

describe("Amr", () => {
  it("interns identical small tag sets to the same frozen singleton regardless of order or duplicates", () => {
    expect(Amr.of("token")).toBe(Amr.TOKEN);
    expect(Amr.of("password")).toBe(Amr.PASSWORD);
    expect(Amr.of("desktop")).toBe(Amr.DESKTOP);
    expect(Amr.of("remote")).toBe(Amr.REMOTE);
    expect(Amr.of("human")).toBe(Amr.HUMAN);
    expect(Amr.TOKEN).toBeInstanceOf(Amr);

    const a = Amr.of("totp", "password", "totp");
    const b = Amr.of("password", "totp");
    const c = Amr.from(["password", "totp"]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a.values).toEqual(["password", "totp"]);
  });

  it("rejects non-arrays, sparse arrays, direct construction, invalid tags, and conflicting origins", () => {
    expect(() => Amr.from("token" as unknown as readonly string[])).toThrow(TypeError);
    expect(() => Amr.from(new Set(["token"]) as unknown as readonly string[])).toThrow(TypeError);
    expect(() => Amr.from(new Array<string>(1))).toThrow(/Invalid AMR identifier/);
    expect(() => new Amr(Symbol("fake"), ["token"])).toThrow(TypeError);

    expect(isAmrTag("password")).toBe(true);
    expect(isAmrTag("mfa.totp_1-a")).toBe(true);
    for (const bad of ["", "a\0b", "Password", "bad tag", "-leading", ".dot", "a,b"]) {
      expect(isAmrTag(bad)).toBe(false);
      expect(() => assertValidAmrTag(bad)).toThrow(/Invalid AMR identifier/);
      expect(() => Amr.of(bad)).toThrow(/Invalid AMR identifier/);
    }

    for (const conflict of [
      ["remote", "setup"],
      ["token", "desktop"],
      ["desktop", "setup"],
      ["token", "remote"],
    ]) {
      expect(hasConflictingSessionOrigins(conflict)).toBe(true);
      expect(() => Amr.from(conflict)).toThrow(/Conflicting session origin/);
    }
    expect(hasConflictingSessionOrigins(["remote", "remote"])).toBe(false);
    expect(hasConflictingSessionOrigins(["password", "totp"])).toBe(false);
    expect(hasConflictingSessionOrigins(["desktop", "totp"])).toBe(false);
  });

  it("deeply freezes the class, prototype, instances, and value arrays without freezing caller input", () => {
    const caller = ["password", "totp"];
    const amr = Amr.from(caller);
    expect(Object.isFrozen(caller)).toBe(false);
    expect(Object.isFrozen(Amr)).toBe(true);
    expect(Object.isFrozen(Amr.prototype)).toBe(true);
    expect(Object.isFrozen(amr)).toBe(true);
    expect(Object.isFrozen(amr.values)).toBe(true);
    expect(() => {
      (amr.values as string[]).push("extra");
    }).toThrow(TypeError);
  });

  it("evaluates predicates, skips interning oversized sets, and resolves request AMR", () => {
    expect(Amr.of().isHuman).toBe(false);
    expect(Amr.TOKEN.isToken).toBe(true);
    expect(Amr.TOKEN.isHuman).toBe(false);
    expect(Amr.DESKTOP.isDesktop).toBe(true);
    expect(Amr.DESKTOP.isHuman).toBe(true);
    expect(Amr.of("setup").isSetup).toBe(true);
    expect(Amr.REMOTE.isRemote).toBe(true);
    expect(Amr.of("password", "totp").has("totp")).toBe(true);

    const many = Array.from({ length: 9 }, (_, i) => `mfa-${i}`);
    expect(Amr.from(many)).not.toBe(Amr.from(many));
    expect(Object.isFrozen(Amr.from(many))).toBe(true);

    expect(resolveRequestAmr({})).toBeNull();
    expect(resolveRequestAmr({ amr: Amr.of() })).toBeNull();
    expect(resolveRequestAmr({ amr: Amr.TOKEN })).toBe(Amr.TOKEN);
    expect(
      resolveRequestAmr({ authContext: { principalId: "u1", isAdmin: true, amr: ["token"] } }),
    ).toBe(Amr.TOKEN);
    expect(
      resolveRequestAmr({
        authContext: { principalId: "u1", isAdmin: true, amr: ["remote", "setup"] },
      }),
    ).toBeNull();
  });
});
