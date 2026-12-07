import { describe, expect, it } from "vitest";
import {
  formatCompatibility,
  isCompatibleWithPenguin,
  isValidCompatibilityRange,
  parsePackageJson,
  parsePenguinCompatibility,
} from "../src/index.js";
import { parsePluginIndex } from "../src/plugin/index-document.js";

describe("penguin.compatible.penguin range evaluation", () => {
  const ranges = [">v0.2.20,<v0.2.21", ">=v0.2.22-rc.1,<v0.2.24"];
  const compat = { penguin: ranges };

  it("matches exact boundaries and prereleases per SemVer 2.0.0 total order", () => {
    expect(isCompatibleWithPenguin(compat, "0.2.19")).toBe(false);
    expect(isCompatibleWithPenguin(compat, "0.2.20")).toBe(false);
    expect(isCompatibleWithPenguin(compat, "v0.2.21-rc.1")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "0.2.21")).toBe(false);
    expect(isCompatibleWithPenguin(compat, "0.2.22-alpha.1")).toBe(false);
    expect(isCompatibleWithPenguin(compat, "0.2.22-rc.1")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "v0.2.22-rc.2")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "0.2.22")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "0.2.23")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "0.2.24")).toBe(false);
    expect(isCompatibleWithPenguin(compat, "0.3.0")).toBe(false);
  });

  it("supports single range strings, || unions, exact versions, and wildcard", () => {
    expect(
      isCompatibleWithPenguin(
        { penguin: [">v0.2.20,<v0.2.21 || >=v0.2.22-rc.1,<v0.2.24"] },
        "0.2.22",
      ),
    ).toBe(true);
    expect(
      isCompatibleWithPenguin(
        { penguin: [">v0.2.20,<v0.2.21 || >=v0.2.22-rc.1,<v0.2.24"] },
        "0.2.21",
      ),
    ).toBe(false);
    expect(isCompatibleWithPenguin({ penguin: ["v0.2.20"] }, "0.2.20")).toBe(true);
    expect(isCompatibleWithPenguin({ penguin: ["=0.2.20"] }, "0.2.21")).toBe(false);
    expect(isCompatibleWithPenguin({ penguin: ["*"] }, "0.0.1")).toBe(true);
    expect(isCompatibleWithPenguin(undefined, "0.2.20")).toBe(true);
    expect(isCompatibleWithPenguin({}, "0.2.20")).toBe(true);
    expect(isCompatibleWithPenguin(compat, "dev-unparseable")).toBe(true);
  });

  it("validates syntax and formats ranges cleanly", () => {
    expect(isValidCompatibilityRange(">=v0.2.22-rc.1,<v0.2.24")).toBe(true);
    expect(isValidCompatibilityRange(">= v0.2.20 < v0.3.0")).toBe(true);
    expect(isValidCompatibilityRange("")).toBe(false);
    expect(isValidCompatibilityRange(">=not-a-ver")).toBe(false);
    expect(isValidCompatibilityRange(">v0.2.20,")).toBe(false);
    expect(formatCompatibility(compat)).toBe(">v0.2.20,<v0.2.21 || >=v0.2.22-rc.1,<v0.2.24");
    expect(formatCompatibility(undefined)).toBeNull();
  });

  it("parses package.json#penguin.compatible.penguin leniently with warnings on bad entries", () => {
    const okArray = parsePackageJson(
      {
        name: "@penguinharness/pet",
        version: "0.1.0",
        penguin: { compatible: { penguin: ranges } },
      },
      "package.json",
    );
    expect(okArray.warnings).toEqual([]);
    expect(okArray.manifest.compatible).toEqual({ penguin: ranges });

    const okSingle = parsePackageJson(
      {
        name: "@penguinharness/pet",
        version: "0.1.0",
        penguin: { compatible: { penguin: ">v0.2.20,<v0.2.21" } },
      },
      "package.json",
    );
    expect(okSingle.warnings).toEqual([]);
    expect(okSingle.manifest.compatible).toEqual({ penguin: [">v0.2.20,<v0.2.21"] });

    const partialBad = parsePackageJson(
      {
        name: "@penguinharness/pet",
        version: "0.1.0",
        penguin: { compatible: { penguin: [">=v0.2.20", "bad-range"] } },
      },
      "package.json",
    );
    expect(partialBad.manifest.compatible).toEqual({ penguin: [">=v0.2.20"] });
    expect(partialBad.warnings).toHaveLength(1);
    expect(partialBad.warnings[0]).toContain("penguin.compatible.penguin");

    const badBlock = parsePenguinCompatibility("not-an-object");
    expect(badBlock.compatible).toBeUndefined();
    expect(badBlock.warnings[0]).toContain("penguin.compatible");
  });

  it("validates and normalizes compatible.penguin in plugin index documents", () => {
    const base = {
      name: "@penguinharness/pet",
      version: "0.1.0",
      description: "Pet",
      authors: ["Prism Shadow"],
      license: "Apache-2.0",
    };

    const single = parsePluginIndex(
      [{ ...base, compatible: { penguin: ">v0.2.20,<v0.2.21" } }],
      "test",
    );
    expect(single[0]!.compatible).toEqual({ penguin: [">v0.2.20,<v0.2.21"] });

    const list = parsePluginIndex([{ ...base, compatible: { penguin: ranges } }], "test");
    expect(list[0]!.compatible).toEqual({ penguin: ranges });

    // Malformed display compatibility metadata must never discard or fail the index source.
    const partial = parsePluginIndex(
      [{ ...base, compatible: { penguin: [">=v0.2.20", "not-valid"] } }],
      "test",
    );
    expect(partial[0]!.compatible).toEqual({ penguin: [">=v0.2.20"] });

    const allBad = parsePluginIndex([{ ...base, compatible: "not-an-object" }], "test");
    expect(allBad[0]!.compatible).toBeUndefined();

    // Tolerate bare-string wire form preserved by older server HMR snapshots or remote proxies.
    const legacyWire = { penguin: ">=v0.3.0" } as unknown as { penguin?: string[] };
    expect(formatCompatibility(legacyWire)).toBe(">=v0.3.0");
    expect(isCompatibleWithPenguin(legacyWire, "0.2.22")).toBe(false);
    expect(isCompatibleWithPenguin(legacyWire, "0.3.1")).toBe(true);
  });
});
