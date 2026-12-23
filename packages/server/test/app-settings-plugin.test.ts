import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { PLATFORM_DB_RESOURCE_ID, type Db } from "@prismshadow/penguin-library-db";
import { installPackageTarballToDirectory } from "@prismshadow/penguin-library-bootstrap/tarball";
import { packPackageDirectory } from "@prismshadow/penguin-library-plugin/install";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import { libraryPluginPackages, stageAppPlugins } from "../../../scripts/lib/app-plugins.mjs";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  removeTempRoot,
  restartTestApp,
  type TestApp,
} from "./helpers.js";
import { hybridPackageFiles } from "./plugin-fixtures.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const REQUIRED_PLUGINS = libraryPluginPackages(REPO_ROOT);
const SETTING_PKG = REQUIRED_PLUGINS.find(
  (p) => p.name === "@prismshadow/penguin-library-setting",
)!;
const DB_PKG = REQUIRED_PLUGINS.find((p) => p.name === "@prismshadow/penguin-library-db")!;

async function stageTaggedSetting(destDir: string, tag: string): Promise<void> {
  await stageAppPlugins(destDir, REQUIRED_PLUGINS);
  const dist = path.join(destDir, SETTING_PKG.name, "dist");
  for await (const chunk of fsp.glob("**/*.js", { cwd: dist })) {
    const file = path.join(dist, chunk);
    const js = await fsp.readFile(file, "utf8");
    const patched = js.replace(
      /installId:\s*(ensureInstallId\d*\([^)]+\))/,
      (_, expr: string) => `installId: \`\${${expr}}:${tag}\``,
    );
    if (patched === js) continue;
    await fsp.writeFile(file, patched, "utf8");
    return;
  }
  throw new Error(`Expected installId expression under ${dist}`);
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
    while (dirsToClean.length > 0) await removeTempRoot(dirsToClean.pop()!);
  });

  it("boots without projects over real web.db, honors pushed precedence, refuses invalid pushed generation, and keeps prefs across reload and restart", async () => {
    const workDir = makeScratchDir("penguin-set-live-");
    const appPluginsDir = path.join(workDir, APP_PLUGINS_DIR);
    await stageAppPlugins(appPluginsDir, REQUIRED_PLUGINS);

    // Boot Setting from the actual npm tarball. A missing chunk must not survive from dev staging.
    const settingDir = path.join(appPluginsDir, SETTING_PKG.name);
    const archive = await packPackageDirectory(SETTING_PKG.dir, workDir);
    await expect(
      installPackageTarballToDirectory(archive, path.join(workDir, "ordinary"), SETTING_PKG.name),
    ).rejects.toThrow(/needs npm to install: it depends on/);
    await fsp.rm(settingDir, { recursive: true });
    await installPackageTarballToDirectory(archive, settingDir, SETTING_PKG.name, {
      expectedVersion: SETTING_PKG.version,
      expectedTop: "package",
      admissionMode: "entry-closure",
    });

    for (const file of ["package.json", "ifaces.json", "dist/index.js"]) {
      expect(await fsp.readFile(path.join(settingDir, file))).toEqual(
        await fsp.readFile(path.join(SETTING_PKG.dir, file)),
      );
    }
    appHandle = await createTestApp({ durableDatabase: true, appPluginsDir });
    const session = await loginAdmin(appHandle.app);
    const admin = apiClient(appHandle.app, session.cookie);
    const installId = async () =>
      ((await (await appHandle!.app.request("/api/install")).json()) as { installId: string })
        .installId;

    expect(
      ((await (await admin.get("/api/contributions")).json()) as { modules: unknown[] }).modules,
    ).toEqual([]);
    expect((await admin.get("/api/languages")).status).toBe(200);
    expect((await admin.get("/api/admin/settings")).status).toBe(200);
    expect((await admin.put("/api/me/prefs", { kept: "before-swap" })).status).toBe(200);
    const row = appHandle.deps.db
      .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
      .get(session.user.userId) as { prefs_json: string };
    expect(JSON.parse(row.prefs_json)).toEqual({ kept: "before-swap" });
    expect(appHandle.deps.tree.has("DbModule")).toBe(true);
    expect(
      appHandle.deps.tree
        .api<Db>("DbModule", "db")
        .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
        .get(session.user.userId),
    ).toEqual(row);
    const baseInstallId = await installId();
    expect(baseInstallId).toBe(
      (await fsp.readFile(path.join(appHandle.root, "install-id"), "utf8")).trim(),
    );

    // Invalid pushed app-plugins/ rejects reload rather than falling through to installed.
    const badPushed = path.join(workDir, "bad-pushed");
    await fsp.mkdir(path.join(badPushed, "plugins", APP_PLUGINS_DIR), { recursive: true });
    await fsp.writeFile(
      path.join(badPushed, "plugins", APP_PLUGINS_DIR, "package.json"),
      JSON.stringify({ private: true, dependencies: {} }),
    );
    const hmr = appHandle.deps.hmr as { assetsDir(): string | null };
    const prevAssetsDir = hmr.assetsDir.bind(hmr);
    expect(
      await appHandle.reload({
        write: async () => {
          hmr.assetsDir = () => badPushed;
        },
        undo: async () => {
          hmr.assetsDir = prevAssetsDir;
        },
      }),
    ).toBe(false);
    expect(await installId()).toBe(baseInstallId);

    // Valid pushed generation takes precedence and preserves web.db prefs across reload and restart.
    const pushed = path.join(workDir, "pushed");
    await stageTaggedSetting(path.join(pushed, "plugins", APP_PLUGINS_DIR), "pushed-v2");
    hmr.assetsDir = () => pushed;
    expect(await appHandle.reload()).toBe(true);
    expect(await installId()).toBe(`${baseInstallId}:pushed-v2`);
    expect(await (await admin.get("/api/me/prefs")).json()).toEqual({
      prefs: { kept: "before-swap" },
    });

    const restarted = path.join(workDir, "restart", APP_PLUGINS_DIR);
    await stageTaggedSetting(restarted, "staged-v2");
    appHandle = await restartTestApp(appHandle, { appPluginsDir: restarted });
    const reopened = apiClient(appHandle.app, (await loginAdmin(appHandle.app)).cookie);
    expect(await installId()).toBe(`${baseInstallId}:staged-v2`);
    expect(await (await reopened.get("/api/me/prefs")).json()).toEqual({
      prefs: { kept: "before-swap" },
    });
  }, 30_000);

  it("refuses missing, misnamed, or replaces-only required plugins without user fallback, and supports named UiPrefsRepo replacement", async () => {
    const workDir = makeScratchDir("penguin-set-reject-");
    const stagedUserPlugins = path.join(workDir, "user-staged");
    await stageAppPlugins(stagedUserPlugins, REQUIRED_PLUGINS);
    const plantUserCopy = async (root: string): Promise<void> => {
      const userPkgDir = path.join(root, "plugins", "node_modules", ...SETTING_PKG.name.split("/"));
      await fsp.mkdir(path.dirname(userPkgDir), { recursive: true });
      await fsp.cp(path.join(stagedUserPlugins, ...SETTING_PKG.name.split("/")), userPkgDir, {
        recursive: true,
      });
      await fsp.writeFile(
        path.join(root, "plugins", "package.json"),
        JSON.stringify({
          private: true,
          dependencies: { [SETTING_PKG.name]: SETTING_PKG.version },
        }),
      );
    };

    const badDir = path.join(workDir, "bad-app-plugins");
    await stageAppPlugins(
      badDir,
      REQUIRED_PLUGINS.filter((pkg) => pkg.name !== SETTING_PKG.name),
    );
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/@prismshadow\/penguin-library-setting/);

    await stageAppPlugins(badDir, REQUIRED_PLUGINS);
    const badPkgDir = path.join(badDir, ...SETTING_PKG.name.split("/"));
    const pkgFile = path.join(badPkgDir, "package.json");
    const realPkg = JSON.parse(await fsp.readFile(pkgFile, "utf8")) as Record<string, unknown>;
    await fsp.writeFile(pkgFile, JSON.stringify({ ...realPkg, name: "@wrong/setting" }));
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/@prismshadow\/penguin-library-setting/);

    await fsp.rm(badPkgDir, { recursive: true, force: true });
    for (const [rel, body] of Object.entries(
      hybridPackageFiles({
        name: SETTING_PKG.name,
        module: "UiPrefsRepo",
        skills: [],
        replaces: true,
      }),
    )) {
      await fsp.mkdir(path.dirname(path.join(badPkgDir, rel)), { recursive: true });
      await fsp.writeFile(path.join(badPkgDir, rel), body, "utf8");
    }
    await expect(
      createTestApp({ appPluginsDir: badDir, beforeSeed: plantUserCopy }),
    ).rejects.toThrow(/must provide modules directly, not replacements/);

    const overrideHost = new PluginHost();
    overrideHost.use({
      specifier: "@acme/ui-prefs-replacement",
      modules: [],
      replaces: [
        {
          manifest: parseManifest({
            name: "UiPrefsRepo",
            requires: { db: { iface: "penguin#Db" } },
            provides: { UiPrefsStore: "penguin#UiPrefsStore" },
            contributes: {},
            children: [],
          }),
          create: ({ use }) => {
            const db = use.db as DatabaseSync;
            return {
              api: {
                UiPrefsStore: {
                  get(userId: string) {
                    const r = db
                      .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
                      .get(userId) as { prefs_json?: string } | undefined;
                    return JSON.stringify({
                      ...(typeof r?.prefs_json === "string" ? JSON.parse(r.prefs_json) : {}),
                      replacedBy: "override",
                    });
                  },
                  set(userId: string, prefsJson: string) {
                    db.prepare(
                      "INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json",
                    ).run(userId, prefsJson);
                  },
                },
              },
            };
          },
        },
      ],
    });
    appHandle = await createTestApp({ durableDatabase: true, plugins: overrideHost });
    const admin = apiClient(appHandle.app, (await loginAdmin(appHandle.app)).cookie);
    expect((await admin.put("/api/me/prefs", { theme: "light" })).status).toBe(200);
    expect(await (await admin.get("/api/me/prefs")).json()).toEqual({
      prefs: { theme: "light", replacedBy: "override" },
    });
  }, 30_000);

  it("requires @prismshadow/penguin-library-db for DbModule, runs schema contributions, and supports named DbModule replacement", async () => {
    expect(DB_PKG).toBeDefined();
    const workDir = makeScratchDir("penguin-db-plugin-");
    const missingDbDir = path.join(workDir, "missing-db");
    await stageAppPlugins(
      missingDbDir,
      REQUIRED_PLUGINS.filter((pkg) => pkg.name !== DB_PKG.name),
    );
    await expect(createTestApp({ appPluginsDir: missingDbDir })).rejects.toThrow(
      /@prismshadow\/penguin-library-db/,
    );

    const schemaIds: string[] = [];
    let prepareCalls = 0;
    const overrideHost = new PluginHost();
    overrideHost.use({
      specifier: "@acme/db-replacement",
      modules: [],
      replaces: [
        {
          manifest: parseManifest({
            name: "DbModule",
            requires: {},
            provides: { db: "penguin#Db" },
            contributes: {},
            children: [],
          }),
          create: ({ resources, contributions }) => {
            const raw = resources.claim<DatabaseSync>(PLATFORM_DB_RESOURCE_ID);
            if (raw === undefined) {
              throw new Error(`Missing host resource '${PLATFORM_DB_RESOURCE_ID}'`);
            }
            for (const { id, code } of contributions.schemas ?? []) {
              if (typeof code !== "string") throw new TypeError(`Expected SQL for schema '${id}'`);
              schemaIds.push(id);
              raw.exec(code);
            }
            return {
              api: {
                db: {
                  prepare: (sql: string) => {
                    prepareCalls += 1;
                    return raw.prepare(sql);
                  },
                  exec: (sql: string) => raw.exec(sql),
                },
              },
            };
          },
        },
      ],
    });
    appHandle = await createTestApp({ durableDatabase: true, plugins: overrideHost });
    expect(schemaIds.length).toBeGreaterThan(0);
    expect(prepareCalls).toBeGreaterThan(0);
    const session = await loginAdmin(appHandle.app);
    const admin = apiClient(appHandle.app, session.cookie);
    expect((await admin.put("/api/me/prefs", { dbPlugin: "ok" })).status).toBe(200);
    const row = appHandle.deps.db
      .prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?")
      .get(session.user.userId) as { prefs_json: string };
    expect(JSON.parse(row.prefs_json)).toEqual({ dbPlugin: "ok" });
  }, 30_000);
});
