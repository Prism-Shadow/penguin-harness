/**
 * End-to-end verification of the extracted settings platform plugin
 * (`@prismshadow/penguin-plugin-setting`):
 * - real plugin build from TS (`penguin-kit build` -> `ifaces.json`, `tsup` -> ESM `dist/index.js`)
 * - physical separation (settings repo SQL/code absent from compiled L1 platform bundle)
 * - staging under `platformPlugins` (not `dependencies`), keeping `discoverBuiltinPlugins` and
 *   `GET /api/contributions` free of required platform plugins
 * - clean install with zero projects in both minimal host (`bootMinimalHost`) and full host (`createTestApp`)
 * - actual staged detection, removal (fail-fast with no hidden fallback), and in-place replacement
 * - isolated proof: an external TS-compiled `UiPrefsRepo` replacement plugin with compiler-generated
 *   `ifaces.json`, loaded from disk, replacing `UiPrefsRepo` and serving real SQLite `web.db` reads
 *   in BOTH standalone L1 (including across an HMR upgrade) and the full host (`GET/PATCH /api/me/prefs`).
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { projectDir } from "@prismshadow/penguin-core";
import { discoverBuiltinPlugins } from "@prismshadow/penguin-library-plugin/loader";
import type { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import { bootMinimalHost } from "./minimal-host.js";
import {
  FULL_HOST_PLATFORM_PLUGINS,
  SETTING_PLATFORM_PLUGIN,
} from "../src/plugin/platform-plugins.js";
import { compilePushBundle, pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import {
  buildPlatformPlugin,
  platformPluginPackages,
  stagePlatformPlugins,
} from "../../../scripts/lib/platform-plugins.mjs";
import {
  TEST_ADMIN_PASSWORD,
  createTestApp,
  loginAdmin,
  makeTempRoot,
  removeTempRoot,
  testConfig,
  type TestApp,
} from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MINIMAL_PLATFORM_SRC = fileURLToPath(new URL("./minimal-host-platform.ts", import.meta.url));
const KIT_SCRIPT = path.join(REPO_ROOT, "scripts", "penguin-kit.mjs");
const TSUP_BIN = [
  path.join(REPO_ROOT, "packages", "server", "node_modules", ".bin", "tsup"),
  path.join(REPO_ROOT, "library", "setting", "node_modules", ".bin", "tsup"),
  path.join(REPO_ROOT, "node_modules", ".bin", "tsup"),
].find((candidate) => fs.existsSync(candidate))!;

/**
 * Compiles a real standalone TypeScript plugin package outside the host in `pluginDir` using the
 * repository's `penguin-kit build` (`ifaces.json`) and `tsup` (ESM `dist/index.js`).
 */
