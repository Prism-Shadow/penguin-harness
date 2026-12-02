/**
 * Pure-JS tests for `@penguinharness/agent-state-gix`'s PRFC-0027 featured plugin contract:
 * - `ifaces.json` projects `byFeature: ["target"]` and every `TARGET_PACKAGES` entry.
 * - Evaluating each `when` expression against each supported host target selects exactly one
 *   backing package.
 * - `pack-target.mjs` stages a pure-native backing package carrying `keywords: ["internal",
 *   "target:<triple>"]`, `main: "./index.node"`, and zero runtime modules.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  createBuiltinPartitionEvaluator,
  evaluateFeatureExpr,
  parseFeatureExpr,
  readPluginTable,
  type HostEnvironment,
} from "@prismshadow/penguin-core";
import { hostTargetTriple, TARGET_PACKAGES } from "../src/binary.js";
const { stageTargetPackage, TARGET_SPECS } = (await import(
  pathToFileURL(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "pack-target.mjs"),
  ).href
)) as {
  stageTargetPackage: (opts: {
    target: string;
    binaryPath: string;
    outDir: string;
    pack?: boolean;
    version?: string;
  }) => { name: string; version: string; dir: string; tarball: string | null };
  TARGET_SPECS: Record<string, { name: string }>;
};

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpDirs: string[] = [];

afterAll(async () => {
  await Promise.all(tmpDirs.map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe("agent-state-gix PRFC-0027 featured plugin contract", () => {
  it("projects byFeature: ['target'] and all target backing packages into ifaces.json", async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(pluginRoot, "package.json"), "utf8")) as {
      version: string;
    };
    const table = readPluginTable(pluginRoot);
    expect(table).not.toBeNull();
    expect(table!.byFeature).toEqual(["target"]);
    const deps = table!.deps ?? [];
    expect(deps.length).toBe(Object.keys(TARGET_PACKAGES).length);
    for (const [triple, pkgName] of Object.entries(TARGET_PACKAGES)) {
      expect(deps).toContainEqual({
        package: pkgName,
        version: `=${pkg.version}`,
        when: `target:${triple}`,
      });
    }
  });

  it("matches exactly one backing package for every supported host environment", async () => {
    const table = readPluginTable(pluginRoot)!;
    const matrix: Array<{ env: HostEnvironment; expected: string }> = [
      {
        env: { platform: "linux", arch: "x64", libc: "gnu" },
        expected: "@penguinharness/agent-state-gix-linux-x64-gnu",
      },
      {
        env: { platform: "linux", arch: "arm64", libc: "gnu" },
        expected: "@penguinharness/agent-state-gix-linux-arm64-gnu",
      },
      {
        env: { platform: "linux", arch: "x64", libc: "musl" },
        expected: "@penguinharness/agent-state-gix-linux-x64-musl",
      },
      {
        env: { platform: "linux", arch: "arm64", libc: "musl" },
        expected: "@penguinharness/agent-state-gix-linux-arm64-musl",
      },
      {
        env: { platform: "darwin", arch: "arm64", libc: null },
        expected: "@penguinharness/agent-state-gix-darwin-arm64",
      },
      {
        env: { platform: "darwin", arch: "x64", libc: null },
        expected: "@penguinharness/agent-state-gix-darwin-x64",
      },
      {
        env: { platform: "win32", arch: "x64", libc: null },
        expected: "@penguinharness/agent-state-gix-win32-x64-msvc",
      },
      {
        env: { platform: "win32", arch: "arm64", libc: null },
        expected: "@penguinharness/agent-state-gix-win32-arm64-msvc",
      },
    ];

    for (const { env, expected } of matrix) {
      const part = createBuiltinPartitionEvaluator(env);
      const matched: string[] = [];
      for (const dep of table.deps ?? []) {
        const ok = await evaluateFeatureExpr(parseFeatureExpr(dep.when!), {
          enabledFeatures: new Set(),
          checkPartition: (ns, val) => part.checkPartition(ns, val),
        });
        if (ok) matched.push(dep.package);
      }
      expect(matched).toEqual([expected]);
    }
  });

  it("maps hostTargetTriple consistently with TARGET_PACKAGES", () => {
    expect(hostTargetTriple("darwin", "arm64")).toBe("aarch64-apple-darwin");
    expect(hostTargetTriple("darwin", "x64")).toBe("x86_64-apple-darwin");
    expect(hostTargetTriple("win32", "x64")).toBe("x86_64-pc-windows-msvc");
    expect(hostTargetTriple("win32", "arm64")).toBe("aarch64-pc-windows-msvc");
    expect(hostTargetTriple("linux", "x64", false)).toBe("x86_64-unknown-linux-gnu");
    expect(hostTargetTriple("linux", "x64", true)).toBe("x86_64-unknown-linux-musl");
    expect(hostTargetTriple("linux", "arm64", false)).toBe("aarch64-unknown-linux-gnu");
    expect(hostTargetTriple("linux", "arm64", true)).toBe("aarch64-unknown-linux-musl");
    expect(Object.keys(TARGET_SPECS).sort()).toEqual(Object.keys(TARGET_PACKAGES).sort());
  });

  it("pack-target stages a pure-native PRFC-0027 backing package", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gix-pack-target-"));
    tmpDirs.push(tmp);
    const fakeBin = path.join(tmp, "fake.node");
    await fs.writeFile(fakeBin, Buffer.from("fake-native-addon"));
    const outDir = path.join(tmp, "out");

    const staged = stageTargetPackage({
      target: "aarch64-apple-darwin",
      binaryPath: fakeBin,
      outDir,
      pack: false,
    });
    expect(staged.name).toBe("@penguinharness/agent-state-gix-darwin-arm64");
    const pkg = JSON.parse(await fs.readFile(path.join(staged.dir, "package.json"), "utf8"));
    expect(pkg.keywords).toEqual(["internal", "target:aarch64-apple-darwin"]);
    expect(pkg.main).toBe("./index.node");
    await expect(fs.access(path.join(staged.dir, "index.node"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(staged.dir, "ifaces.json"))).rejects.toThrow();
  });
});
