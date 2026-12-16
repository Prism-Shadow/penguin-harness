/**
 * Real-host verification of `@prismshadow/penguin-plugin-setting` loaded via `APP_PLUGINS`:
 * - staging under `app-plugins/`, exclusion from optional discovery, and host bundle separation
 * - zero-project boot over real `web.db`, pushed-vs-installed (including rejecting invalid pushed
 *   `app-plugins/` rather than falling through), persistence across reload/reopen, and replacement
 * - rejection of missing/misnamed/replaces-only app plugins without `<root>/plugins` fallback,
 *   plus optional named replacement of `UiPrefsRepo` over real `web.db`.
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
import { APP_PLUGINS, APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import { pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import {
  libraryPluginPackages,
  stageAppPlugins,
  type LibraryPluginPackage,
} from "../../../scripts/lib/app-plugins.mjs";
import {
  createTestApp,
  loginAdmin,
  removeTempRoot,
  restartTestApp,
  type TestApp,
} from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FULL_PLATFORM_SRC = fileURLToPath(new URL("../src/hmr/entry.ts", import.meta.url));
const SETTING_PLUGIN = APP_PLUGINS[0]!;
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

function readDbRow<T>(root: string, sql: string, param: string): T {
  const db = new DatabaseSync(path.join(root, "web.db"), { readOnly: true });
  try {
    return db.prepare(sql).get(param) as T;
  } finally {
    db.close();
  }
}

/** Stages the real built package and tags `GET /api/install` in the staged JS output only. */
async function stageTaggedSettingPlugin(
  destDir: string,
  settingPkg: LibraryPluginPackage,
  tag: string,
): Promise<void> {
  await stageAppPlugins(destDir, [settingPkg]);
  const entryFile = path.join(destDir, ...settingPkg.name.split("/"), "dist", "index.js");
  const js = await fsp.readFile(entryFile, "utf8");
  const patched = js.replace(
    /installId:\s*(ensureInstallId\d*\([^)]+\))/,
    (_, expr: string) => `installId: \`\${${expr}}:${tag}\``,
  );
  if (patched === js) {
    throw new Error(`Expected installId route expression in ${entryFile}`);
  }
  await fsp.writeFile(entryFile, patched, "utf8");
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

