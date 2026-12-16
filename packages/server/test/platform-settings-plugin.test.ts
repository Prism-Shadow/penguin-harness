/**
 * End-to-end verification of `@prismshadow/penguin-plugin-setting`:
 * - real plugin staging under `platformPlugins` (excluded from optional discovery) and physical
 *   separation from compiled minimal/full host bundles
 * - zero-project boot over real `web.db`, Setting routes, and clean `/api/contributions`
 * - missing/wrong platform-plugin rejection, pushed-before-installed selection, and staged
 *   replacement/recovery using a real `buildPlatformPlugin` build from `library/setting` sources
 * - named replacement of `UiPrefsRepo` by an external TS-compiled user plugin in both hosts.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { projectDir } from "@prismshadow/penguin-core";
import { discoverBuiltinPlugins } from "@prismshadow/penguin-library-plugin/loader";
import type { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import { bootMinimalHost } from "./minimal-host.js";
import { SETTING_PLATFORM_PLUGIN } from "../src/plugin/platform-plugins.js";
import { pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import {
  buildPlatformPlugin,
  platformPluginPackages,
  stagePlatformPlugins,
  type PlatformPluginPackage,
} from "../../../scripts/lib/platform-plugins.mjs";
import {
  TEST_ADMIN_PASSWORD,
  createTestApp,
  loginAdmin,
  makeTempRoot,
  removeTempRoot,
  restartTestApp,
  testConfig,
  type TestApp,
} from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MINIMAL_PLATFORM_SRC = fileURLToPath(new URL("./minimal-host-platform.ts", import.meta.url));
const FULL_PLATFORM_SRC = fileURLToPath(new URL("../src/hmr/entry.ts", import.meta.url));
const SETTING_PLUGIN_MODULES = [
  "SettingsModule",
  "PluginModuleRequestsRepo",
  "PluginModulePreinstallsRepo",
  "ProjectDataMigrationsRepo",
  "InstallRoutes",
  "RemoteRoutes",
  "LanguagesModule",
  "LanguageRoutes",
  "StartPageModule",
] as const;
const KIT_SCRIPT = path.join(REPO_ROOT, "scripts", "penguin-kit.mjs");
const TSUP_BIN = [
  path.join(REPO_ROOT, "packages", "server", "node_modules", ".bin", "tsup"),
  path.join(REPO_ROOT, "library", "setting", "node_modules", ".bin", "tsup"),
  path.join(REPO_ROOT, "node_modules", ".bin", "tsup"),
].find((candidate) => fs.existsSync(candidate))!;

function l1Config(root: string) {
  return {
    ...testConfig(root),
    port: 0,
    dbPath: path.join(root, "web.db"),
    seedAdminPassword: TEST_ADMIN_PASSWORD,
  };
}

function readDbRow<T>(root: string, sql: string, param: string): T {
  const db = new DatabaseSync(path.join(root, "web.db"), { readOnly: true });
  try {
    return db.prepare(sql).get(param) as T;
  } finally {
    db.close();
  }
}

async function stagePrefix(
  prefixDir: string,
  plugins: readonly PlatformPluginPackage[],
): Promise<Record<string, string>> {
  await fsp.mkdir(prefixDir, { recursive: true });
  const stagedMap = await stagePlatformPlugins(prefixDir, plugins);
  await fsp.writeFile(
    path.join(prefixDir, "package.json"),
    `${JSON.stringify({
      name: "@prismshadow/penguin-builtin-plugins",
      private: true,
      dependencies: {},
      platformPlugins: stagedMap,
    })}\n`,
    "utf8",
  );
  return stagedMap;
}

/**
 * Copies the real `library/setting` sources into `workDir`, tags `installId` in
 * `install-routes.ts`, and builds the nine-module plugin with `buildPlatformPlugin`.
 */
