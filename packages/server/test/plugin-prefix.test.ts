import fs from "node:fs/promises";
import { readBootPlugins } from "@prismshadow/penguin-library-plugin/loader";
import path from "node:path";
import { parse, stringify } from "smol-toml";
import { afterEach, describe, expect, it } from "vitest";
import { usePushedPluginLibrary } from "@prismshadow/penguin-core";
import {
  pluginsPrefix,
  isBuiltinStagedInPrefix,
  packPackageDirectory,
} from "@prismshadow/penguin-library-plugin/install";
import type { InstalledPluginsResponse } from "../src/api/types.js";
import { shipHybrids, writeClassPackage, type HybridPackage } from "./plugin-fixtures.js";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const SETTING_PKG = "@prismshadow/penguin-library-setting";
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

describe("plugin prefix", () => {
  let t: TestApp | undefined;

  afterEach(async () => {
    usePushedPluginLibrary(null);
    await t?.cleanup();
    t = undefined;
  });

  it("installs active required and builtin plugins into <root>/plugins/", async () => {
    t = await createTestApp({ durableDatabase: true });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const { machineId } = (await (
      await admin.get("/api/projects/default_project/plugins/installed")
    ).json()) as InstalledPluginsResponse;

    const prefix = pluginsPrefix(t.root);
    expect(await isBuiltinStagedInPrefix(prefix, SETTING_PKG)).toBe(true);

    await shipHybrids(t, LOCKED_PRE);
    expect(await t.reload()).toBe(true);

    expect(await isBuiltinStagedInPrefix(prefix, LOCKED_PRE.name)).toBe(true);
    const del = await admin.delete(
      `/api/projects/default_project/plugins/installed?specifier=${encodeURIComponent(LOCKED_PRE.name)}&machineId=${machineId}`,
    );
    expect(del.status).toBe(200);
    expect(await readBootPlugins(t.root)).not.toContain(LOCKED_PRE.name);
  }, 30_000);

  it("activates an uploaded tarball on this machine and loads it again after restart", async () => {
    t = await createTestApp({ durableDatabase: true });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const dir = path.join(t.root, "author");
    await writeClassPackage(dir, PERSISTENT_PLUGIN);
    const manifest = path.join(dir, "package.json");
    await fs.writeFile(
      manifest,
      JSON.stringify({ ...JSON.parse(await fs.readFile(manifest, "utf8")), version: "1.0.0" }),
    );
    const packed = await packPackageDirectory(dir, t.root);
    const res = await admin.post("/api/projects/default_project/plugins/installed/archive", {
      dataBase64: (await fs.readFile(packed)).toString("base64"),
    });
    expect(res.status, await res.text()).toBe(201);
    await fs.rm(dir, { recursive: true });
    await fs.unlink(packed);
    const isLoaded = async (app: TestApp) => {
      const client = apiClient(app.app, (await loginAdmin(app.app)).cookie);
      const view = (await (
        await client.get("/api/projects/default_project/plugins/installed")
      ).json()) as InstalledPluginsResponse;
      return view.plugins.find((p) => p.specifier === PERSISTENT_PLUGIN.name)?.active === true;
    };

    expect(await isLoaded(t)).toBe(true);
    const file = path.join(t.root, "plugins.lock");
    const lock = parse(await fs.readFile(file, "utf8"));
    expect(lock.version).toBe(1);
    expect(lock.plugins).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: SETTING_PKG }),
        { name: PERSISTENT_PLUGIN.name, version: "1.0.0", integrity: expect.any(String) },
      ]),
    );
    await fs.writeFile(
      file,
      stringify({
        version: 1,
        plugins: [{ name: PERSISTENT_PLUGIN.name, version: "0.0.1", integrity: "outdated" }],
      }),
    );
    expect(await readBootPlugins(t.root)).toEqual([PERSISTENT_PLUGIN.name]);
    t = await restartTestApp(t);
    expect(await isLoaded(t)).toBe(true);

    await fs.writeFile(path.join(t.root, "plugins.lock"), "invalid = [");
    t = await restartTestApp(t);
    expect(await isLoaded(t)).toBe(true);
    expect(await readBootPlugins(t.root)).toContain(PERSISTENT_PLUGIN.name);
  }, 30_000);
});
