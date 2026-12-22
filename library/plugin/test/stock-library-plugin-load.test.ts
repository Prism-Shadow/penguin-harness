/**
 * Verifies end-to-end loading of an unchanged stock `npm pack` library exposing `./plugin`, and
 * verifies entry-point consistency between `vetPluginDirectory`, `libraryParts`, and `loader.ts`:
 * - `installPackageTarballToDirectory(..., { admissionMode: "plugin-entry" })` admits the stock
 *   tarball while preserving `main: "./dist/index.js"` and `dependencies`.
 * - `loadPluginSpecifiers(..., { strict: true })` on a trusted flat `app-plugins/` base resolves
 *   `exports["./plugin"]` and loads the Setting plugin modules.
 * - Ordinary `installPackageTarballToDirectory` (default `"package"` mode used by direct install)
 *   still refuses the exact same stock tarball.
 * - For an ordinary non-flat plugin package declaring both `"."` and `"./plugin"`, `vet.ts`,
 *   `kinds.ts`, and `loader.ts` all inspect and execute the root entry `"."` (never `"./plugin"`).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { libraryParts } from "@prismshadow/penguin-core";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { installPackageTarballToDirectory } from "@prismshadow/penguin-library-bootstrap/tarball";
import { buildLibraryPlugin, libraryPluginPackages } from "../../../scripts/lib/app-plugins.mjs";
import { loadPluginSpecifiers } from "../src/loader.js";
import { bindPluginPlatformPorts, type PluginPlatformPorts } from "../src/ports.js";
import { vetPluginDirectory } from "../src/vet.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SETTING_NAME = "@prismshadow/penguin-library-setting";

function minimalIfaces(moduleName: string): string {
  return JSON.stringify({
    ifaces: {},
    types: {},
    modules: {
      [moduleName]: {
        name: moduleName,
        requires: {},
        provides: {},
        contributes: {},
        children: [],
      },
    },
    plugin: { modules: [moduleName], replaces: [] },
  });
}

function minimalModuleSource(moduleName: string): string {
  return (
    `class ${moduleName} {}\n` +
    `${moduleName}[Symbol.for("@prismshadow/penguin-core/kernel:meta")] = { name: ${JSON.stringify(moduleName)}, kind: "module" };\n` +
    `export default { modules: [${moduleName}] };\n`
  );
}

describe("stock npm pack library plugin admission and loader", () => {
  it("admits and loads stock npm pack Setting ./plugin via loadPluginSpecifiers while direct package admission refuses it", async () => {
    const setting = libraryPluginPackages(REPO_ROOT).find((pkg) => pkg.name === SETTING_NAME);
    expect(setting).toBeDefined();
    if (
      !fs.existsSync(path.join(setting!.dir, setting!.entry)) ||
      !fs.existsSync(path.join(setting!.dir, "ifaces.json"))
    ) {
      buildLibraryPlugin(setting!.dir, REPO_ROOT);
    }
    const serverIfacesPath = path.join(REPO_ROOT, "packages", "server", "src", "ifaces.json");
    const hostIfacesPath = fs.existsSync(serverIfacesPath)
      ? serverIfacesPath
      : path.join(setting!.dir, "ifaces.json");
    const hostIfaces = JSON.parse(await fsp.readFile(hostIfacesPath, "utf8")) as IfaceTable;
    bindPluginPlatformPorts({
      unpackedAssetsDir: (dir) => dir,
      platformIfaceTable: hostIfaces,
      isDevProfile: () => false,
    } satisfies PluginPlatformPorts);

    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-stock-plugin-load-"));
    try {
      const packOut = path.join(work, "pack");
      await fsp.mkdir(packOut, { recursive: true });
      const packedName = execFileSync("npm", ["pack", "--offline", "--pack-destination", packOut], {
        cwd: setting!.dir,
        encoding: "utf8",
      })
        .trim()
        .split(/\r?\n/)
        .at(-1)!;
      const tgz = path.join(packOut, packedName);

      // Ordinary direct package admission rejects the stock tarball.
      await expect(
        installPackageTarballToDirectory(tgz, path.join(work, "direct"), SETTING_NAME, {
          expectedVersion: setting!.version,
        }),
      ).rejects.toThrow(/needs npm to install: it depends on/);

      // Plugin-entry admission installs the unchanged tarball into a flat app-plugins directory.
      const appPluginsDir = path.join(work, "app-plugins");
      const settingDir = path.join(appPluginsDir, ...SETTING_NAME.split("/"));
      await fsp.mkdir(appPluginsDir, { recursive: true });
      await fsp.writeFile(
        path.join(appPluginsDir, "package.json"),
        JSON.stringify({ private: true, dependencies: { [SETTING_NAME]: setting!.version } }),
      );
      const installed = await installPackageTarballToDirectory(tgz, settingDir, SETTING_NAME, {
        expectedVersion: setting!.version,
        expectedTop: "package",
        symlinks: "preserve",
        requireGzip: true,
        admissionMode: "plugin-entry",
      });
      expect(installed.pluginEntry).toBe("dist/plugin.js");
      expect(installed.manifest.main).toBe("./dist/index.js");

      // The real plugin loader resolves exports["./plugin"] on flat app-plugins bases.
      const loaded = await loadPluginSpecifiers(
        [SETTING_NAME],
        [{ file: path.join(appPluginsDir, "package.json"), builtin: true, flat: true }],
        { strict: true },
      );
      expect([...loaded.failed.entries()]).toEqual([]);
      expect(loaded.loaded).toHaveLength(1);
      expect(loaded.loaded[0]!.specifier).toBe(SETTING_NAME);
      expect(loaded.loaded[0]!.file).toBe(path.join(settingDir, "dist", "plugin.js"));
      expect(loaded.loaded[0]!.modules.length).toBeGreaterThan(0);
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  });

  it("keeps vet.ts, kinds.ts, and loader.ts aligned on the root entry for third-party dual-entry packages", async () => {
    bindPluginPlatformPorts({
      unpackedAssetsDir: (dir) => dir,
      platformIfaceTable: { ifaces: {}, types: {} },
      isDevProfile: () => false,
    } satisfies PluginPlatformPorts);

    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-dual-entry-"));
    try {
      // Ordinary plugin prefix (`node_modules/<pkg>`), NOT a flat app-plugins root.
      const prefixDir = path.join(work, "plugins");
      const prefixManifest = path.join(prefixDir, "package.json");
      const dualName = "@example/dual-entry";
      const missingRootName = "@example/missing-root-dual";
      const dualDir = path.join(prefixDir, "node_modules", ...dualName.split("/"));
      const missingRootDir = path.join(prefixDir, "node_modules", ...missingRootName.split("/"));

      await fsp.mkdir(path.join(dualDir, "dist"), { recursive: true });
      await fsp.mkdir(path.join(missingRootDir, "dist"), { recursive: true });
      await fsp.writeFile(
        prefixManifest,
        JSON.stringify({
          private: true,
          dependencies: { [dualName]: "1.0.0", [missingRootName]: "1.0.0" },
        }),
      );

      // 1. Third-party package with valid "." and a different "./plugin" that throws if imported.
      await fsp.writeFile(
        path.join(dualDir, "package.json"),
        JSON.stringify({
          name: dualName,
          version: "1.0.0",
          type: "module",
          exports: {
            ".": { import: "./dist/index.js" },
            "./plugin": { import: "./dist/plugin.js" },
          },
        }),
      );
      await fsp.writeFile(path.join(dualDir, "ifaces.json"), minimalIfaces("DualRootMod"));
      await fsp.writeFile(
        path.join(dualDir, "dist", "index.js"),
        minimalModuleSource("DualRootMod"),
      );
      await fsp.writeFile(
        path.join(dualDir, "dist", "plugin.js"),
        'throw new Error("ordinary plugin must never execute ./plugin");\n',
      );

      expect(vetPluginDirectory(dualDir)).toEqual({ ok: true, library: false, modules: true });
      expect(libraryParts(dualDir).modules).toBe(true);
      const ordinaryLoaded = await loadPluginSpecifiers(
        [dualName],
        [{ file: prefixManifest, builtin: false }],
        { strict: true },
      );
      expect([...ordinaryLoaded.failed.entries()]).toEqual([]);
      expect(ordinaryLoaded.loaded).toHaveLength(1);
      expect(ordinaryLoaded.loaded[0]!.file).toBe(path.join(dualDir, "dist", "index.js"));
      expect(ordinaryLoaded.loaded[0]!.modules.map((m) => m.manifest.name)).toEqual([
        "DualRootMod",
      ]);

      // 2. Third-party package whose "." entry is missing while "./plugin" exists:
      //    vet.ts refuses, kinds.ts reports modules=false, and loader.ts refuses (no ./plugin fallback).
      await fsp.writeFile(
        path.join(missingRootDir, "package.json"),
        JSON.stringify({
          name: missingRootName,
          version: "1.0.0",
          type: "module",
          exports: {
            ".": { import: "./dist/missing.js" },
            "./plugin": { import: "./dist/plugin.js" },
          },
        }),
      );
      await fsp.writeFile(path.join(missingRootDir, "ifaces.json"), minimalIfaces("HiddenMod"));
      await fsp.writeFile(
        path.join(missingRootDir, "dist", "plugin.js"),
        minimalModuleSource("HiddenMod"),
      );

      expect(vetPluginDirectory(missingRootDir).ok).toBe(false);
      expect(libraryParts(missingRootDir).modules).toBe(false);
      const refusedMissingRoot = await loadPluginSpecifiers(
        [missingRootName],
        [{ file: prefixManifest, builtin: false }],
        { strict: true },
      );
      expect(refusedMissingRoot.loaded).toEqual([]);
      expect(refusedMissingRoot.failed.get(missingRootName)).toMatch(/does not exist/);

      // 3. Flat app-plugins base fails closed when declared "./plugin" is broken (no fallback to ".").
      const flatDir = path.join(work, "flat-app-plugins");
      const brokenPkgDir = path.join(flatDir, ...dualName.split("/"));
      await fsp.mkdir(path.join(brokenPkgDir, "dist"), { recursive: true });
      await fsp.writeFile(
        path.join(flatDir, "package.json"),
        JSON.stringify({ private: true, dependencies: { [dualName]: "1.0.0" } }),
      );
      await fsp.writeFile(
        path.join(brokenPkgDir, "package.json"),
        JSON.stringify({
          name: dualName,
          version: "1.0.0",
          type: "module",
          exports: {
            ".": { import: "./dist/index.js" },
            "./plugin": { import: "./dist/missing-plugin.js" },
          },
        }),
      );
      await fsp.writeFile(path.join(brokenPkgDir, "ifaces.json"), minimalIfaces("DualRootMod"));
      await fsp.writeFile(
        path.join(brokenPkgDir, "dist", "index.js"),
        minimalModuleSource("DualRootMod"),
      );
      const refusedBrokenFlat = await loadPluginSpecifiers(
        [dualName],
        [{ file: path.join(flatDir, "package.json"), builtin: true, flat: true }],
        { strict: true },
      );
      expect(refusedBrokenFlat.loaded).toEqual([]);
      expect(refusedBrokenFlat.failed.get(dualName)).toMatch(/invalid or missing plugin entry/);
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  });
});
