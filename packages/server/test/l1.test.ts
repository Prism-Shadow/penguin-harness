import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { projectDir } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import type { ScopeNodes, ServerIdentity } from "@prismshadow/penguin-library-scope";
import { Directory, serverIdPath } from "@prismshadow/penguin-library-scope";
import { hashPassword } from "@prismshadow/penguin-library-auth/password";
import { bootAppDeps, createApp } from "../src/app.js";
import { ChannelHub as HttpChannelHub } from "@prismshadow/penguin-library-http/channel";
import {
  LOOPBACK_NO_PROXY as HTTP_LOOPBACK_NO_PROXY,
  mergedNoProxy as httpMergedNoProxy,
} from "@prismshadow/penguin-library-http/proxy-env";
import { ChannelHub as SessionChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import {
  LOOPBACK_NO_PROXY as PLATFORM_LOOPBACK_NO_PROXY,
  mergedNoProxy as platformMergedNoProxy,
} from "@prismshadow/penguin-library-platform/agent-env";
import { AMSP_PREFIX as LEAF_AMSP_PREFIX } from "@prismshadow/penguin-library-agent-api/prefix";
import { AMSP_PREFIX as BARREL_AMSP_PREFIX } from "@prismshadow/penguin-library-agent-api";
import { resolveHostConfig } from "../src/host-config.js";
import { resolveServerConfig } from "../src/config.js";
import { bootMinimalHost } from "./minimal-host.js";
import { readHarnessInfo } from "../src/hmr/manifest.js";
import {
  UNSATISFIED_PLUGINS_HEADER,
  LEAVE_OUT,
  PLUGINS_UNSATISFIED,
} from "../src/hmr/push-plugins.js";
import { compilePushBundle, pushBundleOptions } from "../../../scripts/push-bundle.mjs";
import {
  TEST_ADMIN_PASSWORD,
  apiClient,
  loginAdmin,
  makeTempRoot,
  removeTempRoot,
  testConfig,
} from "./helpers.js";
import { decorators, lower } from "./plugin-fixtures.js";

const require = createRequire(import.meta.url);
const honoUrl = pathToFileURL(require.resolve("hono")).href;
const minimalPlatformSrc = fileURLToPath(new URL("./minimal-host-platform.ts", import.meta.url));

async function writeFlowerPlugin(
  dir: string,
  version: string,
  bumpMtimeMs?: number,
): Promise<string> {
  const entry = path.join(dir, "index.js");
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "@acme/flower", type: "module", main: "./index.js" }),
    "utf8",
  );
  await fsp.writeFile(
    path.join(dir, "ifaces.json"),
    JSON.stringify({
      ifaces: {
        "@acme/flower#Flower": { name: "Flower", methods: {}, slots: {} },
      },
      types: {},
      modules: {
        Flower: {
          name: "Flower",
          kind: "component",
          requires: {
            nodes: { iface: "@prismshadow/penguin-library-scope#ScopeNodes" },
            identity: { iface: "@prismshadow/penguin-library-scope#ServerIdentity" },
          },
          provides: { Flower: "@acme/flower#Flower" },
          contributes: {
            "HttpModule.routes": [
              { id: "flower.route", prefix: "/api/flower", auth: "none", order: 50 },
            ],
          },
          children: [],
        },
      },
      plugin: { modules: ["Flower"], replaces: [] },
    }),
    "utf8",
  );
  await fsp.writeFile(
    entry,
    lower(`
      import { Bind, Component, Use } from ${JSON.stringify(decorators)};
      import { Hono } from ${JSON.stringify(honoUrl)};
      @Component({
        contributes: {
          "HttpModule.routes": [{ id: "flower.route", prefix: "/api/flower", auth: "none", order: 50 }],
        },
      })
      export class Flower {
        @Use() nodes;
        @Use() identity;
        @Bind("flower.route") route;
        setup() {
          const flower = this.nodes.register("flower", {
            child: () => null,
            create: () => null,
            unlink: () => null,
          });
          const app = new Hono();
          app.get("/", (c) =>
            c.json({ version: ${JSON.stringify(version)}, serverId: this.identity.serverId, scopeId: flower.id }),
          );
          this.route = app;
        }
      }
      export default { modules: [Flower] };
    `),
    "utf8",
  );
  if (bumpMtimeMs !== undefined) {
    const t = new Date(bumpMtimeMs);
    await fsp.utimes(entry, t, t);
  }
  return entry;
}

