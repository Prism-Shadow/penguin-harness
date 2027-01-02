import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  bootModules,
  moduleDefOf,
  wire,
  type IfaceTable,
  type ManifestTable,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import {
  encodeServerId,
  generateServerId,
  SCOPE_SCHEMA,
  ScopeIdsRepo,
  type ScopeIds,
} from "@prismshadow/penguin-library-scope";
import workbenchIfaces from "../ifaces.json" with { type: "json" };
import { Workbench, WorkbenchModule } from "../src/page.js";
import { workbenchApiRouter } from "../src/routes.js";

const noResources: Resources = { register: () => () => {}, claim: () => undefined };

async function bootWorkbench() {
  const sqlite = new DatabaseSync(":memory:");
  for (const stmt of SCOPE_SCHEMA) {
    if ("sql" in stmt) sqlite.exec(stmt.sql);
  }
  const scopeIds: ScopeIds = wire(ScopeIdsRepo, {
    db: { prepare: sqlite.prepare.bind(sqlite), exec: sqlite.exec.bind(sqlite) },
    identity: { serverId: encodeServerId(generateServerId()) },
  });
  const table = workbenchIfaces as unknown as IfaceTable & { modules: ManifestTable };
  const hostTable: IfaceTable = {
    ifaces: {
      ...table.ifaces,
      "penguin.server#WebShell": {
        name: "WebShell",
        methods: {},
        slots: { sessionTabs: { data: { key: "string", title: "string" } } },
      },
    },
    types: table.types,
  };
  const tree = await bootModules(moduleDefOf(WorkbenchModule, { manifests: table.modules }), {
    ifaces: table,
    resources: noResources,
    published: {
      ifaces: {
        Host: {
          scopeIds: table.ifaces["penguin#ScopeIds"]!,
          clock: table.ifaces["penguin#Clock"]!,
          log: table.ifaces["penguin#Log"]!,
          platformTable: table.ifaces["penguin#WorkbenchPlatformTable"]!,
        },
      },
      values: {
        Host: {
          scopeIds,
          clock: { now: () => new Date(2026, 11, 25, 12, 0, 0) },
          log: { info: () => undefined, warn: () => undefined },
          platformTable: { table: () => hostTable },
        },
      },
    },
  });
  return {
    workbench: tree.api<Workbench>("WorkbenchModule", "Workbench"),
    reservations: () =>
      Number(
        (sqlite.prepare("SELECT COUNT(*) AS n FROM scope_id_reservations").get() as { n: number })
          .n,
      ),
    dispose: () => {
      tree.dispose();
      sqlite.close();
    },
  };
}

async function writeWorkbenchDir(dir: string, version: number): Promise<void> {
  await fsp.mkdir(path.join(dir, "dist"), { recursive: true });
  await fsp.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "headless-app",
      version: `${version}.0.0`,
      type: "module",
      main: "./dist/index.js",
      penguin: {
        modules: [
          {
            name: "Workbench",
            requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
            provides: { main: "penguin#WorkbenchMain" },
            contributes: {},
          },
        ],
      },
    }),
  );
  await fsp.writeFile(
    path.join(dir, "dist", "index.js"),
    `export default { modules: { Workbench: { create(ctx) { return { api: { main: { async handle() { return { status: 200, body: { version: ${version}, pageId: ctx.pageId, hostPageId: ctx.use.host.pageId } }; } } } }; } } } };\n`,
  );
}

describe("Workbench directory contract and #2243 pageId lifecycle", () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  it("describes with 0 reservations, opens precompiled ESM, preserves pageId across immutable-dir swap, and allocates fresh IDs on reopen", async () => {
    const rt = await bootWorkbench();
    cleanups.push(() => rt.dispose());

    const root = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-wb-page-"));
    cleanups.push(() => fsp.rm(root, { recursive: true, force: true }));
    const dirV1 = path.join(root, "v1");
    const dirV2 = path.join(root, "v2");
    await writeWorkbenchDir(dirV1, 1);
    await writeWorkbenchDir(dirV2, 2);

    const desc = await rt.workbench.describe(dirV1);
    expect(desc.name).toBe("headless-app");
    expect(rt.reservations()).toBe(0);

    const page1 = await rt.workbench.open(dirV1);
    expect(page1.pageId).toMatch(/^page-2026-12-25-[1-9A-HJ-NP-Za-km-z]{14}$/);
    expect(rt.reservations()).toBe(1);
    const req = { method: "GET", path: "/", query: {}, headers: {}, body: null };
    expect((await page1.main!.handle(req)).body).toEqual({
      version: 1,
      pageId: page1.pageId,
      hostPageId: page1.pageId,
    });

    // Hot-reload via immutable directory swap: open v2 with the same pageId, then dispose v1.
    const page2 = await rt.workbench.open(dirV2, { pageId: page1.pageId });
    expect(page2.pageId).toBe(page1.pageId);
    expect(rt.reservations()).toBe(1);
    expect((await page2.main!.handle(req)).body).toEqual({
      version: 2,
      pageId: page1.pageId,
      hostPageId: page1.pageId,
    });
    page1.dispose();
    expect(page1.disposed).toBe(true);
    expect(page1.main).toBeNull();
    const disposedRes = await workbenchApiRouter(page1, "/api/wb").request("/api/wb/");
    expect(disposedRes.status).toBe(503);
    expect(await disposedRes.json()).toEqual({ error: "workbench_disposed" });

    page2.dispose();
    const reopened = await rt.workbench.open(dirV2);
    expect(reopened.pageId).not.toBe(page1.pageId);
    expect(rt.reservations()).toBe(2);
    reopened.dispose();
  });
});
