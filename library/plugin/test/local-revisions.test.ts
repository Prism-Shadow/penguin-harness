/**
 * Unit & in-process integration tests for local-first plugin revision snapshots,
 * ESM cache-busting hot-reload, failure recovery, and snapshot rollback (zero Git required).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { bootModules, type ModuleDef, type ModuleTree } from "@prismshadow/penguin-core/kernel";
import { HotResources } from "@prismshadow/penguin-hmr";
import { PLUGINS_RESOURCE_ID, type PluginHost } from "../src/host.js";
import { loadPluginHost, PLUGINS_FILE } from "../src/loader.js";
import {
  listPluginRevisions,
  MAX_PLUGIN_REVISIONS,
  pluginRevisionsDir,
  restorePluginRevision,
  safePluginRevisionSpec,
  snapshotPluginPackage,
} from "../src/local-revisions.js";
import {
  bindPluginPlatformPorts,
  type PluginPlatformPorts,
  type ReassemblyChange,
} from "../src/ports.js";
import { installedPluginRoutes } from "../src/routes/plugins-installed.js";
import { decorators, lower } from "./fixtures/plugin-fixtures.js";

bindPluginPlatformPorts({
  unpackedAssetsDir: (dir) => dir,
  platformIfaceTable: { ifaces: {}, types: {} },
  isDevProfile: () => false,
} satisfies PluginPlatformPorts);

const SPEC = "@acme/hot-demo";
const LOG_KEY = "__penguinLocalReloadTestLog";

function testLog(): string[] {
  const g = globalThis as Record<string, unknown>;
  if (!Array.isArray(g[LOG_KEY])) g[LOG_KEY] = [];
  return g[LOG_KEY] as string[];
}

/** Writes a valid built plugin package (with optional broken import or setup failure) into `dir`. */
async function writeHotPlugin(
  dir: string,
  opts: {
    name?: string;
    version: string;
    tag: string;
    throwOnImport?: boolean;
    throwOnSetup?: boolean;
    extraFiles?: Record<string, string>;
  },
): Promise<void> {
  const name = opts.name ?? SPEC;
  await fs.mkdir(path.join(dir, "dist"), { recursive: true });
  await fs.mkdir(path.join(dir, "skills", "demo"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name,
        version: opts.version,
        type: "module",
        main: "./dist/index.js",
        exports: { ".": { import: "./dist/index.js" } },
        files: ["dist", "skills", "ifaces.json", "README.md"],
      },
      null,
      2,
    ),
    "utf8",
  );
  await fs.writeFile(path.join(dir, "README.md"), `# ${name} (${opts.tag})\n`, "utf8");
  await fs.writeFile(
    path.join(dir, "skills", "demo", "SKILL.md"),
    `---\nname: demo\ndescription: tag ${opts.tag}\n---\n\nBody for ${opts.tag}\n`,
    "utf8",
  );
  await fs.writeFile(
    path.join(dir, "ifaces.json"),
    JSON.stringify(
      {
        ifaces: {
          [`${name}#DemoProbe`]: {
            name: "DemoProbe",
            methods: { tag: { params: [], returns: "string" } },
            slots: {},
          },
        },
        types: {},
        modules: {
          HotDemoModule: {
            name: "HotDemoModule",
            requires: {},
            provides: { probe: `${name}#DemoProbe` },
            contributes: {},
            children: [],
          },
        },
        plugin: { modules: ["HotDemoModule"], replaces: [] },
      },
      null,
      2,
    ),
    "utf8",
  );

  const source = opts.throwOnImport
    ? `throw new Error("boom-on-import-${opts.tag}");\nexport default { modules: [] };\n`
    : lower(`
        import { Module, Provide } from ${JSON.stringify(decorators)};
        @Module()
        export class HotDemoModule {
          @Provide() probe!: { tag(): string };
          setup(ctx: { effect(fn: () => void): void }) {
            const log = ((globalThis as Record<string, unknown>)[${JSON.stringify(LOG_KEY)}] ??= []) as string[];
            log.push("setup:" + ${JSON.stringify(opts.tag)});
            ${opts.throwOnSetup ? `throw new Error("boom-on-setup-${opts.tag}");` : ""}
            ctx.effect(() => {
              log.push("teardown:" + ${JSON.stringify(opts.tag)});
            });
            this.probe = { tag: () => ${JSON.stringify(opts.tag)} };
          }
        }
        export default { modules: [HotDemoModule] };
      `);
  await fs.writeFile(path.join(dir, "dist", "index.js"), source, "utf8");

  if (opts.extraFiles) {
    for (const [rel, content] of Object.entries(opts.extraFiles)) {
      const target = path.join(dir, ...rel.split("/"));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content, "utf8");
    }
  }
}

