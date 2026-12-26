/**
 * `<root>/plugins.lock` (TOML) and unified `<root>/plugins/node_modules/` boot behavior.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { usePushedPluginLibrary } from "@prismshadow/penguin-core";
import { pluginsPrefix, prefixDependencies } from "@prismshadow/penguin-library-plugin/install";
import {
  BUILTIN_ARCHIVE_PREFIX,
  PLUGINS_LOCK_VERSION,
  isBuiltinStagedInPrefix,
  pluginsLockPath,
  readPluginsLock,
} from "@prismshadow/penguin-library-plugin/plugins-lock";
import { APP_PLUGINS_DIR_RESOURCE_ID, type AppPluginsRoot } from "../src/hmr/platform.js";
import type { InstalledPluginsResponse } from "../src/api/types.js";
import { shipHybrids, writeClassPackage, type HybridPackage } from "./plugin-fixtures.js";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const SETTING_PKG = "@prismshadow/penguin-library-setting";

function requiredAppPlugins(app: TestApp): string[] {
  const pinned = app.deps.hmr.resources.claim<AppPluginsRoot>(APP_PLUGINS_DIR_RESOURCE_ID);
  return [...(pinned?.required ?? [SETTING_PKG])];
}

function requiredLockEntries(names: readonly string[]) {
  return names.map((name) => ({
    name,
    version: expect.any(String),
    integrity: expect.stringMatching(/^sha512-/),
  }));
}

const LOCKED_PRE: HybridPackage = {
  name: "@penguinharness/lock-pre",
  module: "LockPre",
  skills: ["lock-pre-skill"],
  card: { preinstall: true },
};

const PERSISTENT_PLUGIN = {
  name: "@acme/lock-persistent",
  module: "LockPersistent",
};

describe("<root>/plugins.lock", { timeout: 30_000 }, () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    await t?.cleanup();
    t = undefined;
  });

  it("installs active required and builtin plugins into <root>/plugins/ and records them in plugins.lock", async () => {
    t = await createTestApp({ durableDatabase: true });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const { machineId } = (await (
      await admin.get("/api/projects/default_project/plugins/installed")
    ).json()) as InstalledPluginsResponse;

    const prefix = pluginsPrefix(t.root);
    const required = requiredAppPlugins(t);
    expect(required).toContain(SETTING_PKG);
    expect(await isBuiltinStagedInPrefix(prefix, SETTING_PKG)).toBe(true);
    expect((await prefixDependencies(prefix))[SETTING_PKG]).toMatch(
      new RegExp(`^${BUILTIN_ARCHIVE_PREFIX}`),
    );
    expect(await readPluginsLock(t.root)).toEqual({
      version: PLUGINS_LOCK_VERSION,
      plugins: requiredLockEntries(required),
    });

    await shipHybrids(t, LOCKED_PRE);
    expect(await t.reload()).toBe(true);

    expect(await isBuiltinStagedInPrefix(prefix, LOCKED_PRE.name)).toBe(true);
    expect(await readPluginsLock(t.root)).toEqual({
      version: PLUGINS_LOCK_VERSION,
      plugins: [
        ...requiredLockEntries(required),
        {
          name: LOCKED_PRE.name,
          version: "1.0.0",
          integrity: expect.stringMatching(/^sha512-/),
        },
      ],
    });
    const rawToml = await fs.readFile(pluginsLockPath(t.root), "utf8");
    expect(rawToml).toContain("[[plugins]]");
    expect(rawToml).not.toMatch(/source|machine_id|app_plugins/);

    const del = await admin.delete(
      `/api/projects/default_project/plugins/installed?specifier=${encodeURIComponent(LOCKED_PRE.name)}&machineId=${machineId}`,
    );
    expect(del.status).toBe(200);
    expect((await readPluginsLock(t.root))?.plugins.map((p) => p.name)).toEqual(required);
  });

  it("reloads plugins from <root>/plugins/node_modules/ across restart and self-heals a missing or corrupt lockfile", async () => {
    t = await createTestApp({ durableDatabase: true });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const { machineId } = (await (
      await admin.get("/api/projects/default_project/plugins/installed")
    ).json()) as InstalledPluginsResponse;

    const prefix = pluginsPrefix(t.root);
    await writeClassPackage(
      path.join(prefix, "node_modules", PERSISTENT_PLUGIN.name),
      PERSISTENT_PLUGIN,
    );
    await t.deps.projectConfigService.setPluginTables("default_project", {
      all: {},
      machines: { [machineId]: { [PERSISTENT_PLUGIN.name]: {} } },
    });
    expect(await t.reload()).toBe(true);
    const required = requiredAppPlugins(t);
    const locked = await readPluginsLock(t.root);
    expect(locked).toEqual({
      version: PLUGINS_LOCK_VERSION,
      plugins: [
        ...requiredLockEntries(required),
        {
          name: PERSISTENT_PLUGIN.name,
          version: "0.0.0",
          integrity: expect.stringMatching(/^sha512-/),
        },
      ],
    });

    const isLoaded = async (app: TestApp) => {
      const client = apiClient(app.app, (await loginAdmin(app.app)).cookie);
      const view = (await (
        await client.get("/api/projects/default_project/plugins/installed")
      ).json()) as InstalledPluginsResponse;
      return view.plugins.find((p) => p.specifier === PERSISTENT_PLUGIN.name)?.active === true;
    };

    t = await restartTestApp(t);
    expect(await isLoaded(t)).toBe(true);

    await fs.writeFile(pluginsLockPath(t.root), "not = [valid toml", "utf8");
    t = await restartTestApp(t);
    expect(await readPluginsLock(t.root)).toEqual(locked);
    expect(await isLoaded(t)).toBe(true);

    await fs.rm(pluginsLockPath(t.root));
    t = await restartTestApp(t);
    expect(await readPluginsLock(t.root)).toEqual(locked);
    expect(await isLoaded(t)).toBe(true);
  });
});