describe("app-root settings plugin", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;

  const makeScratchDir = (prefix: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    dirsToClean.push(dir);
    return dir;
  };

  afterEach(async () => {
    if (appHandle !== null) {
      await appHandle.cleanup();
      appHandle = null;
    }
    while (dirsToClean.length > 0) {
      await removeTempRoot(dirsToClean.pop()!);
    }
  });

  it("stages under app-plugins/, stays out of optional discovery, and keeps extracted providers out of the host bundle", async () => {
    const settingPkg = libraryPluginPackages(REPO_ROOT).find((p) => p.name === SETTING_PLUGIN);
    expect(settingPkg).toBeDefined();

    const scratchDir = makeScratchDir("penguin-set-stage-");
    const prefixDir = path.join(scratchDir, "prefix");
    await fsp.mkdir(prefixDir, { recursive: true });
    await fsp.writeFile(
      path.join(prefixDir, "package.json"),
      `${JSON.stringify({ name: "penguin-builtin-plugins", private: true, dependencies: {} })}\n`,
      "utf8",
    );
    const appDir = path.join(prefixDir, APP_PLUGINS_DIR);
    const stagedDeps = await stageAppPlugins(appDir, [settingPkg!]);
    expect(stagedDeps[SETTING_PLUGIN]).toBe(settingPkg!.version);

    const stagedPkgDir = path.join(appDir, ...SETTING_PLUGIN.split("/"));
    const ifaces = JSON.parse(await fsp.readFile(path.join(stagedPkgDir, "ifaces.json"), "utf8"));
    expect(ifaces.plugin).toEqual({ modules: [...SETTING_PLUGIN_MODULES], replaces: [] });
    expect(Object.keys(ifaces.modules).sort()).toEqual(
      [...SETTING_PLUGIN_MODULES, "ServerSettingsRepo", "UiPrefsRepo"].sort(),
    );
    expect(fs.existsSync(path.join(stagedPkgDir, "dist", "index.js"))).toBe(true);

    const optionalBuiltins = await discoverBuiltinPlugins([
      { file: path.join(prefixDir, "package.json"), builtin: true },
    ]);
    expect(optionalBuiltins).not.toContain(SETTING_PLUGIN);

    const esbuild = await import("esbuild");
    const fullRes = await esbuild.build({
      ...pushBundleOptions(FULL_PLATFORM_SRC, path.join(scratchDir, "full-host-platform.mjs")),
      metafile: true,
      write: false,
    });
    const fullInputs = Object.keys(fullRes.metafile!.inputs).map((p) =>
      p.replace(/^(?:\.\.\/)+/, ""),
    );
    for (const extracted of [
      "library/setting/src/repos/server-settings.ts",
      "library/setting/src/repos/ui-prefs.ts",
      "library/setting/src/install-routes.ts",
      "library/setting/src/remote-routes.ts",
      "library/setting/src/languages-service.ts",
      "library/setting/src/languages-routes.ts",
      "library/setting/src/start-page.ts",
    ]) {
      expect(fullInputs).not.toContain(extracted);
    }
  });

  it("boots zero-project Setting over real web.db, prefers pushed over installed, refuses invalid pushed contents, and persists across reload and reopen", async () => {
    const workDir = makeScratchDir("penguin-set-live-");
    const appPluginsDir = path.join(workDir, APP_PLUGINS_DIR);
    const settingPkg = libraryPluginPackages(REPO_ROOT).find((p) => p.name === SETTING_PLUGIN)!;
    await stageAppPlugins(appPluginsDir, [settingPkg]);

    appHandle = await createTestApp({ durableDatabase: true, appPluginsDir });
    const admin = await loginAdmin(appHandle.app);

    const contribRes = await appHandle.app.request("/api/contributions", {
      headers: { cookie: admin.cookie },
    });
    expect(contribRes.status).toBe(200);
    const contrib = (await contribRes.json()) as { modules: unknown[]; startMetrics?: unknown[] };
    expect(contrib.modules).toEqual([]);
    expect(contrib.startMetrics).toEqual([]);

    const langRes = await appHandle.app.request("/api/languages", {
      headers: { cookie: admin.cookie },
    });
    expect(langRes.status).toBe(200);
    expect(await langRes.json()).toEqual({ languages: [] });

    const token = fs.readFileSync(path.join(appHandle.root, "api-token"), "utf8").trim();
    const remoteRes = await appHandle.app.request("/api/remote/session", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(remoteRes.status).toBe(200);
    expect(((await remoteRes.json()) as { sessionToken: string }).sessionToken).toBeTruthy();

    expect(
      (
        await appHandle.app.request("/api/me/prefs", {
          method: "PUT",
          headers: { cookie: admin.cookie, "content-type": "application/json" },
          body: JSON.stringify({ kept: "before-swap" }),
        })
      ).status,
    ).toBe(200);
    expect(
      JSON.parse(
        readDbRow<{ prefs_json: string }>(
          appHandle.root,
          "SELECT prefs_json FROM ui_prefs WHERE user_id = ?",
          admin.user.userId,
        ).prefs_json,
      ),
    ).toEqual({ kept: "before-swap" });
    expect(
      (await appHandle.app.request("/api/admin/settings", { headers: { cookie: admin.cookie } }))
        .status,
    ).toBe(200);
    const baseInstallId = (
      (await (await appHandle.app.request("/api/install")).json()) as { installId: string }
    ).installId;
    expect(typeof baseInstallId).toBe("string");

    // Pushed generation exists with invalid contents: rejects rather than falling through to installed.
    const badPushedAssets = path.join(workDir, "bad-pushed-assets");
    const badPushedAppDir = path.join(badPushedAssets, "plugins", APP_PLUGINS_DIR);
    await fsp.mkdir(badPushedAppDir, { recursive: true });
    await fsp.writeFile(
      path.join(badPushedAppDir, "package.json"),
      `${JSON.stringify({ private: true, dependencies: {} })}\n`,
      "utf8",
    );
    const hmr = appHandle.deps.hmr as { assetsDir(): string | null };
    const prevAssetsDir = hmr.assetsDir.bind(hmr);
    expect(
      await appHandle.reload({
        write: async () => {
          hmr.assetsDir = () => badPushedAssets;
        },
        undo: async () => {
          hmr.assetsDir = prevAssetsDir;
        },
      }),
    ).toBe(false);
    expect(
      ((await (await appHandle.app.request("/api/install")).json()) as { installId: string })
        .installId,
    ).toBe(baseInstallId);

    // Valid pushed generation takes precedence over installed and preserves web.db prefs on reload.
    const pushedAssetsDir = path.join(workDir, "pushed-assets");
    await stageTaggedSettingPlugin(
      path.join(pushedAssetsDir, "plugins", APP_PLUGINS_DIR),
      settingPkg,
      "pushed-v2",
    );
    hmr.assetsDir = () => pushedAssetsDir;
    expect(await appHandle.reload()).toBe(true);
    expect(
      ((await (await appHandle.app.request("/api/install")).json()) as { installId: string })
        .installId,
    ).toBe(`${baseInstallId}:pushed-v2`);
    expect(
      await (
        await appHandle.app.request("/api/me/prefs", { headers: { cookie: admin.cookie } })
      ).json(),
    ).toEqual({ prefs: { kept: "before-swap" } });

    // Staged replacement + reopen over the exact same web.db (no pushed assetsDir).
    await stageTaggedSettingPlugin(appPluginsDir, settingPkg, "staged-v2");
    appHandle = await restartTestApp(appHandle, { appPluginsDir });
    const reopenedAdmin = await loginAdmin(appHandle.app);
    expect(
      ((await (await appHandle.app.request("/api/install")).json()) as { installId: string })
        .installId,
    ).toBe(`${baseInstallId}:staged-v2`);
    expect(
      await (
        await appHandle.app.request("/api/me/prefs", { headers: { cookie: reopenedAdmin.cookie } })
      ).json(),
    ).toEqual({ prefs: { kept: "before-swap" } });
  }, 30_000);

  it("rejects missing, misnamed, and replaces-only app plugins without user fallback, and supports optional named UiPrefsRepo replacement", async () => {
    const workDir = makeScratchDir("penguin-set-reject-");
    const settingPkg = libraryPluginPackages(REPO_ROOT).find((p) => p.name === SETTING_PLUGIN)!;

    // createTestApp runs beforeSeed(root) before bootTestApp/hmr.ensure(), so the user copy exists at boot.
    const plantUserCopy = async (root: string): Promise<void> => {
      const userPkgDir = path.join(root, "plugins", "node_modules", ...SETTING_PLUGIN.split("/"));
      await fsp.mkdir(userPkgDir, { recursive: true });
      for (const rel of ["package.json", ...settingPkg.files]) {
        await fsp.cp(path.join(settingPkg.dir, rel), path.join(userPkgDir, rel), {
          recursive: true,
        });
      }
      await fsp.writeFile(
        path.join(root, "plugins", "package.json"),
        `${JSON.stringify({
          private: true,
          dependencies: { [SETTING_PLUGIN]: settingPkg.version },
        })}\n`,
        "utf8",
      );
    };

    const badDir = path.join(workDir, "bad-app-plugins");
    await fsp.mkdir(badDir, { recursive: true });

    // 1. Missing app plugin never falls back to <root>/plugins.
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/@prismshadow\/penguin-plugin-setting/);

    // 2. Wrong package name (altering ONLY `name`) is rejected.
    await stageAppPlugins(badDir, [settingPkg]);
    const badPkgDir = path.join(badDir, ...SETTING_PLUGIN.split("/"));
    const pkgFile = path.join(badPkgDir, "package.json");
    const realPkg = JSON.parse(await fsp.readFile(pkgFile, "utf8")) as Record<string, unknown>;
    await fsp.writeFile(
      pkgFile,
      `${JSON.stringify({ ...realPkg, name: "@wrong/setting" }, null, 2)}\n`,
      "utf8",
    );
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/@prismshadow\/penguin-plugin-setting/);

    // 3. Replaces-only plugin in app-plugins/ is rejected.
    const extBuildDir = path.join(workDir, "ext-uiprefs");
    const extPkgName = "@acme/ui-prefs-replacement";
    await compileUiPrefsOverride(extBuildDir, extPkgName, "ext-ts-v1");
    await fsp.rm(badPkgDir, { recursive: true, force: true });
    await fsp.mkdir(badPkgDir, { recursive: true });
    await fsp.writeFile(
      pkgFile,
      `${JSON.stringify({
        name: SETTING_PLUGIN,
        version: "0.1.0",
        type: "module",
        main: "./dist/index.js",
      })}\n`,
      "utf8",
    );
    await fsp.cp(path.join(extBuildDir, "ifaces.json"), path.join(badPkgDir, "ifaces.json"));
    await fsp.cp(path.join(extBuildDir, "dist"), path.join(badPkgDir, "dist"), { recursive: true });
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/must provide modules directly, not replacements/);

    // 4. Same compiled override enabled as an optional project plugin replaces UiPrefsRepo over web.db.
    const installOptionalOverride = async (root: string): Promise<void> => {
      const target = path.join(root, "plugins", "node_modules", ...extPkgName.split("/"));
      await fsp.mkdir(target, { recursive: true });
      for (const rel of ["package.json", "ifaces.json", "dist"]) {
        await fsp.cp(path.join(extBuildDir, rel), path.join(target, rel), { recursive: true });
      }
      await fsp.writeFile(
        path.join(root, "plugins", "package.json"),
        `${JSON.stringify({ private: true, dependencies: { [extPkgName]: "0.1.0" } })}\n`,
        "utf8",
      );
      const proj = projectDir(root, "proj-proof");
      await fsp.mkdir(proj, { recursive: true });
      await fsp.writeFile(
        path.join(proj, ".project_config.toml"),
        `models = []\n[plugins]\n"${extPkgName}" = "*"\n`,
        "utf8",
      );
    };

    appHandle = await createTestApp({ durableDatabase: true, beforeSeed: installOptionalOverride });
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
      (await appHandle.app.request("/api/admin/settings", { headers: { cookie: admin.cookie } }))
        .status,
    ).toBe(200);
  }, 30_000);
});