describe("local plugin revision snapshots", () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-local-rev-"));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("snapshots plugin files while excluding node_modules and .git, enforces rolling max 10 retention, and restores atomically", async () => {
    const pkgDir = path.join(root, "plugins", "node_modules", "@acme", "hot-demo");
    await writeHotPlugin(pkgDir, {
      version: "1.0.0",
      tag: "r0",
      extraFiles: {
        "node_modules/heavy-dep/index.js": "export const heavy = true;",
        ".git/HEAD": "ref: refs/heads/main\n",
      },
    });

    expect(safePluginRevisionSpec(SPEC)).toBe("@acme__hot-demo");

    // Create 12 revisions with distinct payloads so rolling pruning (max 10) is exercised.
    const createdIds: string[] = [];
    for (let i = 1; i <= 12; i += 1) {
      await fs.writeFile(path.join(pkgDir, "README.md"), `# rev ${i}\n`, "utf8");
      const rev = await snapshotPluginPackage(root, SPEC, pkgDir, `rev-${i}`);
      createdIds.push(rev.id);
      expect(rev.specifier).toBe(SPEC);
      expect(rev.version).toBe("1.0.0");
      expect(rev.sha8).toMatch(/^[0-9a-f]{8}$/);
      expect(rev.sizeBytes).toBeGreaterThan(0);
      expect(existsSync(rev.archivePath)).toBe(true);
    }

    const listed = await listPluginRevisions(root, SPEC);
    expect(listed).toHaveLength(MAX_PLUGIN_REVISIONS);
    // Newest first: rev-12 down to rev-3; rev-1 and rev-2 pruned from index AND disk.
    expect(listed[0]?.note).toBe("rev-12");
    expect(listed[MAX_PLUGIN_REVISIONS - 1]?.note).toBe("rev-3");
    const revDir = pluginRevisionsDir(root, SPEC);
    expect(existsSync(path.join(revDir, `${createdIds[0]}.tgz`))).toBe(false);
    expect(existsSync(path.join(revDir, `${createdIds[1]}.tgz`))).toBe(false);
    expect(existsSync(path.join(revDir, `${createdIds[2]}.tgz`))).toBe(true);

    // Mutate package dir, then restore rev-3 and verify files + preserved node_modules.
    await fs.writeFile(path.join(pkgDir, "README.md"), "# mutated\n", "utf8");
    await fs.writeFile(path.join(pkgDir, "stale-extra.txt"), "should disappear", "utf8");

    const rev3 = listed[MAX_PLUGIN_REVISIONS - 1]!;
    const restored = await restorePluginRevision(root, SPEC, rev3.id, pkgDir);
    expect(restored.id).toBe(rev3.id);
    expect(await fs.readFile(path.join(pkgDir, "README.md"), "utf8")).toBe("# rev 3\n");
    expect(existsSync(path.join(pkgDir, "stale-extra.txt"))).toBe(false);
    // Excluded .git was not archived; existing node_modules was preserved across the atomic swap!
    expect(existsSync(path.join(pkgDir, ".git"))).toBe(false);
    expect(existsSync(path.join(pkgDir, "node_modules", "heavy-dep", "index.js"))).toBe(true);
  });
});