async function buildSettingPluginVariant(
  workDir: string,
  installIdTag: string,
): Promise<PlatformPluginPackage> {
  const copyRoot = path.join(workDir, "setting");
  const pluginDir = path.join(copyRoot, "plugin");
  const srcRoot = path.join(REPO_ROOT, "library", "setting");
  await fsp.mkdir(pluginDir, { recursive: true });
  await fsp.cp(path.join(srcRoot, "package.json"), path.join(copyRoot, "package.json"));
  await fsp.cp(path.join(srcRoot, "src"), path.join(copyRoot, "src"), {
    recursive: true,
    filter: (entry) => !["web", "test"].includes(path.basename(entry)),
  });
  await fsp.cp(path.join(srcRoot, "plugin", "package.json"), path.join(pluginDir, "package.json"));
  await fsp.cp(path.join(srcRoot, "plugin", "src"), path.join(pluginDir, "src"), {
    recursive: true,
  });

  const tsconfig = JSON.parse(
    await fsp.readFile(path.join(srcRoot, "plugin", "tsconfig.json"), "utf8"),
  ) as Record<string, unknown>;
  tsconfig.extends = path.join(REPO_ROOT, "packages", "server", "tsconfig.json");
  await fsp.writeFile(
    path.join(pluginDir, "tsconfig.json"),
    `${JSON.stringify(tsconfig, null, 2)}\n`,
    "utf8",
  );

  const rawTsup = await fsp.readFile(path.join(srcRoot, "plugin", "tsup.config.ts"), "utf8");
  const bannerNeedle = `"../../../scripts/esm-cjs-banner.mjs"`;
  if (!rawTsup.includes(bannerNeedle)) {
    throw new Error(`Expected ${bannerNeedle} in library/setting/plugin/tsup.config.ts`);
  }
  await fsp.writeFile(
    path.join(pluginDir, "tsup.config.ts"),
    rawTsup.replace(
      bannerNeedle,
      JSON.stringify(path.join(REPO_ROOT, "scripts", "esm-cjs-banner.mjs")),
    ),
    "utf8",
  );

  const linkType = process.platform === "win32" ? "junction" : "dir";
  for (const [link, target] of [
    [path.join(workDir, "node_modules"), path.join(REPO_ROOT, "node_modules")],
    [path.join(copyRoot, "node_modules"), path.join(srcRoot, "node_modules")],
  ] as const) {
    if (fs.existsSync(target) && !fs.existsSync(link)) {
      await fsp.symlink(target, link, linkType);
    }
  }

  const installRoutesFile = path.join(copyRoot, "src", "install-routes.ts");
  const routesSrc = await fsp.readFile(installRoutesFile, "utf8");
  const needle = "installId: ensureInstallId(deps.config.root)";
  if (!routesSrc.includes(needle)) {
    throw new Error(`Expected '${needle}' in ${installRoutesFile}`);
  }
  await fsp.writeFile(
    installRoutesFile,
    routesSrc.replace(
      needle,
      `installId: \`\${ensureInstallId(deps.config.root)}:${installIdTag}\``,
    ),
    "utf8",
  );

  buildPlatformPlugin(pluginDir, REPO_ROOT);
  const pkg = JSON.parse(await fsp.readFile(path.join(pluginDir, "package.json"), "utf8")) as {
    name: string;
    version: string;
    files: string[];
  };
  return { name: pkg.name, version: pkg.version, dir: pluginDir, files: pkg.files };
}