async function compileExternalTsPlugin(opts: {
  dir: string;
  name: string;
  sourceTs: string;
}): Promise<void> {
  await fsp.mkdir(path.join(opts.dir, "src"), { recursive: true });
  await fsp.writeFile(
    path.join(opts.dir, "package.json"),
    JSON.stringify(
      {
        name: opts.name,
        version: "0.1.0",
        type: "module",
        main: "./dist/index.js",
        files: ["dist/index.js", "ifaces.json"],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  await fsp.writeFile(
    path.join(opts.dir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
          noEmit: true,
          baseUrl: ".",
          paths: {
            "@prismshadow/penguin-core/kernel": [
              path.join(REPO_ROOT, "packages", "core", "src", "kernel", "index.ts"),
            ],
            "@prismshadow/penguin-library-db": [
              path.join(REPO_ROOT, "library", "db", "src", "index.ts"),
            ],
            "@prismshadow/penguin-library-setting": [
              path.join(REPO_ROOT, "library", "setting", "src", "index.ts"),
            ],
          },
        },
        include: ["src/**/*.ts"],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  await fsp.writeFile(
    path.join(opts.dir, "tsup.config.mjs"),
    `export default {
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "node24",
  platform: "node",
  outDir: "dist",
  clean: true,
  noExternal: [/.*/],
  esbuildOptions(o) {
    o.alias = {
      "@prismshadow/penguin-core/kernel": ${JSON.stringify(path.join(REPO_ROOT, "packages", "core", "src", "kernel", "index.ts"))},
      "@prismshadow/penguin-library-db": ${JSON.stringify(path.join(REPO_ROOT, "library", "db", "src", "index.ts"))},
      "@prismshadow/penguin-library-setting": ${JSON.stringify(path.join(REPO_ROOT, "library", "setting", "src", "index.ts"))},
    };
  },
};
`,
    "utf8",
  );
  await fsp.writeFile(path.join(opts.dir, "src", "index.ts"), opts.sourceTs, "utf8");

  const kit = spawnSync(
    process.execPath,
    [KIT_SCRIPT, "build", "--project", "tsconfig.json", "--sources", "src", "--out", "ifaces.json"],
    { cwd: opts.dir, encoding: "utf8" },
  );
  if (kit.status !== 0) {
    throw new Error(
      `penguin-kit build failed for ${opts.name}:\n${kit.error ?? ""}\n${kit.stdout}\n${kit.stderr}`,
    );
  }

  const bundle = spawnSync(TSUP_BIN, ["--config", "tsup.config.mjs"], {
    cwd: opts.dir,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (bundle.status !== 0) {
    throw new Error(
      `tsup build failed for ${opts.name}:\n${bundle.error ?? ""}\n${bundle.stdout}\n${bundle.stderr}`,
    );
  }
}

function gzipUpgrade(platformCode: string): Buffer {
  return zlib.gzipSync(
    Buffer.from(
      JSON.stringify({
        platform: platformCode,
        cli: "export async function cli() { return 0; }\n",
        web: { files: { "index.html": Buffer.from("<html>l1</html>").toString("base64") } },
      }),
    ),
  );
}

function l1Config(root: string) {
  return {
    ...testConfig(root),
    port: 0,
    dbPath: path.join(root, "web.db"),
    seedAdminPassword: TEST_ADMIN_PASSWORD,
  };
}

/** Source of an external TS-compiled `UiPrefsRepo` replacement that reads/writes real `web.db`. */
function externalUiPrefsReplacementTs(marker: string): string {
  return `import { Component, Use, type Plugin } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { UiPrefsStore } from "@prismshadow/penguin-library-setting";

@Component()
export class UiPrefsRepo implements UiPrefsStore {
  @Use() private readonly db!: Db;

  get(userId: string): string | null {
    const row = this.db
      .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
      .get(userId) as { prefs_json?: string } | undefined;
    if (!row || typeof row.prefs_json !== "string") {
      return JSON.stringify({ replacedBy: ${JSON.stringify(marker)} });
    }
    try {
      const parsed = JSON.parse(row.prefs_json) as Record<string, unknown>;
      return JSON.stringify({ ...parsed, replacedBy: ${JSON.stringify(marker)} });
    } catch {
      return row.prefs_json;
    }
  }

  set(userId: string, prefsJson: string): void {
    this.db
      .prepare(
        \`INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?)
         ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json\`,
      )
      .run(userId, prefsJson);
  }
}

export default { replaces: [UiPrefsRepo] } satisfies Plugin;
`;
}

/** Source of a modified staged `@prismshadow/penguin-plugin-setting` package for swap tests. */
function replacementPlatformSettingsPluginTs(sentinelMaxMb: number, marker: string): string {
  return `import { Component, Module, Use, type Plugin } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";

@Component()
export class ServerSettingsRepo implements Settings {
  @Use() private readonly db!: Db;
  private readonly listeners = new Set<(key: string) => void>();

  get(key: string): string | null {
    if (key === "staged_sentinel") return ${JSON.stringify(marker)};
    const row = this.db
      .prepare("SELECT value FROM server_settings WHERE key = ?")
      .get(key) as { value?: string } | undefined;
    return row && typeof row.value === "string" ? row.value : null;
  }
  set(key: string, value: string): void {
    this.db
      .prepare(
        \`INSERT INTO server_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value\`,
      )
      .run(key, value);
    for (const listener of this.listeners) listener(key);
  }
  getProxyForApp(): boolean { return false; }
  setProxyForApp(_value: boolean): void {}
  getProxyForAgent(): boolean { return false; }
  setProxyForAgent(_value: boolean): void {}
  getProxyUrl(): string | null { return null; }
  setProxyUrl(_value: string | null): void {}
  getAttachmentMaxMb(): number { return ${sentinelMaxMb}; }
  setAttachmentMaxMb(_value: number): void {}
  getAttachmentTotalMb(): number { return ${sentinelMaxMb * 10}; }
  setAttachmentTotalMb(_value: number): void {}
  getAttachmentLimitsMb(): { attachmentMaxMb: number; attachmentTotalMb: number } {
    return { attachmentMaxMb: ${sentinelMaxMb}, attachmentTotalMb: ${sentinelMaxMb * 10} };
  }
  getCompanyMode(): boolean { return false; }
  setCompanyMode(_value: boolean): void {}
  getBrowserExtensionsEnabled(): boolean { return true; }
  setBrowserExtensionsEnabled(_value: boolean): void {}
  getAgentApiEnabled(): boolean { return true; }
  setAgentApiEnabled(_value: boolean): void {}
  watch(listener: (key: string) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}

@Component()
export class UiPrefsRepo implements UiPrefsStore {
  @Use() private readonly db!: Db;

  get(userId: string): string | null {
    const row = this.db
      .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
      .get(userId) as { prefs_json?: string } | undefined;
    return row && typeof row.prefs_json === "string"
      ? row.prefs_json
      : JSON.stringify({ stagedMarker: ${JSON.stringify(marker)} });
  }
  set(userId: string, prefsJson: string): void {
    this.db
      .prepare(
        \`INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?)
         ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json\`,
      )
      .run(userId, prefsJson);
  }
}

@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

export default { modules: [SettingsModule] } satisfies Plugin;
`;
}

describe("settings platform plugin extraction", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;
  let l1Handle: Awaited<ReturnType<typeof bootMinimalHost>> | null = null;

  const trackDir = (dir: string): string => {
    dirsToClean.push(dir);
    return dir;
  };

  afterEach(async () => {
    if (l1Handle !== null) {
      await l1Handle.close();
      l1Handle = null;
    }
    if (appHandle !== null) {
      await appHandle.cleanup();
      appHandle = null;
    }
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop()!;
      await removeTempRoot(dir);
    }
  });

  it("generates real plugin metadata/ESM, stages under platformPlugins, excludes from optional discovery, and keeps repo code out of the L1 bundle", async () => {
    const discovered = platformPluginPackages(REPO_ROOT);
    const settingPkg = discovered.find((p) => p.name === SETTING_PLATFORM_PLUGIN);
    expect(settingPkg).toBeDefined();

    const scratchDir = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-set-build-")));
    const stagedPrefix = path.join(scratchDir, "staged-prefix");
    await fsp.mkdir(stagedPrefix, { recursive: true });
    const stagedMap = await stagePlatformPlugins(stagedPrefix, [settingPkg!]);
    expect(stagedMap[SETTING_PLATFORM_PLUGIN]).toBe(settingPkg!.version);

    // Prefix manifest mirrors scripts/stage-dev-plugins.mjs & scripts/build-plugins.mjs:
    // platformPlugins is separate from dependencies (optional user plugins).
    await fsp.writeFile(
      path.join(stagedPrefix, "package.json"),
      JSON.stringify({
        name: "@prismshadow/penguin-builtin-plugins",
        private: true,
        dependencies: {},
        platformPlugins: stagedMap,
      }) + "\n",
      "utf8",
    );

    const stagedPluginDir = path.join(
      stagedPrefix,
      "node_modules",
      ...SETTING_PLATFORM_PLUGIN.split("/"),
    );
    const ifaces = JSON.parse(
      await fsp.readFile(path.join(stagedPluginDir, "ifaces.json"), "utf8"),
    );
    expect(ifaces.plugin).toEqual({ modules: ["SettingsModule"], replaces: [] });
    expect(Object.keys(ifaces.modules).sort()).toEqual([
      "ServerSettingsRepo",
      "SettingsModule",
      "UiPrefsRepo",
    ]);
    expect(ifaces.ifaces["@prismshadow/penguin-library-db#Db"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#Settings"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#UiPrefsStore"]).toBeDefined();
    expect(fs.existsSync(path.join(stagedPluginDir, "dist", "index.js"))).toBe(true);

    // Optional user plugin discovery must NOT treat required platform plugins as user-installable.
    const optionalBuiltins = await discoverBuiltinPlugins([
      { file: path.join(stagedPrefix, "package.json"), builtin: true },
    ]);
    expect(optionalBuiltins).not.toContain(SETTING_PLATFORM_PLUGIN);

    // Physical separation: compiling the minimal host platform bundle must NOT inline
    // ServerSettingsRepo / UiPrefsRepo SQL implementations into the host bundle.
    const bundleOut = path.join(scratchDir, "minimal-host-platform.mjs");
    await compilePushBundle(pushBundleOptions(MINIMAL_PLATFORM_SRC, bundleOut));
    const compiledBundle = await fsp.readFile(bundleOut, "utf8");
    expect(compiledBundle).not.toContain("SELECT prefs_json FROM ui_prefs");
    expect(compiledBundle).not.toContain("SELECT value FROM server_settings");
  });

  it("boots cleanly with zero projects in both standalone L1 and full host, serving real web.db without polluting /api/contributions", async () => {
    const l1Root = trackDir(await makeTempRoot());
    l1Handle = await bootMinimalHost(l1Config(l1Root));
    const l1Tree = (await l1Handle.control.current()).api.business();
    const l1Settings = l1Tree.api<Settings>("SettingsModule", "Settings");
    const l1Prefs = l1Tree.api<UiPrefsStore>("SettingsModule", "UiPrefsStore");
    expect(l1Tree.api<Settings>("ServerSettingsRepo", "Settings")).toBe(l1Settings);
    expect(l1Tree.api<UiPrefsStore>("UiPrefsRepo", "UiPrefsStore")).toBe(l1Prefs);

    l1Settings.set("clean_install_key", "from-l1");
    l1Prefs.set("admin", JSON.stringify({ sidebar: "open" }));
    expect(l1Settings.get("clean_install_key")).toBe("from-l1");
    expect(l1Prefs.get("admin")).toBe(JSON.stringify({ sidebar: "open" }));

    const directDb = new DatabaseSync(path.join(l1Root, "web.db"), { readOnly: true });
    try {
      const settingRow = directDb
        .prepare("SELECT value FROM server_settings WHERE key = ?")
        .get("clean_install_key") as { value: string };
      const prefsRow = directDb
        .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
        .get("admin") as { prefs_json: string };
      expect(settingRow.value).toBe("from-l1");
      expect(prefsRow.prefs_json).toBe(JSON.stringify({ sidebar: "open" }));
    } finally {
      directDb.close();
    }
    await l1Handle.close();
    l1Handle = null;

    // Full host with zero projects (durable web.db on disk).
    appHandle = await createTestApp({ durableDatabase: true });
    const admin = await loginAdmin(appHandle.app);

    const contribRes = await appHandle.app.request("/api/contributions", {
      headers: { cookie: admin.cookie },
    });
    expect(contribRes.status).toBe(200);
    const contribBody = (await contribRes.json()) as { modules: unknown[] };
    expect(contribBody.modules).toEqual([]);

    const putPrefsRes = await appHandle.app.request("/api/me/prefs", {
      method: "PUT",
      headers: { cookie: admin.cookie, "content-type": "application/json" },
      body: JSON.stringify({ theme: "dark" }),
    });
    expect(putPrefsRes.status).toBe(200);

    const getPrefsRes = await appHandle.app.request("/api/me/prefs", {
      headers: { cookie: admin.cookie },
    });
    expect(getPrefsRes.status).toBe(200);
    expect((await getPrefsRes.json()) as { prefs: Record<string, unknown> }).toEqual({
      prefs: { theme: "dark" },
    });

    const settingsRes = await appHandle.app.request("/api/admin/settings", {
      headers: { cookie: admin.cookie },
    });
    expect(settingsRes.status).toBe(200);
  });

  it("supports staged detection, fail-fast removal, and staged in-place replacement in both standalone L1 and full host", async () => {
    const workDir = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-set-stage-")));
    const allPackages = platformPluginPackages(REPO_ROOT);
    const settingPkg = allPackages.find((p) => p.name === SETTING_PLATFORM_PLUGIN)!;

    // 0. Standalone L1 requires only Settings (independent of full-host-only platform plugins).
    const l1OnlyPrefix = path.join(workDir, "prefix-l1-only");
    await fsp.mkdir(l1OnlyPrefix, { recursive: true });
    const l1StagedMap = await stagePlatformPlugins(l1OnlyPrefix, [settingPkg]);
    await fsp.writeFile(
      path.join(l1OnlyPrefix, "package.json"),
      JSON.stringify({ private: true, dependencies: {}, platformPlugins: l1StagedMap }) + "\n",
      "utf8",
    );
    const l1OnlyRoot = trackDir(await makeTempRoot());
    l1Handle = await bootMinimalHost(l1Config(l1OnlyRoot), {
      platformPluginsPrefix: { dir: l1OnlyPrefix, isolated: true },
    });
    expect(
      (await l1Handle.control.current()).api
        .business()
        .api<Settings>("SettingsModule", "Settings")
        .getAttachmentMaxMb(),
    ).toBeGreaterThan(0);
    await l1Handle.close();
    l1Handle = null;

    // Shared isolated prefix staging all required full-host platform packages.
    const isolatedPrefix = path.join(workDir, "prefix");
    await fsp.mkdir(isolatedPrefix, { recursive: true });
    const fullHostPkgs = allPackages.filter((p) => FULL_HOST_PLATFORM_PLUGINS.includes(p.name));
    expect(fullHostPkgs.map((p) => p.name).sort()).toEqual([...FULL_HOST_PLATFORM_PLUGINS].sort());
    const stagedMap = await stagePlatformPlugins(isolatedPrefix, fullHostPkgs);
    await fsp.writeFile(
      path.join(isolatedPrefix, "package.json"),
      JSON.stringify({ private: true, dependencies: {}, platformPlugins: stagedMap }) + "\n",
      "utf8",
    );

    const prefixOpt = { dir: isolatedPrefix, isolated: true };

    // 1. Staged detection succeeds in both standalone L1 and full host.
    const detectL1Root = trackDir(await makeTempRoot());
    l1Handle = await bootMinimalHost(l1Config(detectL1Root), { platformPluginsPrefix: prefixOpt });
    expect(
      (await l1Handle.control.current()).api
        .business()
        .api<Settings>("SettingsModule", "Settings")
        .getAttachmentMaxMb(),
    ).toBeGreaterThan(0);
    await l1Handle.close();
    l1Handle = null;

    appHandle = await createTestApp({ platformPluginsPrefix: prefixOpt });
    expect(
      appHandle.deps.tree.api<Settings>("SettingsModule", "Settings").getAttachmentMaxMb(),
    ).toBeGreaterThan(0);
    await appHandle.cleanup();
    appHandle = null;

    // 2. Removal from the isolated staged prefix fails fast in both standalone L1 and full host.
    const stagedSettingDir = path.join(
      isolatedPrefix,
      "node_modules",
      ...SETTING_PLATFORM_PLUGIN.split("/"),
    );
    await fsp.rm(stagedSettingDir, { recursive: true, force: true });

    const missingL1Root = trackDir(await makeTempRoot());
    await expect(
      bootMinimalHost(l1Config(missingL1Root), { platformPluginsPrefix: prefixOpt }),
    ).rejects.toThrow(/@prismshadow\/penguin-plugin-setting/);

    await expect(createTestApp({ platformPluginsPrefix: prefixOpt })).rejects.toThrow(
      /@prismshadow\/penguin-plugin-setting/,
    );

    // 3. Staged in-place replacement (compiled from real TS outside node_modules, then staged)
    // is loaded by both standalone L1 and full host.
    const replacementSrcDir = path.join(workDir, "replacement-setting-src");
    await compileExternalTsPlugin({
      dir: replacementSrcDir,
      name: SETTING_PLATFORM_PLUGIN,
      sourceTs: replacementPlatformSettingsPluginTs(33, "staged-swap-v2"),
    });
    await fsp.mkdir(stagedSettingDir, { recursive: true });
    await fsp.cp(
      path.join(replacementSrcDir, "package.json"),
      path.join(stagedSettingDir, "package.json"),
    );
    await fsp.cp(
      path.join(replacementSrcDir, "ifaces.json"),
      path.join(stagedSettingDir, "ifaces.json"),
    );
    await fsp.cp(path.join(replacementSrcDir, "dist"), path.join(stagedSettingDir, "dist"), {
      recursive: true,
    });

    const swappedL1Root = trackDir(await makeTempRoot());
    l1Handle = await bootMinimalHost(l1Config(swappedL1Root), { platformPluginsPrefix: prefixOpt });
    const swappedL1Tree = (await l1Handle.control.current()).api.business();
    expect(swappedL1Tree.api<Settings>("SettingsModule", "Settings").get("staged_sentinel")).toBe(
      "staged-swap-v2",
    );
    expect(swappedL1Tree.api<UiPrefsStore>("SettingsModule", "UiPrefsStore").get("u-new")).toBe(
      JSON.stringify({ stagedMarker: "staged-swap-v2" }),
    );
    await l1Handle.close();
    l1Handle = null;

    appHandle = await createTestApp({ platformPluginsPrefix: prefixOpt });
    const admin = await loginAdmin(appHandle.app);
    const settingsRes = await appHandle.app.request("/api/admin/settings", {
      headers: { cookie: admin.cookie },
    });
    expect(settingsRes.status).toBe(200);
    expect(
      ((await settingsRes.json()) as { settings: { attachmentMaxMb: number } }).settings
        .attachmentMaxMb,
    ).toBe(33);
    expect(
      appHandle.deps.tree.api<Settings>("SettingsModule", "Settings").get("staged_sentinel"),
    ).toBe("staged-swap-v2");
  }, 30_000);

  it("isolated proof: external TS-compiled UiPrefsRepo replacement with generated ifaces.json serves real web.db reads in both standalone L1 and full host", async () => {
    const extBuildDir = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-ext-uiprefs-")));
    const pkgName = "@acme/ui-prefs-replacement";
    await compileExternalTsPlugin({
      dir: extBuildDir,
      name: pkgName,
      sourceTs: externalUiPrefsReplacementTs("ext-ts-v1"),
    });

    const extIfaces = JSON.parse(await fsp.readFile(path.join(extBuildDir, "ifaces.json"), "utf8"));
    expect(extIfaces.plugin).toEqual({ modules: [], replaces: ["UiPrefsRepo"] });
    expect(extIfaces.modules.UiPrefsRepo).toBeDefined();
    expect(extIfaces.ifaces["@prismshadow/penguin-library-db#Db"]).toBeDefined();
    expect(extIfaces.ifaces["@prismshadow/penguin-library-setting#UiPrefsStore"]).toBeDefined();

    // Helper to install the built external plugin into a data root's `<root>/plugins/` prefix and enable it.
    const installAndEnable = async (root: string): Promise<void> => {
      const target = path.join(root, "plugins", "node_modules", ...pkgName.split("/"));
      await fsp.mkdir(target, { recursive: true });
      await fsp.cp(path.join(extBuildDir, "package.json"), path.join(target, "package.json"));
      await fsp.cp(path.join(extBuildDir, "ifaces.json"), path.join(target, "ifaces.json"));
      await fsp.cp(path.join(extBuildDir, "dist"), path.join(target, "dist"), { recursive: true });
      await fsp.writeFile(
        path.join(root, "plugins", "package.json"),
        JSON.stringify({ private: true, dependencies: { [pkgName]: "0.1.0" } }) + "\n",
        "utf8",
      );
      const proj = projectDir(root, "proj-proof");
      await fsp.mkdir(proj, { recursive: true });
      await fsp.writeFile(
        path.join(proj, ".project_config.toml"),
        `models = []\n[plugins]\n"${pkgName}" = "*"\n`,
        "utf8",
      );
    };

    // --- Part A: Standalone L1 (including real compiled HMR push reload) ---
    const l1Root = trackDir(await makeTempRoot());
    await installAndEnable(l1Root);
    l1Handle = await bootMinimalHost(l1Config(l1Root));

    const l1Tree = (await l1Handle.control.current()).api.business();
    const l1Prefs = l1Tree.api<UiPrefsStore>("SettingsModule", "UiPrefsStore");
    const l1Settings = l1Tree.api<Settings>("SettingsModule", "Settings");
    l1Prefs.set("admin", JSON.stringify({ density: "compact" }));
    expect(JSON.parse(l1Prefs.get("admin")!)).toEqual({
      density: "compact",
      replacedBy: "ext-ts-v1",
    });
    // Sibling ServerSettingsRepo still runs from the staged @prismshadow/penguin-plugin-setting.
    l1Settings.set("proof_sibling", "still-staged");
    expect(l1Settings.get("proof_sibling")).toBe("still-staged");

    // Verify the row is really persisted in web.db.
    const l1Db = new DatabaseSync(path.join(l1Root, "web.db"), { readOnly: true });
    try {
      const row = l1Db
        .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
        .get("admin") as { prefs_json: string };
      expect(JSON.parse(row.prefs_json)).toEqual({ density: "compact" });
    } finally {
      l1Db.close();
    }

    // Push a real compiled minimal-host platform bundle upgrade and verify the external replacement survives swap.
    const bundleDir = trackDir(await makeTempRoot());
    const bundleOut = path.join(bundleDir, "minimal-host-platform.mjs");
    await compilePushBundle(pushBundleOptions(MINIMAL_PLATFORM_SRC, bundleOut));
    const bundle = await fsp.readFile(bundleOut, "utf8");
    const origin = `http://127.0.0.1:${l1Handle.port}`;

    const loginRes = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ userId: "admin", password: TEST_ADMIN_PASSWORD }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;
    const pushRes = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: { "content-type": "application/gzip", cookie, origin },
      body: new Uint8Array(gzipUpgrade(bundle)),
    });
    expect(pushRes.status).toBe(200);
    const swappedL1Prefs = (await l1Handle.control.current()).api
      .business()
      .api<UiPrefsStore>("SettingsModule", "UiPrefsStore");
    expect(JSON.parse(swappedL1Prefs.get("admin")!)).toEqual({
      density: "compact",
      replacedBy: "ext-ts-v1",
    });
    await l1Handle.close();
    l1Handle = null;

    // --- Part B: Full host (`createTestApp` with durable web.db on disk) ---
    appHandle = await createTestApp({
      durableDatabase: true,
      beforeSeed: installAndEnable,
    });
    const admin = await loginAdmin(appHandle.app);

    const putRes = await appHandle.app.request("/api/me/prefs", {
      method: "PUT",
      headers: { cookie: admin.cookie, "content-type": "application/json" },
      body: JSON.stringify({ theme: "light" }),
    });
    expect(putRes.status).toBe(200);

    const getRes = await appHandle.app.request("/api/me/prefs", {
      headers: { cookie: admin.cookie },
    });
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      prefs: { theme: "light", replacedBy: "ext-ts-v1" },
    });

    // Confirm real SQLite persistence in host web.db.
    const hostDb = new DatabaseSync(path.join(appHandle.root, "web.db"), { readOnly: true });
    try {
      const row = hostDb
        .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
        .get(admin.user.userId) as { prefs_json: string };
      expect(JSON.parse(row.prefs_json)).toMatchObject({ theme: "light" });
    } finally {
      hostDb.close();
    }

    // Confirm sibling ServerSettingsRepo still serves /api/admin/settings from staged platform plugin.
    const adminSettingsRes = await appHandle.app.request("/api/admin/settings", {
      headers: { cookie: admin.cookie },
    });
    expect(adminSettingsRes.status).toBe(200);
  }, 30_000);

  it("buildPlatformPlugin compiles library/setting/plugin from TS into valid ifaces.json and ESM", () => {
    const settingPkg = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SETTING_PLATFORM_PLUGIN,
    )!;
    // Build runs cleanly using local offline binaries and writes valid generated artifacts.
    expect(() => buildPlatformPlugin(settingPkg.dir, REPO_ROOT)).not.toThrow();
    const ifaces = JSON.parse(fs.readFileSync(path.join(settingPkg.dir, "ifaces.json"), "utf8"));
    expect(ifaces.plugin).toEqual({ modules: ["SettingsModule"], replaces: [] });
  });
});
