/**
 * Behavioral tests for unified `install/app-plugins` package staging, per-package
 * `{ version, integrity }` delta upgrades, and `WeakRef` cross-generation fallback caches:
 *
 * - Given a release manifest with `library`, `plugin`, `asset`, and `web` packages, initial
 *   installation extracts all non-web packages under `<installDir>/app-plugins/` (never creating
 *   `<installDir>/packages/`), lists only `library` packages in `app-plugins/package.json`, and
 *   a subsequent single-library manifest bump downloads only that 1 package (`1.00x`) while
 *   preserving `mtimeMs` on every unchanged package.
 * - Given an already-installed Home, bumping `db` and `onboarding` in a new manifest fetches both
 *   updated bootstrap packages (never silently skipping them because `package.json` exists), while
 *   a host/runtime-only manifest bump refreshes `installed-manifest.json` with zero downloads.
 * - Given an installed V1 Home, staging V2 leaves live `app-plugins/` and `web-dist/` untouched
 *   before `change.write()`, `change.undo()` atomically restores all swapped packages, container
 *   `package.json`, `.web-install.json`, and `installed-manifest.json` while keeping retired
 *   packages intact, and an offline Retry promotes V2 with zero extra downloads and prunes retired
 *   packages only after commit.
 * - Given `bootAppDeps` + `createApp` + `liveNode`, swapping to a new generation via `reassemble()`
 *   serves the new generation, falls back weakly mid-swap, releases Generation-0 `ModuleTree`,
 *   `Auth`, `Http`, `TerminalManager`, and `SessionManager` under V8 garbage collection, and keeps
 *   `/api/hmr/*` write routes reachable (`200`, cross-origin `403`, legacy pair `200`) after a
 *   treeless generation commits and V8 collects the previous tree.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { describe, expect, it } from "vitest";
import type { ModuleTree } from "@prismshadow/penguin-core/kernel";
import { liveNode } from "../src/hmr/live-node.js";
import { packageTarballUrl } from "../src/install/fetch.js";
import { prepareManifestInstall } from "../src/install/run.js";

const TARGET = `${process.platform}-${process.arch}`;
const RUNTIME_PKG = `@prismshadow/penguin-runtime-node-${TARGET}`;
const HOST_PKG = "@prismshadow/penguin-server";
const DB_PKG = "@prismshadow/penguin-library-db";
const SETTING_PKG = "@prismshadow/penguin-library-setting";
const EXTRA_LIB_PKG = "@prismshadow/penguin-library-extra";
const ONBOARDING_PKG = "@penguinharness/onboarding";
const ASSET_PKG = "@penguinharness/sample-asset";
const RETIRED_SCOPED_ASSET_PKG = "@retired-scope/sample-asset";
const WEB_PKG = "@prismshadow/penguin-web";

interface SyntheticTarball {
  readonly role: "runtime" | "host" | "web" | "library" | "plugin" | "asset";
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  readonly bytes: Buffer;
}

function sha512Sri(bytes: Buffer): string {
  return `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}

async function makeTarball(
  workDir: string,
  role: SyntheticTarball["role"],
  name: string,
  version: string,
  files: Record<string, string>,
): Promise<SyntheticTarball> {
  const stage = await fsp.mkdtemp(path.join(workDir, "tgz-stage-"));
  const pkgRoot = path.join(stage, "package");
  try {
    await fsp.mkdir(pkgRoot, { recursive: true });
    for (const [rel, content] of Object.entries(files)) {
      const dest = path.join(pkgRoot, ...rel.split("/"));
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, content, "utf8");
    }
    const archivePath = path.join(stage, "out.tgz");
    await tar.c({ gzip: true, cwd: stage, file: archivePath, portable: true }, ["package"]);
    const bytes = await fsp.readFile(archivePath);
    return { role, name, version, integrity: sha512Sri(bytes), bytes };
  } finally {
    await fsp.rm(stage, { recursive: true, force: true });
  }
}

function onboardingFiles(version: string, marker: string): Record<string, string> {
  return {
    "package.json": JSON.stringify(
      {
        name: ONBOARDING_PKG,
        version,
        type: "module",
        exports: { "./runtime": "./dist/runtime.js" },
      },
      null,
      2,
    ),
    "dist/runtime.js": `export function createOnboardingRuntimePlugin(_ctrl, createRouter, parseManifest) {
      return {
        specifier: ${JSON.stringify(ONBOARDING_PKG)},
        modules: [{
          manifest: parseManifest({
            name: "OnboardingProbe",
            requires: {},
            provides: {},
            contributes: {},
            children: [],
          }),
          create() {
            const router = createRouter();
            return {
              api: {
                marker: ${JSON.stringify(marker)},
                retry: () => _ctrl.requestRetry(),
              },
              bind: { router },
            };
          },
        }],
        replaces: [],
      };
    }\n`,
  };
}

function dualGraphLibraryFiles(
  name: string,
  version: string,
  slimMarker: string,
): Record<string, string> {
  return {
    "package.json": JSON.stringify(
      {
        name,
        version,
        type: "module",
        main: "./dist/index.js",
        exports: {
          ".": "./dist/index.js",
          "./unshipped": "./dist/unshipped.js",
        },
        dependencies: { "@prismshadow/penguin-core": "workspace:*" },
      },
      null,
      2,
    ),
    "ifaces.json": JSON.stringify({
      ifaces: {},
      types: {},
      modules: {},
      plugin: { modules: [], replaces: [] },
    }),
    "dist/index.js": 'import "@prismshadow/unresolvable-external"; export default {};\n',
    "dist/unshipped.js": "export const unused = 1;\n",
    "dist/app-plugin.js": `export const marker = ${JSON.stringify(slimMarker)}; export default { modules: [] };\n`,
  };
}

async function writeManifestFile(
  filePath: string,
  version: string,
  pkgs: readonly SyntheticTarball[],
): Promise<string> {
  const doc = {
    schemaVersion: 1,
    version,
    target: TARGET,
    main: ONBOARDING_PKG,
    packages: pkgs.map((p) => ({
      role: p.role,
      name: p.name,
      version: p.version,
      integrity: p.integrity,
    })),
  };
  await fsp.writeFile(filePath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  return filePath;
}

describe("manifest installer unified staging, package delta, and WeakRef generation release", () => {
  it("stages library/plugin/asset under install/app-plugins and downloads only the 1 changed package on upgrade while preserving unchanged mtimeMs", async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-manifest-delta-"));
    try {
      const homeDir = path.join(work, "home");
      const installDir = path.join(homeDir, "install");
      const registry = "http://127.0.0.1:9999";

      const runtimeV1 = await makeTarball(work, "runtime", RUNTIME_PKG, "24.5.0", {
        "package.json": JSON.stringify({ name: RUNTIME_PKG, version: "24.5.0" }),
      });
      const hostV1 = await makeTarball(work, "host", HOST_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: HOST_PKG, version: "0.2.23" }),
      });
      const webV1 = await makeTarball(work, "web", WEB_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: WEB_PKG, version: "0.2.23" }),
        "dist/index.html": "<!doctype html><title>v1</title>",
      });
      const dbV1 = await makeTarball(
        work,
        "library",
        DB_PKG,
        "0.2.23",
        dualGraphLibraryFiles(DB_PKG, "0.2.23", "db-v1"),
      );
      const settingV1 = await makeTarball(
        work,
        "library",
        SETTING_PKG,
        "0.2.23",
        dualGraphLibraryFiles(SETTING_PKG, "0.2.23", "setting-v1"),
      );
      const onboardingV1 = await makeTarball(
        work,
        "plugin",
        ONBOARDING_PKG,
        "0.2.23",
        onboardingFiles("0.2.23", "onboarding-v1"),
      );
      const assetV1 = await makeTarball(work, "asset", ASSET_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: ASSET_PKG, version: "0.2.23" }),
        "payload.txt": "asset-v1",
      });

      const tarballs = new Map<string, Buffer>();
      const register = (...items: SyntheticTarball[]) => {
        for (const item of items) {
          tarballs.set(packageTarballUrl(registry, item), item.bytes);
        }
      };
      register(runtimeV1, hostV1, webV1, dbV1, settingV1, onboardingV1, assetV1);

      const requestedUrls: string[] = [];
      const fetchImpl: typeof fetch = async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);
        const bytes = tarballs.get(url);
        if (!bytes) return new Response("not found", { status: 404 });
        return new Response(bytes, {
          status: 200,
          headers: { "content-type": "application/gzip" },
        });
      };

      const v1Path = await writeManifestFile(path.join(work, "manifest-v1.json"), "0.2.23", [
        runtimeV1,
        hostV1,
        webV1,
        dbV1,
        settingV1,
        onboardingV1,
        assetV1,
      ]);

      const first = await prepareManifestInstall({
        manifestPath: v1Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(first.needsInstall).toBe(true);
      first.start(async (change) => {
        await change?.write();
        return true;
      });
      await first.completed;
      expect(first.getStatus().phase).toBe("ready");
      expect(requestedUrls).toHaveLength(5); // db, onboarding, web, setting, asset

      // Unified destFor(): zero install/packages directory, all non-web packages under app-plugins/,
      // and dual-graph library extracts slimmed to 3 files with penguinHostShared: true.
      expect(fs.existsSync(path.join(installDir, "packages"))).toBe(false);
      expect(fs.existsSync(path.join(installDir, ".web-pkg"))).toBe(false);
      const appPluginsDir = path.join(installDir, "app-plugins");
      for (const pkgName of [DB_PKG, SETTING_PKG, ONBOARDING_PKG, ASSET_PKG]) {
        expect(fs.existsSync(path.join(appPluginsDir, ...pkgName.split("/"), "package.json"))).toBe(
          true,
        );
      }
      const containerDeps = JSON.parse(
        fs.readFileSync(path.join(appPluginsDir, "package.json"), "utf8"),
      ) as { dependencies: Record<string, string> };
      expect(Object.keys(containerDeps.dependencies)).toEqual([DB_PKG, SETTING_PKG]);

      const slimSettingDir = path.join(appPluginsDir, ...SETTING_PKG.split("/"));
      const slimSettingPkg = JSON.parse(
        fs.readFileSync(path.join(slimSettingDir, "package.json"), "utf8"),
      ) as Record<string, unknown>;
      expect(slimSettingPkg.penguinHostShared).toBe(true);
      expect("dependencies" in slimSettingPkg).toBe(false);
      expect(fs.readdirSync(path.join(slimSettingDir, "dist"))).toEqual(["index.js"]);
      expect(fs.readFileSync(path.join(slimSettingDir, "dist", "index.js"), "utf8")).toContain(
        "setting-v1",
      );

      // Backdate mtimes on unchanged packages so any accidental rewrite is immediately visible.
      const fixedPast = new Date("2025-01-02T03:04:05.000Z");
      const unchangedPaths = [
        path.join(appPluginsDir, ...DB_PKG.split("/"), "package.json"),
        path.join(appPluginsDir, ...ONBOARDING_PKG.split("/"), "package.json"),
        path.join(appPluginsDir, ...ASSET_PKG.split("/"), "package.json"),
        path.join(installDir, "web-dist", "index.html"),
      ];
      for (const p of unchangedPaths) {
        await fsp.utimes(p, fixedPast, fixedPast);
      }
      const mtimesBefore = unchangedPaths.map((p) => fs.statSync(p).mtimeMs);

      // Upgrade ONLY setting to 0.2.24: strictly 1 download (1.00x delta), unchanged mtimes intact.
      const settingV2 = await makeTarball(
        work,
        "library",
        SETTING_PKG,
        "0.2.24",
        dualGraphLibraryFiles(SETTING_PKG, "0.2.24", "setting-v2"),
      );
      register(settingV2);
      const v2Path = await writeManifestFile(path.join(work, "manifest-v2.json"), "0.2.24", [
        runtimeV1,
        hostV1,
        webV1,
        dbV1,
        settingV2,
        onboardingV1,
        assetV1,
      ]);

      requestedUrls.length = 0;
      const second = await prepareManifestInstall({
        manifestPath: v2Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(second.needsInstall).toBe(true);
      second.start(async (change) => {
        await change?.write();
        return true;
      });
      await second.completed;
      expect(second.getStatus().phase).toBe("ready");
      expect(requestedUrls).toEqual([packageTarballUrl(registry, settingV2)]);
      expect(unchangedPaths.map((p) => fs.statSync(p).mtimeMs)).toEqual(mtimesBefore);
      expect(fs.readFileSync(path.join(slimSettingDir, "dist", "index.js"), "utf8")).toContain(
        "setting-v2",
      );
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  });

  it("fetches updated db and onboarding bootstrap packages on upgrade and fast-paths host-only manifest bumps with zero downloads", async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-manifest-bootstrap-delta-"));
    try {
      const homeDir = path.join(work, "home");
      const installDir = path.join(homeDir, "install");
      const registry = "http://127.0.0.1:9999";

      const runtimeV1 = await makeTarball(work, "runtime", RUNTIME_PKG, "24.5.0", {
        "package.json": JSON.stringify({ name: RUNTIME_PKG, version: "24.5.0" }),
      });
      const hostV1 = await makeTarball(work, "host", HOST_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: HOST_PKG, version: "0.2.23" }),
      });
      const hostV2 = await makeTarball(work, "host", HOST_PKG, "0.2.25", {
        "package.json": JSON.stringify({ name: HOST_PKG, version: "0.2.25" }),
      });
      const webV1 = await makeTarball(work, "web", WEB_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: WEB_PKG, version: "0.2.23" }),
        "dist/index.html": "<!doctype html><title>v1</title>",
      });
      const dbV1 = await makeTarball(
        work,
        "library",
        DB_PKG,
        "0.2.23",
        dualGraphLibraryFiles(DB_PKG, "0.2.23", "db-v1"),
      );
      const dbV2 = await makeTarball(
        work,
        "library",
        DB_PKG,
        "0.2.24",
        dualGraphLibraryFiles(DB_PKG, "0.2.24", "db-v2"),
      );
      const settingV1 = await makeTarball(
        work,
        "library",
        SETTING_PKG,
        "0.2.23",
        dualGraphLibraryFiles(SETTING_PKG, "0.2.23", "setting-v1"),
      );
      const onboardingV1 = await makeTarball(
        work,
        "plugin",
        ONBOARDING_PKG,
        "0.2.23",
        onboardingFiles("0.2.23", "onboarding-v1"),
      );
      const onboardingV2 = await makeTarball(
        work,
        "plugin",
        ONBOARDING_PKG,
        "0.2.24",
        onboardingFiles("0.2.24", "onboarding-v2"),
      );

      const tarballs = new Map<string, Buffer>();
      for (const item of [
        runtimeV1,
        hostV1,
        hostV2,
        webV1,
        dbV1,
        dbV2,
        settingV1,
        onboardingV1,
        onboardingV2,
      ]) {
        tarballs.set(packageTarballUrl(registry, item), item.bytes);
      }
      const requestedUrls: string[] = [];
      const fetchImpl: typeof fetch = async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);
        const bytes = tarballs.get(url);
        return bytes
          ? new Response(bytes, { status: 200 })
          : new Response("not found", { status: 404 });
      };

      const v1Path = await writeManifestFile(path.join(work, "v1.json"), "0.2.23", [
        runtimeV1,
        hostV1,
        webV1,
        dbV1,
        settingV1,
        onboardingV1,
      ]);
      const p1 = await prepareManifestInstall({
        manifestPath: v1Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      p1.start(async (change) => {
        await change?.write();
        return true;
      });
      await p1.completed;

      // Upgrade db + onboarding only: must NOT silently skip either bootstrap package!
      requestedUrls.length = 0;
      const v2Path = await writeManifestFile(path.join(work, "v2.json"), "0.2.24", [
        runtimeV1,
        hostV1,
        webV1,
        dbV2,
        settingV1,
        onboardingV2,
      ]);
      const p2 = await prepareManifestInstall({
        manifestPath: v2Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(p2.needsInstall).toBe(true);
      expect(requestedUrls).toEqual([
        packageTarballUrl(registry, dbV2),
        packageTarballUrl(registry, onboardingV2),
      ]);
      const loadedOnboarding = await p2.appPluginsOptions.onboardingPlugins![0]!.modules[0]!.create(
        { use: {}, contributions: {}, resources: {} as never, effect: () => {} },
        {},
      );
      expect((loadedOnboarding.api as { marker: string }).marker).toBe("onboarding-v2");
      p2.start(async (change) => {
        await change?.write();
        return true;
      });
      await p2.completed;
      expect(
        fs.readFileSync(
          path.join(installDir, "app-plugins", ...DB_PKG.split("/"), "dist", "index.js"),
          "utf8",
        ),
      ).toContain("db-v2");

      // Host-only bump (0.2.25): 0 downloads, needsInstall: false, marker updated to 0.2.25.
      requestedUrls.length = 0;
      const v3Path = await writeManifestFile(path.join(work, "v3.json"), "0.2.25", [
        runtimeV1,
        hostV2,
        webV1,
        dbV2,
        settingV1,
        onboardingV2,
      ]);
      const p3 = await prepareManifestInstall({
        manifestPath: v3Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(p3.needsInstall).toBe(false);
      expect(requestedUrls).toEqual([]);
      const marker = JSON.parse(
        fs.readFileSync(path.join(installDir, "installed-manifest.json"), "utf8"),
      ) as { version: string };
      expect(marker.version).toBe("0.2.25");
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  });

  it("keeps V1 live during staging, rolls back swapped packages and metadata on change.undo(), retries offline with zero downloads, and prunes retired packages after commit", async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-manifest-rollback-"));
    try {
      const homeDir = path.join(work, "home");
      const installDir = path.join(homeDir, "install");
      const appPluginsDir = path.join(installDir, "app-plugins");
      const webDistDir = path.join(installDir, "web-dist");
      const registry = "http://127.0.0.1:9999";

      const runtimeV1 = await makeTarball(work, "runtime", RUNTIME_PKG, "24.5.0", {
        "package.json": JSON.stringify({ name: RUNTIME_PKG, version: "24.5.0" }),
      });
      const hostV1 = await makeTarball(work, "host", HOST_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: HOST_PKG, version: "0.2.23" }),
      });
      const webV1 = await makeTarball(work, "web", WEB_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: WEB_PKG, version: "0.2.23" }),
        "dist/index.html": "<!doctype html><title>web-v1</title>",
      });
      const webV2 = await makeTarball(work, "web", WEB_PKG, "0.2.24", {
        "package.json": JSON.stringify({ name: WEB_PKG, version: "0.2.24" }),
        "dist/index.html": "<!doctype html><title>web-v2</title>",
      });
      const dbV1 = await makeTarball(
        work,
        "library",
        DB_PKG,
        "0.2.23",
        dualGraphLibraryFiles(DB_PKG, "0.2.23", "db-v1"),
      );
      const settingV1 = await makeTarball(
        work,
        "library",
        SETTING_PKG,
        "0.2.23",
        dualGraphLibraryFiles(SETTING_PKG, "0.2.23", "setting-v1"),
      );
      const settingV2 = await makeTarball(
        work,
        "library",
        SETTING_PKG,
        "0.2.24",
        dualGraphLibraryFiles(SETTING_PKG, "0.2.24", "setting-v2"),
      );
      const extraLibV1 = await makeTarball(
        work,
        "library",
        EXTRA_LIB_PKG,
        "0.2.23",
        dualGraphLibraryFiles(EXTRA_LIB_PKG, "0.2.23", "extra-v1"),
      );
      const onboardingV1 = await makeTarball(
        work,
        "plugin",
        ONBOARDING_PKG,
        "0.2.23",
        onboardingFiles("0.2.23", "onboarding-v1"),
      );
      const retiredAssetV1 = await makeTarball(work, "asset", RETIRED_SCOPED_ASSET_PKG, "0.2.23", {
        "package.json": JSON.stringify({ name: RETIRED_SCOPED_ASSET_PKG, version: "0.2.23" }),
        "payload.txt": "retired-asset-v1",
      });

      const tarballs = new Map<string, Buffer>();
      for (const item of [
        runtimeV1,
        hostV1,
        webV1,
        webV2,
        dbV1,
        settingV1,
        settingV2,
        extraLibV1,
        onboardingV1,
        retiredAssetV1,
      ]) {
        tarballs.set(packageTarballUrl(registry, item), item.bytes);
      }

      let offline = false;
      const requestedUrls: string[] = [];
      const fetchImpl: typeof fetch = async (input) => {
        if (offline) throw new Error("network offline");
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);
        const bytes = tarballs.get(url);
        return bytes
          ? new Response(bytes, { status: 200 })
          : new Response("not found", { status: 404 });
      };

      const v1Path = await writeManifestFile(path.join(work, "v1.json"), "0.2.23", [
        runtimeV1,
        hostV1,
        webV1,
        dbV1,
        settingV1,
        extraLibV1,
        onboardingV1,
        retiredAssetV1,
      ]);
      const p1 = await prepareManifestInstall({
        manifestPath: v1Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      p1.start(async (change) => {
        await change?.write();
        return true;
      });
      await p1.completed;
      expect(p1.getStatus().phase).toBe("ready");

      // V2 upgrades setting + web to 0.2.24 and retires extraLibV1 + retiredAssetV1.
      requestedUrls.length = 0;
      const v2Path = await writeManifestFile(path.join(work, "v2.json"), "0.2.24", [
        runtimeV1,
        hostV1,
        webV2,
        dbV1,
        settingV2,
        onboardingV1,
      ]);
      const p2 = await prepareManifestInstall({
        manifestPath: v2Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(p2.needsInstall).toBe(true);
      const onboardingCreated =
        await p2.appPluginsOptions.onboardingPlugins![0]!.modules[0]!.create(
          { use: {}, contributions: {}, resources: {} as never, effect: () => {} },
          {},
        );
      const onboardingApi = onboardingCreated.api as { retry: () => boolean };

      const settingIndexPath = path.join(
        appPluginsDir,
        ...SETTING_PKG.split("/"),
        "dist",
        "index.js",
      );
      const extraPkgPath = path.join(appPluginsDir, ...EXTRA_LIB_PKG.split("/"), "package.json");
      const retiredAssetPkgPath = path.join(
        appPluginsDir,
        ...RETIRED_SCOPED_ASSET_PKG.split("/"),
        "package.json",
      );
      const webIndexPath = path.join(webDistDir, "index.html");
      const containerPkgPath = path.join(appPluginsDir, "package.json");
      const markerPath = path.join(installDir, "installed-manifest.json");

      let attempt = 0;
      let sawPreWriteV1 = false;
      let sawMidWriteV2 = false;
      p2.start(async (change) => {
        attempt += 1;
        if (attempt === 1) {
          // Before change.write(), staging into .stage/incoming must leave V1 completely untouched.
          expect(fs.readFileSync(settingIndexPath, "utf8")).toContain("setting-v1");
          expect(fs.readFileSync(webIndexPath, "utf8")).toContain("<title>web-v1</title>");
          expect(
            Object.keys(
              (
                JSON.parse(fs.readFileSync(containerPkgPath, "utf8")) as {
                  dependencies: Record<string, string>;
                }
              ).dependencies,
            ),
          ).toEqual([DB_PKG, EXTRA_LIB_PKG, SETTING_PKG]);
          expect(
            (JSON.parse(fs.readFileSync(markerPath, "utf8")) as { version: string }).version,
          ).toBe("0.2.23");
          sawPreWriteV1 = true;

          await change?.write();
          expect(fs.readFileSync(settingIndexPath, "utf8")).toContain("setting-v2");
          expect(fs.readFileSync(webIndexPath, "utf8")).toContain("<title>web-v2</title>");
          sawMidWriteV2 = true;

          // Simulate PlatformModule boot failure during promotion: undo() must restore V1 atomically.
          await change?.undo();
          return false;
        }
        await change?.write();
        return true;
      });

      while (p2.getStatus().phase !== "error") {
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(sawPreWriteV1).toBe(true);
      expect(sawMidWriteV2).toBe(true);
      expect(p2.getStatus().failedAt).toBe("booting");
      expect(requestedUrls).toEqual([
        packageTarballUrl(registry, webV2),
        packageTarballUrl(registry, settingV2),
      ]);

      // After change.undo(), live V1 files, receipts, container dependencies, retired packages, and
      // installed-manifest.json must all match V1 cleanly.
      expect(fs.readFileSync(settingIndexPath, "utf8")).toContain("setting-v1");
      expect(fs.readFileSync(webIndexPath, "utf8")).toContain("<title>web-v1</title>");
      expect(fs.existsSync(extraPkgPath)).toBe(true);
      expect(fs.existsSync(retiredAssetPkgPath)).toBe(true);
      expect(
        Object.keys(
          (
            JSON.parse(fs.readFileSync(containerPkgPath, "utf8")) as {
              dependencies: Record<string, string>;
            }
          ).dependencies,
        ),
      ).toEqual([DB_PKG, EXTRA_LIB_PKG, SETTING_PKG]);
      expect((JSON.parse(fs.readFileSync(markerPath, "utf8")) as { version: string }).version).toBe(
        "0.2.23",
      );
      const verifyV1Intact = await prepareManifestInstall({
        manifestPath: v1Path,
        registry,
        homeDir,
        installDir,
        fetchImpl,
      });
      expect(verifyV1Intact.needsInstall).toBe(false);

      // Go offline and trigger Retry: staged .stage/incoming packages were preserved by undo(),
      // so V2 promotes with zero network hits and prunes retired directories + empty scope dir.
      offline = true;
      requestedUrls.length = 0;
      expect(onboardingApi.retry()).toBe(true);
      await p2.completed;
      expect(p2.getStatus().phase).toBe("ready");
      expect(requestedUrls).toEqual([]);
      expect(fs.readFileSync(settingIndexPath, "utf8")).toContain("setting-v2");
      expect(fs.readFileSync(webIndexPath, "utf8")).toContain("<title>web-v2</title>");
      expect(
        Object.keys(
          (
            JSON.parse(fs.readFileSync(containerPkgPath, "utf8")) as {
              dependencies: Record<string, string>;
            }
          ).dependencies,
        ),
      ).toEqual([DB_PKG, SETTING_PKG]);
      expect((JSON.parse(fs.readFileSync(markerPath, "utf8")) as { version: string }).version).toBe(
        "0.2.24",
      );
      expect(fs.existsSync(extraPkgPath)).toBe(false);
      expect(fs.existsSync(retiredAssetPkgPath)).toBe(false);
      expect(fs.existsSync(path.join(appPluginsDir, "@retired-scope"))).toBe(false);
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  });

  it(
    "falls back weakly mid-swap and releases Generation-0 ModuleTree, Auth, TerminalManager, and SessionManager under --expose-gc",
    { timeout: 60_000 },
    async () => {
      // 1. Mid-swap fallback behavior on liveNode.
      let active: { id: string } | null = { id: "gen0" };
      const fakeBoot = {
        get tree(): ModuleTree {
          if (active === null) throw new Error("mid-swap");
          const captured = active;
          return { api: () => captured } as unknown as ModuleTree;
        },
      };
      const node = liveNode<{ id: string }>(fakeBoot, "IdentityModule", "Auth");
      expect(node().id).toBe("gen0");
      const heldMidSwap = active;
      active = null;
      expect(node()).toBe(heldMidSwap);
      active = { id: "gen1" };
      expect(node().id).toBe("gen1");

      // 2. Real V8 --expose-gc verification over built bootAppDeps + createApp + liveNode + reassemble():
      //    after one in-place reassembly, Generation-0's ModuleTree, Auth, TerminalManager, and
      //    SessionManager must all be collected (0 stale strong retainers in app.ts / live-node.ts).
      const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-weakref-gc-"));
      try {
        const repoRoot = path.resolve(import.meta.dirname, "../../..");
        const probeScript = path.join(work, "gc-probe.mjs");
        const serverAppUrl = new URL("../src/app.ts", import.meta.url).href;
        const serverConfigUrl = new URL("../src/config.ts", import.meta.url).href;
        const serverPlatformUrl = new URL("../src/hmr/platform.ts", import.meta.url).href;
        const liveNodeUrl = new URL("../src/hmr/live-node.ts", import.meta.url).href;
        const hmrUrl = new URL("../../hmr/dist/index.js", import.meta.url).href;
        const tsxLoader = path.join(repoRoot, "node_modules", "tsx", "dist", "loader.mjs");

        await fsp.writeFile(
          probeScript,
          `
import path from "node:path";
import { HmrHost } from ${JSON.stringify(hmrUrl)};
import { bootAppDeps, createApp } from ${JSON.stringify(serverAppUrl)};
import { resolveServerConfig } from ${JSON.stringify(serverConfigUrl)};
import { packagedPlatform, PlatformIface, platformImpl } from ${JSON.stringify(serverPlatformUrl)};
import { liveNode } from ${JSON.stringify(liveNodeUrl)};

const root = ${JSON.stringify(path.join(work, "home"))};
let reassembleFn = null;
const host = new HmrHost(root, {
  ...packagedPlatform,
  iface: PlatformIface,
  impl: {
    create: (ctx, context, children) =>
      platformImpl.create(ctx, context, children, (r) => {
        reassembleFn = r;
      }),
  },
});
const config = {
  ...resolveServerConfig({ PENGUIN_HOME: root }),
  root,
  dbPath: ":memory:",
  webDist: path.join(root, "__no_web__"),
  seedAdminPassword: null,
  cliEntry: null,
};
const deps = await bootAppDeps(config, [], undefined, undefined, host);
const app = createApp(deps);
const authLive = liveNode(deps, "IdentityModule", "Auth");
// Touch authLive() before swap (as boot.ts seedAdmin() does), leaving createApp's other resolvers untouched!
await authLive().seedAdmin();

const refs = (() => {
  const tree0 = deps.tree;
  const auth0 = authLive();
  const terminals0 = tree0.api("TerminalModule", "terminals");
  const sessions0 = tree0.api("SessionRuntimeModule", "Sessions");
  const http0 = tree0.api("HttpCoreModule", "Http");
  return {
    tree: new WeakRef(tree0),
    auth: new WeakRef(auth0),
    terminals: new WeakRef(terminals0),
    sessions: new WeakRef(sessions0),
    http: new WeakRef(http0),
  };
})();

const ok = await reassembleFn();
if (!ok) throw new Error("reassemble failed");
// Exercise one anonymous request without hitting errors/settings/access resolvers.
await app.request("/api/version");

for (let i = 0; i < 6; i++) {
  global.gc();
  await new Promise((r) => setTimeout(r, 20));
}

const alive = Object.entries(refs)
  .filter(([, ref]) => ref.deref() !== undefined)
  .map(([k]) => k);

deps.hmr.dispose();
deps.channels.dispose();
deps.db.close();

// 3. Treeless generation + V8 GC: once business() becomes null and V8 collects the previous
//    ModuleTree and Http surface, /api/hmr/* write routes must remain reachable via legacyOwnOrigin.
let activeHttp = { ownOrigin: () => false };
let activeTree = {
  has: (m) => m === "HttpCoreModule",
  api: (m, a) => {
    if (m === "HttpCoreModule" && a === "Http" && activeHttp !== null) return activeHttp;
    throw new Error("missing " + m + "." + a);
  },
};
const treelessRoot = ${JSON.stringify(path.join(work, "treeless-home"))};
const treelessHost = new HmrHost(treelessRoot, {
  id: "treeless-probe",
  iface: PlatformIface,
  context: { motd: "probe" },
  impl: {
    create: async () => ({
      park: () => ({ motd: "probe" }),
      info: () => ({ impl: "treeless" }),
      log: () => {},
      http: async (req) =>
        new Response(JSON.stringify({ ok: true, path: new URL(req.url).pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      terminals: () => ({ handleIds: () => [] }),
      attachStream: () => {},
      business: () => activeTree,
      shutdown: async () => {},
      drained: () => undefined,
    }),
  },
});
const treelessDeps = await bootAppDeps(
  {
    ...resolveServerConfig({ PENGUIN_HOME: treelessRoot }),
    root: treelessRoot,
    dbPath: ":memory:",
    webDist: path.join(treelessRoot, "__no_web__"),
    seedAdminPassword: null,
    cliEntry: null,
  },
  [],
  undefined,
  undefined,
  treelessHost,
);
const treelessApp = createApp(treelessDeps);
const treelessRefs = (() => ({
  tree: new WeakRef(activeTree),
  http: new WeakRef(activeHttp),
}))();
activeTree = null;
activeHttp = null;

for (let i = 0; i < 6; i++) {
  global.gc();
  await new Promise((r) => setTimeout(r, 20));
}
const gen1Collected =
  treelessRefs.tree.deref() === undefined && treelessRefs.http.deref() === undefined;
let treeThrows = false;
try {
  void treelessDeps.tree;
} catch {
  treeThrows = true;
}

const sameOriginRes = await treelessApp.request("http://localhost/api/hmr/assets/probe", {
  method: "POST",
  headers: {
    host: "localhost",
    origin: "http://localhost",
    "content-type": "application/json",
  },
  body: JSON.stringify({ hashes: [] }),
});
const crossOriginRes = await treelessApp.request("http://localhost/api/hmr/assets/probe", {
  method: "POST",
  headers: {
    host: "localhost",
    origin: "http://evil.example",
    "content-type": "application/json",
  },
  body: JSON.stringify({ hashes: [] }),
});
const legacyPairRes = await treelessApp.request(
  "http://localhost/api/builtin-browser/extension/pair",
  {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "chrome-extension://dodgfhpcbmkjfcbgnoidablfgjjhhmgp",
      "content-type": "application/json",
    },
    body: "{}",
  },
);

treelessDeps.hmr.dispose();
treelessDeps.channels.dispose();
treelessDeps.db.close();

process.stdout.write(
  JSON.stringify({
    alive,
    treelessGc: {
      gen1Collected,
      treeThrows,
      sameOriginStatus: sameOriginRes.status,
      crossOriginStatus: crossOriginRes.status,
      legacyPairStatus: legacyPairRes.status,
    },
  }),
);
`,
          "utf8",
        );

        const raw = execFileSync(
          process.execPath,
          [
            "--expose-gc",
            "--disable-warning=ExperimentalWarning",
            "--import",
            tsxLoader,
            probeScript,
          ],
          { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        );
        const lastBrace = raw.lastIndexOf('{"alive":');
        expect(lastBrace).toBeGreaterThanOrEqual(0);
        const parsed = JSON.parse(raw.slice(lastBrace)) as {
          alive: string[];
          treelessGc: {
            gen1Collected: boolean;
            treeThrows: boolean;
            sameOriginStatus: number;
            crossOriginStatus: number;
            legacyPairStatus: number;
          };
        };
        expect(parsed.alive).toEqual([]);
        expect(parsed.treelessGc).toEqual({
          gen1Collected: true,
          treeThrows: true,
          sameOriginStatus: 200,
          crossOriginStatus: 403,
          legacyPairStatus: 200,
        });
      } finally {
        await fsp.rm(work, { recursive: true, force: true });
      }
    },
  );
});