/** Compiles a standalone TS `UiPrefsRepo` replacement plugin with real `penguin-kit` + `tsup`. */
async function compileUiPrefsOverride(dir: string, name: string, marker: string): Promise<void> {
  await fsp.mkdir(path.join(dir, "src"), { recursive: true });
  await fsp.writeFile(
    path.join(dir, "package.json"),
    `${JSON.stringify({
      name,
      version: "0.1.0",
      type: "module",
      main: "./dist/index.js",
      files: ["dist/index.js", "ifaces.json"],
    })}\n`,
    "utf8",
  );
  await fsp.writeFile(
    path.join(dir, "tsconfig.json"),
    `${JSON.stringify({
      extends: path.join(REPO_ROOT, "packages", "server", "tsconfig.json"),
      include: ["src/**/*.ts"],
    })}\n`,
    "utf8",
  );
  await fsp.writeFile(
    path.join(dir, "tsup.config.mjs"),
    `import { ESM_CJS_BANNER } from ${JSON.stringify(path.join(REPO_ROOT, "scripts", "esm-cjs-banner.mjs"))};
export default {
  entry: { index: "src/index.ts" }, format: ["esm"], target: "node24", platform: "node",
  outDir: "dist", clean: true, noExternal: [/.*/], banner: { js: ESM_CJS_BANNER },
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
  await fsp.writeFile(
    path.join(dir, "src", "index.ts"),
    `import { Component, Use, type Plugin } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { UiPrefsStore } from "@prismshadow/penguin-library-setting";

@Component()
export class UiPrefsRepo implements UiPrefsStore {
  @Use() private readonly db!: Db;
  get(userId: string): string | null {
    const row = this.db.prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?").get(userId) as
      | { prefs_json?: string }
      | undefined;
    const base = typeof row?.prefs_json === "string" ? (JSON.parse(row.prefs_json) as object) : {};
    return JSON.stringify({ ...base, replacedBy: ${JSON.stringify(marker)} });
  }
  set(userId: string, prefsJson: string): void {
    this.db
      .prepare(
        "INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json",
      )
      .run(userId, prefsJson);
  }
}

export default { replaces: [UiPrefsRepo] } satisfies Plugin;
`,
    "utf8",
  );

  const kit = spawnSync(
    process.execPath,
    [KIT_SCRIPT, "build", "--project", "tsconfig.json", "--sources", "src", "--out", "ifaces.json"],
    { cwd: dir, encoding: "utf8" },
  );
  if (kit.status !== 0) {
    throw new Error(`penguin-kit build failed for ${name}:\n${kit.stdout}\n${kit.stderr}`);
  }
  const bundle = spawnSync(TSUP_BIN, ["--config", "tsup.config.mjs"], {
    cwd: dir,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (bundle.status !== 0) {
    throw new Error(`tsup build failed for ${name}:\n${bundle.stdout}\n${bundle.stderr}`);
  }
}

describe("settings platform plugin extraction", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;
  let l1Handle: Awaited<ReturnType<typeof bootMinimalHost>> | null = null;

  const trackDir = (dir: string): string => {
    dirsToClean.push(dir);
    return dir;
  };
  const makeScratchDir = (prefix: string): string =>
    trackDir(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));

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
      await removeTempRoot(dirsToClean.pop()!);
    }
  });

  it("stages real metadata/ESM under platformPlugins, excludes from optional discovery, and keeps extracted providers out of host bundles", async () => {
    const settingPkg = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SETTING_PLATFORM_PLUGIN,
    );
    expect(settingPkg).toBeDefined();

    const scratchDir = makeScratchDir("penguin-set-build-");
    const stagedPrefix = path.join(scratchDir, "staged-prefix");
    const stagedMap = await stagePrefix(stagedPrefix, [settingPkg!]);
    expect(stagedMap[SETTING_PLATFORM_PLUGIN]).toBe(settingPkg!.version);

    const stagedPluginDir = path.join(
      stagedPrefix,
      "node_modules",
      ...SETTING_PLATFORM_PLUGIN.split("/"),
    );
    const ifaces = JSON.parse(
      await fsp.readFile(path.join(stagedPluginDir, "ifaces.json"), "utf8"),
    );
    expect(ifaces.plugin).toEqual({ modules: [...SETTING_PLUGIN_MODULES], replaces: [] });
    expect(Object.keys(ifaces.modules).sort()).toEqual(
      [...SETTING_PLUGIN_MODULES, "ServerSettingsRepo", "UiPrefsRepo"].sort(),
    );
    expect(ifaces.ifaces["@prismshadow/penguin-library-db#Db"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#Settings"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#UiPrefsStore"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#Languages"]).toBeDefined();
    expect(ifaces.ifaces["@prismshadow/penguin-library-setting#StartPage"]).toBeDefined();
    expect(fs.existsSync(path.join(stagedPluginDir, "dist", "index.js"))).toBe(true);

    const optionalBuiltins = await discoverBuiltinPlugins([
      { file: path.join(stagedPrefix, "package.json"), builtin: true },
    ]);
    expect(optionalBuiltins).not.toContain(SETTING_PLATFORM_PLUGIN);

    const esbuild = await import("esbuild");
    const providers = [
      "library/setting/plugin/src/index.ts",
      "library/setting/src/repos/server-settings.ts",
      "library/setting/src/repos/ui-prefs.ts",
      "library/setting/src/install-routes.ts",
      "library/setting/src/remote-routes.ts",
      "library/setting/src/languages-service.ts",
      "library/setting/src/languages-routes.ts",
      "library/setting/src/start-page.ts",
    ];
    // The full host still uses ledger repos before the module graph is built.
    const ledgerRepos = [
      "library/setting/src/repos/plugin-module-requests.ts",
      "library/setting/src/repos/plugin-module-preinstalls.ts",
      "library/setting/src/repos/project-data-migrations.ts",
    ];
    for (const entry of [MINIMAL_PLATFORM_SRC, FULL_PLATFORM_SRC]) {
      const result = await esbuild.build({
        ...pushBundleOptions(entry, path.join(scratchDir, "host.mjs")),
        metafile: true,
        write: false,
      });
      const inputs = Object.keys(result.metafile!.inputs).map((p) => p.replaceAll("\\", "/"));
      const excluded = entry === MINIMAL_PLATFORM_SRC ? [...providers, ...ledgerRepos] : providers;
      expect(inputs.filter((p) => excluded.some((file) => p.endsWith(file)))).toEqual([]);
    }
  });

  it("rejects missing, misnamed and undeclared Setting packages without fallback", async () => {
    const dir = makeScratchDir("penguin-set-invalid-");
    const setting = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SETTING_PLATFORM_PLUGIN,
    )!;
    const platformPluginsPrefix = { dir, isolated: true };
    const root = trackDir(await makeTempRoot());
    const minimal = () => bootMinimalHost(l1Config(root), { platformPluginsPrefix });
    const full = () => createTestApp({ platformPluginsPrefix });
    const notFound = `cannot find '${SETTING_PLATFORM_PLUGIN}'`;

    await stagePrefix(dir, [setting]);
    const pkgDir = path.join(dir, "node_modules", ...SETTING_PLATFORM_PLUGIN.split("/"));
    const manifest = path.join(pkgDir, "package.json");
    const pkg = JSON.parse(await fsp.readFile(manifest, "utf8"));
    await fsp.writeFile(manifest, JSON.stringify({ ...pkg, name: "@wrong/setting" }));
    await expect(minimal()).rejects.toThrow(notFound);

    await fsp.rm(pkgDir, { recursive: true });
    await expect(minimal()).rejects.toThrow(notFound);
    await expect(full()).rejects.toThrow(notFound);

    await stagePlatformPlugins(dir, [setting]);
    await fsp.writeFile(path.join(dir, "package.json"), JSON.stringify({ platformPlugins: {} }));
    await expect(full()).rejects.toThrow(notFound);
  });

  it("prefers the pushed Setting plugin and reopens each host database after replacement", async () => {
    const workDir = makeScratchDir("penguin-set-stage-");
    const isolatedPrefix = path.join(workDir, "prefix");
    const settingPkg = platformPluginPackages(REPO_ROOT).find(
      (p) => p.name === SETTING_PLATFORM_PLUGIN,
    )!;
    await stagePrefix(isolatedPrefix, [settingPkg]);
    const prefixOpt = { dir: isolatedPrefix, isolated: true };

    // Start each host without a Project and persist a value before the swap.
    const sharedL1Root = trackDir(await makeTempRoot());
    l1Handle = await bootMinimalHost(l1Config(sharedL1Root), { platformPluginsPrefix: prefixOpt });
    const l1Tree = (await l1Handle.control.current()).api.business();
    l1Tree.api<Settings>("SettingsModule", "Settings").set("before_swap", "kept-l1");
    const l1Origin = `http://127.0.0.1:${l1Handle.port}`;
    const l1InstallId = (
      (await (await fetch(`${l1Origin}/api/install`)).json()) as { installId: string }
    ).installId;
    expect(typeof l1InstallId).toBe("string");

    const l1LoginRes = await fetch(`${l1Origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: l1Origin },
      body: JSON.stringify({ userId: "admin", password: TEST_ADMIN_PASSWORD }),
    });
    expect(l1LoginRes.status).toBe(200);
    const l1Cookie = l1LoginRes.headers.get("set-cookie")!.split(";")[0]!;
    const l1LangRes = await fetch(`${l1Origin}/api/languages`, { headers: { cookie: l1Cookie } });
    expect(l1LangRes.status).toBe(200);
    expect(await l1LangRes.json()).toEqual({ languages: [] });

    const l1Token = fs.readFileSync(path.join(sharedL1Root, "api-token"), "utf8").trim();
    const l1RemoteRes = await fetch(`${l1Origin}/api/remote/session`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${l1Token}` },
      body: "{}",
    });
    expect(l1RemoteRes.status).toBe(200);
    expect(((await l1RemoteRes.json()) as { sessionToken: string }).sessionToken).toBeTruthy();
    await l1Handle.close();
    l1Handle = null;

    appHandle = await createTestApp({ durableDatabase: true, platformPluginsPrefix: prefixOpt });
    const initialAdmin = await loginAdmin(appHandle.app);
    const contribRes = await appHandle.app.request("/api/contributions", {
      headers: { cookie: initialAdmin.cookie },
    });
    expect(contribRes.status).toBe(200);
    const contribBody = (await contribRes.json()) as {
      modules: unknown[];
      startMetrics?: unknown[];
    };
    expect(contribBody.modules).toEqual([]);
    expect(contribBody.startMetrics).toEqual([]);

    expect(
      (
        await appHandle.app.request("/api/me/prefs", {
          method: "PUT",
          headers: { cookie: initialAdmin.cookie, "content-type": "application/json" },
          body: JSON.stringify({ kept: "before-swap" }),
        })
      ).status,
    ).toBe(200);
    const fullInstallId = (
      (await (await appHandle.app.request("/api/install")).json()) as { installId: string }
    ).installId;

    const swappedPkg = await buildSettingPluginVariant(path.join(workDir, "variant"), "swapped-v2");
    const swappedIfaces = JSON.parse(
      await fsp.readFile(path.join(swappedPkg.dir, "ifaces.json"), "utf8"),
    );
    expect(swappedIfaces.plugin).toEqual({ modules: [...SETTING_PLUGIN_MODULES], replaces: [] });

    // The installed copy is unchanged. Only the pushed plugin has the marker.
    const pushedAssetsDir = path.join(workDir, "pushed-assets");
    await stagePrefix(path.join(pushedAssetsDir, "plugins"), [swappedPkg]);
    (appHandle.deps.hmr as { assetsDir(): string | null }).assetsDir = () => pushedAssetsDir;
    expect(await appHandle.reload()).toBe(true);
    const pushedInstall = (await (await appHandle.app.request("/api/install")).json()) as {
      installId: string;
    };
    expect(pushedInstall.installId).toBe(`${fullInstallId}:swapped-v2`);
    expect(
      await (
        await appHandle.app.request("/api/me/prefs", { headers: { cookie: initialAdmin.cookie } })
      ).json(),
    ).toEqual({ prefs: { kept: "before-swap" } });

    // Both hosts reopen their own web.db with the replacement now installed.
    await stagePrefix(isolatedPrefix, [swappedPkg]);

    l1Handle = await bootMinimalHost(l1Config(sharedL1Root), { platformPluginsPrefix: prefixOpt });
    expect(
      (await l1Handle.control.current()).api
        .business()
        .api<Settings>("SettingsModule", "Settings")
        .get("before_swap"),
    ).toBe("kept-l1");
    expect(
      (
        (await (await fetch(`http://127.0.0.1:${l1Handle.port}/api/install`)).json()) as {
          installId: string;
        }
      ).installId,
    ).toBe(`${l1InstallId}:swapped-v2`);
    await l1Handle.close();
    l1Handle = null;

    const dbPath = appHandle.boot.config.dbPath;
    appHandle = await restartTestApp(appHandle, { platformPluginsPrefix: prefixOpt });
    expect(appHandle.boot.config.dbPath).toBe(dbPath);
    expect(appHandle.deps.hmr.assetsDir()).toBeNull();
    const admin = await loginAdmin(appHandle.app);
    expect(
      await (
        await appHandle.app.request("/api/me/prefs", { headers: { cookie: admin.cookie } })
      ).json(),
    ).toEqual({ prefs: { kept: "before-swap" } });
    expect(
      ((await (await appHandle.app.request("/api/install")).json()) as { installId: string })
        .installId,
    ).toBe(`${fullInstallId}:swapped-v2`);
    expect(
      (
        await appHandle.app.request("/api/admin/settings", {
          headers: { cookie: admin.cookie },
        })
      ).status,
    ).toBe(200);
  }, 30_000);

  it("replaces UiPrefsRepo via an external TS-compiled user plugin over real web.db and rejects a replaces-only plugin in the platform slot", async () => {
    const extBuildDir = makeScratchDir("penguin-ext-uiprefs-");
    const pkgName = "@acme/ui-prefs-replacement";
    await compileUiPrefsOverride(extBuildDir, pkgName, "ext-ts-v1");

    const extIfaces = JSON.parse(await fsp.readFile(path.join(extBuildDir, "ifaces.json"), "utf8"));
    expect(extIfaces.plugin).toEqual({ modules: [], replaces: ["UiPrefsRepo"] });
    expect(extIfaces.ifaces["@prismshadow/penguin-library-db#Db"]).toBeDefined();
    expect(extIfaces.ifaces["@prismshadow/penguin-library-setting#UiPrefsStore"]).toBeDefined();

    // A replaces-only plugin staged into the required platform slot is rejected.
    const badPrefix = makeScratchDir("penguin-bad-plat-");
    const badPkgDir = path.join(badPrefix, "node_modules", ...SETTING_PLATFORM_PLUGIN.split("/"));
    await fsp.mkdir(badPkgDir, { recursive: true });
    await fsp.writeFile(
      path.join(badPkgDir, "package.json"),
      `${JSON.stringify({
        name: SETTING_PLATFORM_PLUGIN,
        version: "0.1.0",
        type: "module",
        main: "./dist/index.js",
      })}\n`,
      "utf8",
    );
    await fsp.cp(path.join(extBuildDir, "ifaces.json"), path.join(badPkgDir, "ifaces.json"));
    await fsp.cp(path.join(extBuildDir, "dist"), path.join(badPkgDir, "dist"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(badPrefix, "package.json"),
      `${JSON.stringify({
        private: true,
        dependencies: {},
        platformPlugins: { [SETTING_PLATFORM_PLUGIN]: "0.1.0" },
      })}\n`,
      "utf8",
    );
    const badRoot = trackDir(await makeTempRoot());
    await expect(
      bootMinimalHost(l1Config(badRoot), {
        platformPluginsPrefix: { dir: badPrefix, isolated: true },
      }),
    ).rejects.toThrow(/must provide modules directly, not replacements/);

    const installAndEnable = async (root: string): Promise<void> => {
      const target = path.join(root, "plugins", "node_modules", ...pkgName.split("/"));
      await fsp.mkdir(target, { recursive: true });
      for (const rel of ["package.json", "ifaces.json", "dist"]) {
        await fsp.cp(path.join(extBuildDir, rel), path.join(target, rel), { recursive: true });
      }
      await fsp.writeFile(
        path.join(root, "plugins", "package.json"),
        `${JSON.stringify({ private: true, dependencies: { [pkgName]: "0.1.0" } })}\n`,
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

    // Minimal host: replacement serves UiPrefsStore while staged ServerSettingsRepo keeps working.
    const l1Root = trackDir(await makeTempRoot());
    await installAndEnable(l1Root);
    l1Handle = await bootMinimalHost(l1Config(l1Root));
    const l1Tree = (await l1Handle.control.current()).api.business();
    const l1Prefs = l1Tree.api<UiPrefsStore>("SettingsModule", "UiPrefsStore");
    l1Prefs.set("admin", JSON.stringify({ density: "compact" }));
    expect(JSON.parse(l1Prefs.get("admin")!)).toEqual({
      density: "compact",
      replacedBy: "ext-ts-v1",
    });
    l1Tree.api<Settings>("SettingsModule", "Settings").set("proof_sibling", "still-staged");
    expect(l1Tree.api<Settings>("SettingsModule", "Settings").get("proof_sibling")).toBe(
      "still-staged",
    );
    expect(
      JSON.parse(
        readDbRow<{ prefs_json: string }>(
          l1Root,
          "SELECT prefs_json FROM ui_prefs WHERE user_id = ?",
          "admin",
        ).prefs_json,
      ),
    ).toEqual({ density: "compact" });
    await l1Handle.close();
    l1Handle = null;

    // Full host: replacement serves /api/me/prefs over durable web.db alongside staged settings.
    appHandle = await createTestApp({ durableDatabase: true, beforeSeed: installAndEnable });
    const admin = await loginAdmin(appHandle.app);
    expect(
      (
        await appHandle.app.request("/api/me/prefs", {
          method: "PUT",
          headers: { cookie: admin.cookie, "content-type": "application/json" },
          body: JSON.stringify({ theme: "light" }),
        })
      ).status,
    ).toBe(200);
    expect(
      await (
        await appHandle.app.request("/api/me/prefs", { headers: { cookie: admin.cookie } })
      ).json(),
    ).toEqual({ prefs: { theme: "light", replacedBy: "ext-ts-v1" } });
    expect(
      JSON.parse(
        readDbRow<{ prefs_json: string }>(
          appHandle.root,
          "SELECT prefs_json FROM ui_prefs WHERE user_id = ?",
          admin.user.userId,
        ).prefs_json,
      ),
    ).toMatchObject({ theme: "light" });
    expect(
      (
        await appHandle.app.request("/api/admin/settings", {
          headers: { cookie: admin.cookie },
        })
      ).status,
    ).toBe(200);
  }, 30_000);
});