async function writeIncompatiblePlugin(dir: string): Promise<void> {
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "@acme/stray-slot", type: "module", main: "./index.js" }),
    "utf8",
  );
  await fsp.writeFile(
    path.join(dir, "ifaces.json"),
    JSON.stringify({
      ifaces: {
        "@acme/stray-slot#StraySlot": { name: "StraySlot", methods: {}, slots: {} },
      },
      types: {},
      modules: {
        StraySlot: {
          name: "StraySlot",
          kind: "component",
          requires: {},
          provides: { StraySlot: "@acme/stray-slot#StraySlot" },
          contributes: { "nowhere.slot": [{ id: "stray.one" }] },
          children: [],
        },
      },
      plugin: { modules: ["StraySlot"], replaces: [] },
    }),
    "utf8",
  );
  await fsp.writeFile(
    path.join(dir, "index.js"),
    lower(`
      import { Component } from ${JSON.stringify(decorators)};
      @Component({ contributes: { "nowhere.slot": [{ id: "stray.one" }] } })
      export class StraySlot {}
      export default { modules: [StraySlot] };
    `),
    "utf8",
  );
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

it("L0 -> standalone L1: disk plugin, normal auth, real HMR replacement on same port, failed/incompatible push recovery, and restart", async () => {
  const root = await makeTempRoot();
  const buildDir = await makeTempRoot();
  const bundleOut = path.join(buildDir, "minimal-host-platform.mjs");
  await compilePushBundle(pushBundleOptions(minimalPlatformSrc, bundleOut));
  const realL1Bundle = await fsp.readFile(bundleOut, "utf8");

  const config = {
    ...testConfig(root),
    port: 0,
    dbPath: path.join(root, "web.db"),
    seedAdminPassword: "l1-test-password",
  };
  const projectCfg = path.join(root, "projects", "garden", ".project_config.toml");
  fs.mkdirSync(path.dirname(projectCfg), { recursive: true });
  fs.writeFileSync(projectCfg, 'models = []\n[plugins]\n"@acme/flower" = "*"\n');
  const pluginDir = path.join(root, "plugins/node_modules/@acme/flower");
  const pluginEntry = await writeFlowerPlugin(pluginDir, "v1");

  let server = await bootMinimalHost(config);
  try {
    const origin = `http://127.0.0.1:${server.port}`;

    // 1. Real disk plugin v1 served over HTTP, single web.db, physical <root>/server-id,
    //    and no public Reassembly / AppReassembly exposed on standalone L1.
    const active = await server.control.current();
    expect(active.api).not.toHaveProperty("reassemble");
    expect(() => active.api.business().api("RuntimeModule", "Reassembly")).toThrow(/no api/);
    expect(() => active.api.business().api("AppReassembly", "reassembly")).toThrow(/no api/);
    const v1Res = await fetch(`${origin}/api/flower`);
    expect(v1Res.status).toBe(200);
    const v1 = (await v1Res.json()) as { version: string; serverId: string; scopeId: number };
    expect(v1.version).toBe("v1");
    expect(fs.readFileSync(serverIdPath(root), "utf8").trim()).toBe(v1.serverId);

    // Verify minimal L1 schema on web.db and no l1.db
    const ro = new DatabaseSync(config.dbPath, { readOnly: true });
    try {
      expect(ro.prepare("SELECT server_id FROM scope_server_identity").get()?.server_id).toBe(
        v1.serverId,
      );
      expect(
        ro
          .prepare("SELECT name FROM sqlite_schema WHERE name IN ('projects','sessions','agents')")
          .all(),
      ).toEqual([]);
      expect(fs.existsSync(path.join(root, "l1.db"))).toBe(false);
    } finally {
      ro.close();
    }

    // 2. Normal auth: unauthenticated /api/hmr/upgrade -> 401; first admin login works without Projects
    const unauthPush = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: { "content-type": "application/gzip", origin },
      body: gzipUpgrade(realL1Bundle),
    });
    expect(unauthPush.status).toBe(401);

    const loginRes = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ userId: "admin", password: "l1-test-password" }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;

    // 3. Update disk plugin v1 -> v2 and push a real HMR generation on the same port
    const prevStamp = fs.statSync(pluginEntry).mtimeMs;
    await writeFlowerPlugin(pluginDir, "v2", prevStamp + 2000);

    const pushV2 = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: { "content-type": "application/gzip", cookie, origin },
      body: gzipUpgrade(realL1Bundle),
    });
    expect(pushV2.status).toBe(200);

    const v2Res = await fetch(`${origin}/api/flower`);
    expect(v2Res.status).toBe(200);
    const v2 = (await v2Res.json()) as { version: string; serverId: string; scopeId: number };
    expect(v2).toEqual({ version: "v2", serverId: v1.serverId, scopeId: v1.scopeId });

    // 4. Failed push (broken bundle) leaves v2 serving and preserves Scope + serverId
    const brokenBundle = `
        const iface = { kind: "iface", name: "minimal-host", version: 1, context: { strictParse: (d) => ({ ok: true, value: d ?? {} }), describe: () => ({ kind: "any" }) }, methods: ["park", "http", "business"], children: {}, migrations: {} };
        export const hotPlatform = { id: "minimal-host-broken", iface, impl: { create() { throw new Error("boom-push"); } }, context: {} };
      `;
    const pushBroken = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: { "content-type": "application/gzip", cookie, origin },
      body: gzipUpgrade(brokenBundle),
    });
    expect(pushBroken.status).toBeGreaterThanOrEqual(400);
    expect(await (await fetch(`${origin}/api/flower`)).json()).toEqual(v2);

    // 5. Incompatible plugin: refused by default (409 plugins_unsatisfied), accepted with explicit leave-out header
    await writeIncompatiblePlugin(path.join(root, "plugins/node_modules/@acme/stray-slot"));
    fs.writeFileSync(
      projectCfg,
      'models = []\n[plugins]\n"@acme/flower" = "*"\n"@acme/stray-slot" = "*"\n',
    );

    const pushRefused = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: { "content-type": "application/gzip", cookie, origin },
      body: gzipUpgrade(`${realL1Bundle}\n// incompat-check-1`),
    });
    expect(pushRefused.status).toBe(409);
    const refusedBody = (await pushRefused.json()) as {
      error: { code: string; plugins: { specifier: string }[] };
    };
    expect(refusedBody.error.code).toBe(PLUGINS_UNSATISFIED);
    expect(refusedBody.error.plugins.map((p) => p.specifier)).toEqual(["@acme/stray-slot"]);
    expect(await (await fetch(`${origin}/api/flower`)).json()).toEqual(v2);

    const apiToken = fs.readFileSync(path.join(root, "api-token"), "utf8").trim();
    const pushLeaveOut = await fetch(`${origin}/api/hmr/upgrade`, {
      method: "POST",
      headers: {
        "content-type": "application/gzip",
        authorization: `Bearer ${apiToken}`,
        [UNSATISFIED_PLUGINS_HEADER]: LEAVE_OUT,
      },
      body: gzipUpgrade(`${realL1Bundle}\n// incompat-check-2`),
    });
    expect(pushLeaveOut.status).toBe(200);
    const leaveOutBody = (await pushLeaveOut.json()) as {
      unsatisfiedPlugins?: { specifier: string }[];
    };
    expect(leaveOutBody.unsatisfiedPlugins?.map((p) => p.specifier)).toEqual(["@acme/stray-slot"]);
    expect(await (await fetch(`${origin}/api/flower`)).json()).toEqual(v2);

    // 6. Restart recovers the accepted pushed version on the same root, web.db, and serverId
    const committedBeforeRestart = await readHarnessInfo(root);
    expect(committedBeforeRestart?.bundles.platform).toBeTruthy();

    await server.close();
    server = await bootMinimalHost(config);
    const restartedOrigin = `http://127.0.0.1:${server.port}`;
    const afterRestart = (await (await fetch(`${restartedOrigin}/api/flower`)).json()) as {
      version: string;
      serverId: string;
      scopeId: number;
    };
    expect(afterRestart).toEqual(v2);
    expect(fs.readFileSync(serverIdPath(root), "utf8").trim()).toBe(v1.serverId);
  } finally {
    await server.close();
    await removeTempRoot(root);
    await removeTempRoot(buildDir);
  }
}, 60_000);

