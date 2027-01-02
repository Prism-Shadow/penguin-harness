import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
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
import { compileWorkbenchUi } from "../src/compile-ui.js";
import { Workbench, WorkbenchModule, type WorkbenchPage } from "../src/page.js";
import { fileSiteStore, snapshotPublishedSite } from "../src/published-sites.js";
import { workbenchRoutes } from "../src/routes.js";
import { readFolder } from "../src/store.js";
import { openUiRuntime } from "../src/ui-runtime.js";

const dirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
  while (dirs.length > 0) {
    await fsp.rm(dirs.pop()!, { recursive: true, force: true });
  }
});

async function makeTempDir() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "wb-publish-"));
  dirs.push(dir);
  return dir;
}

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
          log: { line: () => undefined },
          platformTable: { table: () => hostTable },
        },
      },
    },
  });
  return {
    workbench: tree.api<Workbench>("WorkbenchModule", "Workbench"),
    dispose: () => {
      tree.dispose();
      sqlite.close();
    },
  };
}

describe("fileSiteStore (pure async filesystem snapshot store)", () => {
  it("writes immutable snapshots, never reuses retired IDs, and withdraws independently", async () => {
    const root = await makeTempDir();
    const store = fileSiteStore(root, "https://sites.example.test");
    const host = store("proj1/agent1/slides");

    const assets1 = new Map([
      ["ui/index.html", new Blob(["<h1>v1</h1>"])],
      ["ui/site.json", new Blob([JSON.stringify({ v: 1 })])],
    ]);
    const assets2 = new Map([
      ["ui/index.html", new Blob(["<h1>v2</h1>"])],
      ["ui/site.json", new Blob([JSON.stringify({ v: 2 })])],
    ]);

    const url1 = await host.deploy(assets1, "Deck Title", "ui/index.html");
    const url2 = await host.deploy(assets2, "Deck Title", "ui/index.html");

    expect(url1.origin).toBe("https://sites.example.test");
    expect(url1.href).not.toBe(url2.href);

    const list1 = await host.list();
    expect(list1).toHaveLength(2);
    const id1 = url1.pathname.split("/")[1]!;
    const id2 = url2.pathname.split("/")[1]!;

    expect(await fsp.readFile(path.join(root, "sites", "public", id1, "ui", "index.html"), "utf8")).toBe("<h1>v1</h1>");
    expect(await fsp.readFile(path.join(root, "sites", "public", id2, "ui", "index.html"), "utf8")).toBe("<h1>v2</h1>");

    expect(await host.withdraw(id1)).toBe(true);
    expect(await host.withdraw(id1)).toBe(false);

    const list2 = await host.list();
    expect(list2.map((p) => p.id)).toEqual([id2]);
    await expect(fsp.stat(path.join(root, "sites", "public", id1))).rejects.toThrow();
    expect(await fsp.readFile(path.join(root, "sites", "public", id2, "ui", "index.html"), "utf8")).toBe("<h1>v2</h1>");

    const retiredStat = await fsp.stat(path.join(root, ".published-sites", "retired", id1));
    expect(retiredStat.isFile()).toBe(true);

    const otherHost = store("proj1/agent1/other");
    expect(await otherHost.withdraw(id2)).toBe(false);
    expect(await otherHost.list()).toEqual([]);
  });

  it("rejects missing entry and traversal paths", async () => {
    const root = await makeTempDir();
    const host = fileSiteStore(root, "https://sites.example.test")("p/a/w");

    await expect(host.deploy(new Map(), "Deck", "ui/index.html")).rejects.toThrow(/Missing site entry/);
    await expect(
      host.deploy(
        new Map([
          ["ui/index.html", new Blob(["ok"])],
          ["../escape.txt", new Blob(["bad"])],
        ]),
        "Deck",
        "ui/index.html",
      ),
    ).rejects.toThrow(/Invalid site path/);
  });
});