describe("in-process plugin hot-reload & rollback routes", () => {
  let root: string;
  let resources: HotResources;
  let host: PluginHost;
  let tree: ModuleTree | null;
  let app: Hono<AppEnv>;
  let isAdminUser = true;
  const savedDevPlugins = process.env.PENGUIN_DEV_PLUGINS;

  async function bootCurrentTree(): Promise<{ nextHost: PluginHost; nextTree: ModuleTree }> {
    const nextHost = await loadPluginHost(resources, root, null, "local-machine");
    const rootDef: ModuleDef = {
      manifest: {
        name: "TestPlatform",
        requires: {},
        provides: {},
        contributes: {},
        children: ["*"],
      },
      children: [...nextHost.modules()],
      create: () => ({ api: {} }),
    };
    const nextTree = await bootModules(rootDef, {
      ifaces: nextHost.ifaces({ ifaces: {}, types: {} }),
      resources,
    });
    return { nextHost, nextTree };
  }

  /**
   * Simulates `platformImpl.reassemble` in-process: parks/disposes the previous tree
   * (invoking every module's `ctx.effect` teardown), boots the new tree on the same
   * `process.pid`, and on boot failure runs `change.undo()` and restores the previous tree.
   */
  async function reassemble(change?: ReassemblyChange): Promise<boolean> {
    await change?.write();
    tree?.dispose();
    tree = null;
    try {
      const { nextHost, nextTree } = await bootCurrentTree();
      host = nextHost;
      tree = nextTree;
      resources.register(PLUGINS_RESOURCE_ID, nextHost);
      return true;
    } catch {
      await change?.undo();
      const { nextHost, nextTree } = await bootCurrentTree();
      host = nextHost;
      tree = nextTree;
      resources.register(PLUGINS_RESOURCE_ID, nextHost);
      return false;
    }
  }

  function currentProbeTag(): string | null {
    if (tree === null) return null;
    try {
      const probe = tree.api<{ tag(): string }>("HotDemoModule", "probe");
      return probe.tag();
    } catch {
      return null;
    }
  }

  beforeEach(async () => {
    delete process.env.PENGUIN_DEV_PLUGINS;
    (globalThis as Record<string, unknown>)[LOG_KEY] = [];
    isAdminUser = true;
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-hot-reload-"));
    await fs.mkdir(path.join(root, "projects", "p1"), { recursive: true });
    await fs.writeFile(
      path.join(root, "projects", "p1", PLUGINS_FILE),
      `models = []\n[plugins]\n${JSON.stringify(SPEC)} = "*"\n`,
      "utf8",
    );
    await fs.mkdir(path.join(root, "plugins"), { recursive: true });
    await fs.writeFile(
      path.join(root, "plugins", "package.json"),
      JSON.stringify({ name: "penguin-plugins", private: true, version: "0.0.0" }),
      "utf8",
    );
    const activeDir = path.join(root, "plugins", "node_modules", "@acme", "hot-demo");
    await writeHotPlugin(activeDir, { version: "1.0.0", tag: "v1" });

    resources = new HotResources();
    const initial = await bootCurrentTree();
    host = initial.nextHost;
    tree = initial.nextTree;
    resources.register(PLUGINS_RESOURCE_ID, host);

    const routes = installedPluginRoutes({
      root,
      machineId: "local-machine",
      assetsDir: () => null,
      running: () => ({
        loaded: new Set(host.entries().keys()),
        skipped: host.skipped(),
        unsatisfied: host.unsatisfied(),
      }),
      projectConfig: {
        getPluginTables: async () => ({ all: { [SPEC]: {} }, machines: {} }),
        setPluginTables: async () => {},
      } as never,
      access: {
        requireProjectAccess: () => {},
      } as never,
      apply: (change) => reassemble(change),
      packages: {} as never,
      syncFleet: () => {},
    });

    app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("*", async (c, next) => {
      c.set("user", { userId: "u1", username: "admin", isAdmin: isAdminUser } as never);
      await next();
    });
    app.route("/api/projects/:projectId/plugins/installed", routes);
  });

  afterEach(async () => {
    tree?.dispose();
    tree = null;
    if (savedDevPlugins === undefined) delete process.env.PENGUIN_DEV_PLUGINS;
    else process.env.PENGUIN_DEV_PLUGINS = savedDevPlugins;
    await fs.rm(root, { recursive: true, force: true });
  });

  it("hot-reloads modified module code in-process with the same PID, runs previous effect() teardown, recovers from failures, and rolls back cleanly", async () => {
    const startPid = process.pid;
    expect(currentProbeTag()).toBe("v1");
    expect(testLog()).toEqual(["setup:v1"]);

    // 1. Prepare a local sourceDir (zero Git!) with v2 code and call POST /local-reload.
    const srcV2 = path.join(root, "local-src-v2");
    await writeHotPlugin(srcV2, { version: "2.0.0", tag: "v2" });

    const reloadRes = await app.request("/api/projects/p1/plugins/installed/local-reload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC, sourceDir: srcV2, note: "upgrade to v2" }),
    });
    expect(reloadRes.status).toBe(200);
    const reloadBody = (await reloadRes.json()) as {
      ok: boolean;
      specifier: string;
      snapshotId: string | null;
      reloadedAt: string;
      pid: number;
    };
    expect(reloadBody.ok).toBe(true);
    expect(reloadBody.specifier).toBe(SPEC);
    expect(reloadBody.snapshotId).toBeTruthy();
    expect(reloadBody.pid).toBe(startPid);

    // Previous v1 effect() teardown ran AND new v2 module code is live in the SAME process!
    expect(currentProbeTag()).toBe("v2");
    expect(testLog()).toEqual(["setup:v1", "teardown:v1", "setup:v2"]);

    // GET /revisions lists the pre-reload v1 snapshot.
    const revRes = await app.request(
      `/api/projects/p1/plugins/installed/revisions?specifier=${encodeURIComponent(SPEC)}`,
    );
    expect(revRes.status).toBe(200);
    const revBody = (await revRes.json()) as {
      specifier: string;
      revisions: Array<{ id: string; version: string | null; note?: string }>;
    };
    expect(revBody.specifier).toBe(SPEC);
    expect(revBody.revisions).toHaveLength(1);
    expect(revBody.revisions[0]).toMatchObject({
      id: reloadBody.snapshotId,
      version: "1.0.0",
      note: "upgrade to v2",
    });

    // 2. Failure recovery A: new sourceDir throws at import time -> automatically restores v2!
    const brokenImportSrc = path.join(root, "local-src-broken-import");
    await writeHotPlugin(brokenImportSrc, {
      version: "3.0.0-bad",
      tag: "bad-import",
      throwOnImport: true,
    });
    const badImportRes = await app.request("/api/projects/p1/plugins/installed/local-reload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC, sourceDir: brokenImportSrc }),
    });
    expect(badImportRes.status).toBe(422);
    const badImportBody = (await badImportRes.json()) as {
      error: { code: string; message: string; details?: Record<string, string> };
    };
    expect(badImportBody.error.code).toBe("plugin_reload_failed");
    expect(badImportBody.error.details?.restoredSnapshotId).toBeTruthy();
    // Live tree and disk were restored to healthy v2!
    expect(currentProbeTag()).toBe("v2");
    expect(host.skipped().has(SPEC)).toBe(false);

    // 3. Failure recovery B: new sourceDir throws inside setup() -> undo() restores v2!
    const brokenSetupSrc = path.join(root, "local-src-broken-setup");
    await writeHotPlugin(brokenSetupSrc, {
      version: "3.0.1-bad",
      tag: "bad-setup",
      throwOnSetup: true,
    });
    const badSetupRes = await app.request("/api/projects/p1/plugins/installed/local-reload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC, sourceDir: brokenSetupSrc }),
    });
    expect(badSetupRes.status).toBe(500);
    const badSetupBody = (await badSetupRes.json()) as {
      error: { code: string; details?: Record<string, string> };
    };
    expect(badSetupBody.error.code).toBe("plugin_reload_failed");
    expect(badSetupBody.error.details?.restoredSnapshotId).toBeTruthy();
    expect(currentProbeTag()).toBe("v2");

    // 4. Rollback to the original v1 snapshot in-process (proving ESM cache-busting on rollback!).
    const rollbackRes = await app.request("/api/projects/p1/plugins/installed/rollback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC, revisionId: reloadBody.snapshotId }),
    });
    expect(rollbackRes.status).toBe(200);
    const rollbackBody = (await rollbackRes.json()) as {
      ok: boolean;
      specifier: string;
      restoredRevision: { id: string; version: string | null };
      pid: number;
    };
    expect(rollbackBody.ok).toBe(true);
    expect(rollbackBody.specifier).toBe(SPEC);
    expect(rollbackBody.restoredRevision.id).toBe(reloadBody.snapshotId);
    expect(rollbackBody.restoredRevision.version).toBe("1.0.0");
    expect(rollbackBody.pid).toBe(startPid);

    // Live process is back on v1 and v2's teardown ran!
    expect(currentProbeTag()).toBe("v1");
    expect(testLog().at(-2)).toBe("teardown:v2");
    expect(testLog().at(-1)).toBe("setup:v1");
  });

  it("supports reloading via PENGUIN_DEV_PLUGINS without explicit sourceDir and gates endpoints to admins", async () => {
    const devDir = path.join(root, "dev-checkout-demo");
    await writeHotPlugin(devDir, { version: "1.5.0", tag: "v-dev" });
    process.env.PENGUIN_DEV_PLUGINS = devDir;

    // Non-admin is refused with 403 on all three endpoints.
    isAdminUser = false;
    for (const req of [
      app.request(
        `/api/projects/p1/plugins/installed/revisions?specifier=${encodeURIComponent(SPEC)}`,
      ),
      app.request("/api/projects/p1/plugins/installed/local-reload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ specifier: SPEC }),
      }),
      app.request("/api/projects/p1/plugins/installed/rollback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ specifier: SPEC }),
      }),
    ]) {
      const res = await req;
      expect(res.status).toBe(403);
    }

    // Admin reloads via PENGUIN_DEV_PLUGINS with no explicit sourceDir.
    isAdminUser = true;
    const res = await app.request("/api/projects/p1/plugins/installed/local-reload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC }),
    });
    expect(res.status).toBe(200);
    expect(currentProbeTag()).toBe("v-dev");

    // Rollback with omitted revisionId restores the newest snapshot (v1).
    const rbRes = await app.request("/api/projects/p1/plugins/installed/rollback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ specifier: SPEC }),
    });
    expect(rbRes.status).toBe(200);
    expect(currentProbeTag()).toBe("v1");
  });
});