it("full platform bridges legacy Projects to Scope with one-way delete and non-resurrecting tombstones", async () => {
  const root = await makeTempRoot();
  const dbPath = path.join(root, "web.db");
  const now = new Date().toISOString();
  const legacyDir = projectDir(root, "legacy_proj");
  const legacySentinel = path.join(legacyDir, "sentinel.txt");
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(legacySentinel, "keep-me", "utf8");

  // Pre-seed a pre-Scope 0.2.x web.db with an admin user and an existing project before booting.
  const insertProject =
    "INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?, 'admin', ?)";
  const seedDb = openDatabase(dbPath);
  try {
    seedDb
      .prepare(
        "INSERT INTO users (user_id, password_hash, is_admin, password_is_initial, created_at) VALUES ('admin', ?, 1, 0, ?)",
      )
      .run(await hashPassword(TEST_ADMIN_PASSWORD), now);
    seedDb.prepare(insertProject).run("legacy_proj", now);
  } finally {
    seedDb.close();
  }

  const closeBoot = async (b: Awaited<ReturnType<typeof bootAppDeps>>) => {
    await b.instance.api.shutdown();
    b.hmr.dispose();
    b.channels.dispose();
    b.db.close();
  };

  let boot = await bootAppDeps({
    ...testConfig(root),
    dbPath,
    seedAdminPassword: TEST_ADMIN_PASSWORD,
  });
  try {
    let nodes = boot.tree.api<ScopeNodes>("RuntimeModule", "ScopeNodes");
    const projectsId = nodes.walk(["projects"])!.id;
    expect(nodes.unlink(nodes.root().id, "projects")).toBeNull();
    expect(nodes.walk(["projects"])?.id).toBe(projectsId);
    let identity = boot.tree.api<ServerIdentity>("RuntimeModule", "ServerIdentity");
    const serverId = identity.serverId;
    expect(fs.readFileSync(serverIdPath(root), "utf8").trim()).toBe(serverId);

    // 1. Pre-existing 0.2.x project was automatically backfilled into Scope on boot.
    const legacyNode = nodes.walk(["projects", "legacy_proj"]);
    expect(legacyNode).not.toBeNull();
    expect(legacyNode!.deletedAt).toBeNull();

    // A tombstone under another parent must not block Project backfill.
    const other = "other_proj";
    expect(() => nodes.register("projects", new Directory())).toThrow();
    const parent = nodes.register("other", new Directory());
    const child = parent.create(other);
    expect(nodes.unlink(parent.id, other)?.id).toBe(child.id);
    boot.db.prepare(insertProject).run(other, now);

    // 2. Direction A: Scope unlink is strictly non-destructive (keeps physical dir and projects row)
    //    and tombstones are never resurrected across restart/reload.
    const unlinked = nodes.unlink(projectsId, "legacy_proj");
    expect(unlinked?.id).toBe(legacyNode!.id);
    expect(unlinked?.deletedAt).not.toBeNull();
    expect(nodes.walk(["projects", "legacy_proj"])).toBeNull();
    expect(nodes.tombstonedIds(projectsId, "legacy_proj")).toEqual([legacyNode!.id]);
    expect(fs.readFileSync(legacySentinel, "utf8")).toBe("keep-me");
    expect(
      boot.db.prepare("SELECT project_id FROM projects WHERE project_id = ?").get("legacy_proj"),
    ).toEqual({ project_id: "legacy_proj" });

    await closeBoot(boot);
    boot = await bootAppDeps({
      ...testConfig(root),
      dbPath,
      seedAdminPassword: TEST_ADMIN_PASSWORD,
    });
    nodes = boot.tree.api<ScopeNodes>("RuntimeModule", "ScopeNodes");
    identity = boot.tree.api<ServerIdentity>("RuntimeModule", "ServerIdentity");
    expect(nodes.walk(["projects", other])).not.toBeNull();
    expect(identity.serverId).toBe(serverId);
    expect(nodes.walk(["projects", "legacy_proj"])).toBeNull();
    expect(nodes.tombstonedIds(projectsId, "legacy_proj")).toEqual([legacyNode!.id]);
    expect(fs.readFileSync(legacySentinel, "utf8")).toBe("keep-me");
    expect(
      boot.db.prepare("SELECT project_id FROM projects WHERE project_id = ?").get("legacy_proj"),
    ).toEqual({ project_id: "legacy_proj" });

    // 3. Direction B: Live POST /api/projects creates a bound Scope node.
    const app = createApp(boot);
    const { cookie } = await loginAdmin(app);
    const client = apiClient(app, cookie);
    const createRes = await client.post("/api/projects", { projectId: "garden", name: "Garden" });
    expect(createRes.status).toBe(201);
    const firstGarden = nodes.walk(["projects", "garden"]);
    expect(firstGarden).not.toBeNull();
    expect(firstGarden!.deletedAt).toBeNull();

    // 4. Live DELETE /api/projects/:id retires the Scope binding one-way (tombstone preserved).
    const deleteRes = await client.delete("/api/projects/garden");
    expect(deleteRes.status).toBe(204);
    expect(nodes.walk(["projects", "garden"])).toBeNull();
    expect(nodes.path(firstGarden!.id)).toBeNull();
    expect(nodes.tombstonedIds(projectsId, "garden")).toEqual([firstGarden!.id]);

    // 5. Re-creating the same name mints a new Scope inode (isolates stale references).
    const recreateRes = await client.post("/api/projects", {
      projectId: "garden",
      name: "Garden 2",
    });
    expect(recreateRes.status).toBe(201);
    const secondGarden = nodes.walk(["projects", "garden"]);
    expect(secondGarden).not.toBeNull();
    expect(secondGarden!.id).not.toBe(firstGarden!.id);
    expect(secondGarden!.uid).not.toBe(firstGarden!.uid);
    expect(nodes.path(secondGarden!.id)).toEqual(["projects", "garden"]);
    expect(nodes.path(firstGarden!.id)).toBeNull();
    expect(nodes.tombstonedIds(projectsId, "garden")).toEqual([firstGarden!.id]);
    expect(fs.existsSync(path.join(root, "l1.db"))).toBe(false);
  } finally {
    await closeBoot(boot);
    await removeTempRoot(root);
  }
}, 60_000);