describe("Workbench.resolve + open + snapshotPublishedSite", () => {
  it("resolves a static workbench without a handler and snapshots its ui/ directly", async () => {
    const rt = await bootWorkbench();
    cleanups.push(() => rt.dispose());
    const dir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "static-card",
        type: "module",
        penguin: {
          modules: [
            {
              name: "Workbench",
              requires: {},
              provides: {},
              contributes: {
                "WebModule.sessionTabs": [
                  { id: "main", key: "main", title: "Static Card", renderer: { iframe: { src: "ui/index.html" } } },
                ],
              },
              children: [],
            },
          ],
        },
      }),
    );
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<h1>static</h1>");
    await fsp.writeFile(path.join(dir, "ui", "style.css"), "h1{color:blue}");

    const resolved = await rt.workbench.resolve(dir);
    expect(resolved.kind).toBe("static");
    expect(resolved.entry).toBe("ui/index.html");

    const page = await resolved.open();
    expect(page.kind).toBe("static");
    expect(page.main).toBeNull();
    expect(page.uiDir).toBe(path.join(dir, "ui"));

    const snap = await snapshotPublishedSite(page, "/");
    expect(snap.title).toBe("Static Card");
    expect(snap.entry).toBe("ui/index.html");
    expect(await snap.assets.get("ui/index.html")!.text()).toBe("<h1>static</h1>");
    expect(await snap.assets.get("ui/style.css")!.text()).toBe("h1{color:blue}");
    expect(snap.assets.has("ui/site.json")).toBe(false);
    page.dispose();
  });
});

