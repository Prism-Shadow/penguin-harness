import { describe, expect, it } from "vitest";
import { DEFAULT_LIBRARIES, tscPayload } from "../src/payload.js";
import {
  buildNpmTypesIndexEntries,
  checkNodeTypesCompat,
  selectNodeTypesPair,
} from "../src/types-compat.js";

describe("library/runtime/typescript/tsc", () => {
  it("selects minimal tsc payload (package.json, lib/typescript.js, lib/lib.*.d.ts)", () => {
    const entries = tscPayload();
    const rels = entries.map((e) => e.rel);
    expect(rels).toContain("package.json");
    expect(rels).toContain("lib/typescript.js");
    for (const lib of DEFAULT_LIBRARIES) {
      expect(rels).toContain(`lib/${lib}`);
    }
    expect(rels.some((r) => r.includes("tsserver"))).toBe(false);
  });

  it("checks exact node.js <-> @types/node and undici <-> undici-types match (warning-only)", () => {
    expect(
      checkNodeTypesCompat({
        typesNodeVersion: "24.12.4",
        undiciTypesVersion: "7.16.0",
        undiciDepRange: "~7.16.0",
        runtime: { node: "24.12.0", undici: "7.16.0" },
      }),
    ).toEqual({ exact: true, warnings: [] });

    const minorDrift = checkNodeTypesCompat({
      typesNodeVersion: "24.19.4",
      undiciTypesVersion: "7.24.0",
      undiciDepRange: ">=7.24.0 <7.24.7",
      runtime: { node: "24.22.1", undici: "7.24.0" },
    });
    expect(minorDrift.exact).toBe(false);
    expect(minorDrift.warnings.map((w) => w.code)).toEqual(["node_minor_mismatch"]);

    const majorAndUndici = checkNodeTypesCompat({
      typesNodeVersion: "22.15.0",
      undiciTypesVersion: "6.21.0",
      undiciDepRange: "~7.16.0",
      runtime: { node: "24.12.0", undici: "7.16.0" },
    });
    expect(majorAndUndici.warnings.map((w) => w.code)).toEqual([
      "node_major_mismatch",
      "undici_mismatch",
      "undici_dep_mismatch",
    ]);
  });

  it("selects exact pair when available and warns cleanly when DT skipped a Node minor", () => {
    const tn = [
      { version: "24.12.4", tarball: "https://registry.npmjs.org/@types/node/-/node-24.12.4.tgz", integrity: "sha512-aaa", undiciDepRange: "~7.16.0" },
      { version: "24.19.4", tarball: "https://registry.npmjs.org/@types/node/-/node-24.19.4.tgz", integrity: "sha512-bbb", undiciDepRange: ">=7.24.0 <7.24.7" },
    ];
    const ut = [
      { version: "7.16.0", tarball: "https://registry.npmjs.org/undici-types/-/undici-types-7.16.0.tgz", integrity: "sha512-ccc" },
      { version: "7.24.0", tarball: "https://registry.npmjs.org/undici-types/-/undici-types-7.24.0.tgz", integrity: "sha512-ddd" },
    ];

    const exact = selectNodeTypesPair({
      runtime: { node: "24.12.0", undici: "7.16.0" },
      typesNodeVersions: tn,
      undiciTypesVersions: ut,
    });
    expect(exact?.exact).toBe(true);
    expect(exact?.typesNode.version).toBe("24.12.4");
    expect(exact?.undiciTypes.version).toBe("7.16.0");

    // Node 24.22.1 has no 24.22.x on DefinitelyTyped -> picks 24.19.4 + 7.24.0 with non-blocking warning
    const skipped = selectNodeTypesPair({
      runtime: { node: "24.22.1", undici: "7.24.0" },
      typesNodeVersions: tn,
      undiciTypesVersions: ut,
    });
    expect(skipped?.exact).toBe(false);
    expect(skipped?.typesNode.version).toBe("24.19.4");
    expect(skipped?.undiciTypes.version).toBe("7.24.0");
    expect(skipped?.warnings.map((w) => w.code)).toEqual(["node_minor_mismatch"]);
  });

  it("generates plugins-registry index entries directly from upstream npm packuments without repacking", () => {
    const entries = buildNpmTypesIndexEntries({
      minMajor: 24,
      latestPatchPerMinor: true,
      packument: {
        name: "@types/node",
        versions: {
          "22.10.0": { dist: { tarball: "https://registry.npmjs.org/22.tgz", integrity: "sha512-old" } },
          "24.12.1": { dependencies: { "undici-types": "~7.16.0" }, dist: { tarball: "https://registry.npmjs.org/1.tgz", integrity: "sha512-1" } },
          "24.12.4": { dependencies: { "undici-types": "~7.16.0" }, dist: { tarball: "https://registry.npmjs.org/4.tgz", integrity: "sha512-4" } },
        },
      },
    });
    expect(entries).toEqual([
      {
        name: "@types/node",
        version: "24.12.4",
        tarball: "https://registry.npmjs.org/4.tgz",
        integrity: "sha512-4",
        keywords: ["internal", "types"],
        undiciDepRange: "~7.16.0",
      },
    ]);
  });
});