it("L1 host/platform bundles exclude upper domain leaves and keep single-owner re-exports", async () => {
  expect(SessionChannelHub).toBe(HttpChannelHub);
  expect(platformMergedNoProxy).toBe(httpMergedNoProxy);
  expect(PLATFORM_LOOPBACK_NO_PROXY).toBe(HTTP_LOOPBACK_NO_PROXY);
  expect(BARREL_AMSP_PREFIX).toBe(LEAF_AMSP_PREFIX);
  const env = { PENGUIN_ROOT: "/tmp/l1-host-check", PENGUIN_PORT: "3999" };
  const host = resolveHostConfig(env);
  const full = resolveServerConfig(env);
  expect(host.root).toBe(full.root);
  expect(host.port).toBe(full.port);
  expect(host.dbPath).toBe(full.dbPath);

  const esbuild = await import("esbuild");
  const minimalHostSrc = fileURLToPath(new URL("./minimal-host.ts", import.meta.url));
  const forbidden = [
    /(^|\/)library\/session\//,
    /(^|\/)library\/platform\//,
    /(^|\/)library\/model\//,
    /(^|\/)library\/agent-api\/src\/(index|agent-api|agent-api-repo)\.ts$/,
    /(^|\/)packages\/core\/src\/index\.ts$/,
    /penguin-core\/dist\/index\.js$/,
    /@prismshadow[+/]mmsp/,
    /@aws-sdk[+/]|@smithy[+/]/,
  ];
  for (const entry of [minimalHostSrc, minimalPlatformSrc]) {
    const result = await esbuild.build({
      ...pushBundleOptions(entry, path.join(path.dirname(entry), "check.mjs")),
      metafile: true,
      write: false,
    });
    const inputs = Object.keys(result.metafile!.inputs);
    const leaked = inputs.filter((p) => forbidden.some((re) => re.test(p)));
    expect(leaked).toEqual([]);
  }
}, 60_000);