describe("workbenchRoutes publication routes via Workbenches.open()", () => {
  function mount(opts: { role: "owner" | "member"; isAdmin?: boolean; sites?: ReturnType<typeof fileSiteStore>; page: WorkbenchPage }) {
    const app = new Hono();
    app.onError((err, c) => (err instanceof HttpError ? c.json({ error: { code: err.code, message: err.message } }, err.status as never) : c.text(String(err), 500)));
    app.use("*", async (c, next) => {
      c.set("user" as never, { userId: "u1", isAdmin: opts.isAdmin ?? false, displayName: "Test" } as never);
      await next();
    });
    const fakeWorkbenches = {
      open: async () => opts.page,
    };
    const routes = workbenchRoutes({
      access: {
        requireProjectAccess: () => ({ role: opts.role }),
        requireProjectOwner: () => undefined,
      } as never,
      agentConfig: { requireExists: async () => undefined } as never,
      workbenches: fakeWorkbenches as never,
      paths: { root: "/tmp" } as never,
      ...(opts.sites ? { sites: opts.sites } : {}),
    });
    app.route("/projects/:projectId/agents/:agentId/workbenches", routes);
    return app;
  }

  it("returns 404 when no site host is wired, and publishes + serves ui via the same WorkbenchPage when wired", async () => {
    const root = await makeTempDir();
    const wbDir = await makeTempDir();
    await fsp.mkdir(path.join(wbDir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(wbDir, "ui", "index.html"), "<!doctype html><html><head></head><body>ok</body></html>");

    const page: WorkbenchPage = {
      kind: "plain",
      dir: wbDir,
      uiDir: path.join(wbDir, "ui"),
      pageId: "page-2026-12-25-test" as never,
      revision: "rev1",
      manifests: [
        {
          name: "Workbench",
          requires: {},
          provides: {},
          contributes: {
            "WebModule.sessionTabs": [
              { id: "main", key: "main", title: "Demo", renderer: { iframe: { src: "ui/index.html" } } },
            ],
          },
          children: [],
        },
      ],
      tree: {} as never,
      main: {
        handle: async () => ({ body: null }),
        publicData: async (at: string) => ({ title: `Deck ${at}`, data: { at } }),
      },
      disposed: false,
      dispose: () => undefined,
    };

    const unwired = mount({ role: "owner", page });
    const r404 = await unwired.request("/projects/p1/agents/a1/workbenches/slides/publications");
    expect(r404.status).toBe(404);

    const liveUi = await unwired.request("/projects/p1/agents/a1/workbenches/slides/ui/index.html");
    expect(liveUi.status).toBe(200);
    expect(await liveUi.text()).toContain("<body>ok</body>");

    const sites = fileSiteStore(root, "https://sites.example.test");
    const memberApp = mount({ role: "member", sites, page });
    const r403 = await memberApp.request("/projects/p1/agents/a1/workbenches/slides/publications");
    expect(r403.status).toBe(403);

    const ownerApp = mount({ role: "owner", sites, page });
    const pub = await ownerApp.request("/projects/p1/agents/a1/workbenches/slides/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ at: "/deck.md" }),
    });
    expect(pub.status).toBe(200);
    const { url } = (await pub.json()) as { url: string };
    expect(url).toMatch(/^https:\/\/sites\.example\.test\/deck-deck-md-\d+\/ui\/index\.html$/);

    const listRes = await ownerApp.request("/projects/p1/agents/a1/workbenches/slides/publications");
    const { publications } = (await listRes.json()) as { publications: { id: string; url: string }[] };
    expect(publications).toHaveLength(1);
    expect(publications[0]!.url).toBe(url);

    const delRes = await ownerApp.request(
      `/projects/p1/agents/a1/workbenches/slides/publications/${publications[0]!.id}`,
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(200);
  });
});

describe("UiRuntime.publicFiles", () => {
  it("lists servable runtime files while omitting manifest.json and types/", async () => {
    const mem = new Map<string, Buffer>([
      [
        "workbench-runtime/manifest.json",
        Buffer.from(JSON.stringify({ version: "1", imports: { react: "react.js" }, stylesheet: "ui.css", types: "types" })),
      ],
      ["workbench-runtime/react.js", Buffer.from("export default {};")],
      ["workbench-runtime/ui.css", Buffer.from("body{}")],
      ["workbench-runtime/types/index.d.ts", Buffer.from("declare module 'x';")],
    ]);
    const rt = openUiRuntime({ kind: "mem", files: mem })!;
    const files = await rt.publicFiles();
    expect([...files.keys()].sort()).toEqual(["react.js", "ui.css"]);
  });
});

describe("compileWorkbenchUi (single servable .build/<rev>/ui directory)", () => {
  it("emits compiled JS, runtime-mapped HTML at each depth, and static assets without leaking TSX", async () => {
    const dir = await makeTempDir();
    const webDir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui", "more"), { recursive: true });
    await fsp.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "demo", type: "module" }));
    await fsp.writeFile(
      path.join(dir, "ui", "index.html"),
      "<!doctype html><html><head></head><body>ok</body></html>",
    );
    await fsp.writeFile(
      path.join(dir, "ui", "more", "page.html"),
      "<!doctype html><html><head></head><body>nested</body></html>",
    );
    await fsp.writeFile(path.join(dir, "ui", "style.css"), "body{color:red}");
    await fsp.writeFile(path.join(dir, "ui", "app.tsx"), "export const x = 1;\n");

    const rtDir = path.join(webDir, "workbench-runtime");
    await fsp.mkdir(path.join(rtDir, "types", "node_modules", "react"), { recursive: true });
    await fsp.writeFile(
      path.join(rtDir, "manifest.json"),
      JSON.stringify({
        version: "1",
        imports: { react: "react.js", "react/jsx-runtime": "react-jsx-runtime.js" },
        stylesheet: "ui.css",
        types: "types",
      }),
    );
    await fsp.writeFile(path.join(rtDir, "react.js"), "export default {};");
    await fsp.writeFile(path.join(rtDir, "react-jsx-runtime.js"), "export const jsx = () => null;");
    await fsp.writeFile(path.join(rtDir, "ui.css"), "body{}");
    await fsp.writeFile(
      path.join(rtDir, "types", "node_modules", "react", "package.json"),
      JSON.stringify({
        name: "react",
        exports: {
          ".": { types: "./index.d.ts" },
          "./jsx-runtime": { types: "./jsx-runtime.d.ts" },
        },
      }),
    );
    await fsp.writeFile(
      path.join(rtDir, "types", "node_modules", "react", "index.d.ts"),
      "export default {};\n",
    );
    await fsp.writeFile(
      path.join(rtDir, "types", "node_modules", "react", "jsx-runtime.d.ts"),
      "export function jsx(type: unknown, props: unknown): unknown;\nexport const Fragment: unknown;\n",
    );

    const folder = (await readFolder(dir, "demo"))!;
    const runtime = openUiRuntime({ kind: "dir", dir: webDir })!;
    const build = compileWorkbenchUi(ts, folder, runtime);
    build.commit();

    const outDir = path.join(dir, ".build", folder.revision, "ui");
    const indexHtml = await fsp.readFile(path.join(outDir, "index.html"), "utf8");
    const nestedHtml = await fsp.readFile(path.join(outDir, "more", "page.html"), "utf8");
    const appJs = await fsp.readFile(path.join(outDir, "app.js"), "utf8");
    const css = await fsp.readFile(path.join(outDir, "style.css"), "utf8");

    expect(indexHtml).toContain("data-penguin-ui");
    expect(indexHtml).toContain("../sdk/ui/react.js");
    expect(nestedHtml).toContain("../../sdk/ui/react.js");
    expect(appJs).toContain("export const x = 1;");
    expect(css).toBe("body{color:red}");
    await expect(fsp.access(path.join(outDir, "app.tsx"))).rejects.toThrow();
  });
});
