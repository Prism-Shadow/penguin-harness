import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { EMPTY_WORKBENCH_TREE, resolveWorkbench, type WorkbenchPage } from "../src/page.js";
import { stagePublishedSite, type SiteHost, type WorkbenchPublication } from "../src/sites.js";
import { workbenchRoutes } from "../src/routes.js";
import { readFolder } from "../src/store.js";
import { openUiRuntime } from "../src/ui-runtime.js";
import type { WorkbenchRequest } from "../src/workbench.js";

const dirs: string[] = [];
afterEach(async () => {
  while (dirs.length > 0) await fsp.rm(dirs.pop()!, { recursive: true, force: true });
});

async function makeTempDir() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "wb-publish-"));
  dirs.push(dir);
  return dir;
}

const TAB_MANIFEST = [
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
] as const;

function directorySiteHost(root: string): SiteHost {
  const byOwner = new Map<string, WorkbenchPublication[]>();
  let seq = 0;
  return {
    list: async (owner) => [...(byOwner.get(owner) ?? [])],
    async deploy(owner, srcDir, meta) {
      const id = `site-${++seq}`;
      await fsp.cp(srcDir, path.join(root, id), { recursive: true });
      const pub: WorkbenchPublication = {
        id,
        url: `https://sites.example.test/${id}/${meta.entry}`,
        publishedAt: new Date(2026, 11, 25, 12, 0, seq).toISOString(),
        mode: "static",
      };
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), pub]);
      return pub;
    },
    async withdraw(owner, id) {
      const items = byOwner.get(owner) ?? [];
      const next = items.filter((p) => p.id !== id);
      if (next.length === items.length) return false;
      byOwner.set(owner, next);
      await fsp.rm(path.join(root, id), { recursive: true, force: true });
      return true;
    },
  };
}

function mountRoutes(opts: { role: "owner" | "member"; sites?: SiteHost; page: WorkbenchPage }) {
  const app = new Hono();
  app.onError((err, c) =>
    err instanceof HttpError
      ? c.json({ error: { code: err.code, message: err.message } }, err.status as never)
      : c.text(String(err), 500),
  );
  app.use("*", async (c, next) => {
    c.set("user" as never, { userId: "u1", isAdmin: false, displayName: "Test" } as never);
    await next();
  });
  app.route(
    "/projects/:projectId/agents/:agentId/workbenches",
    workbenchRoutes({
      access: { requireProjectAccess: () => ({ role: opts.role }), requireProjectOwner: () => undefined } as never,
      agentConfig: { requireExists: async () => undefined } as never,
      workbenches: { open: async () => opts.page } as never,
      root: "/tmp",
      engines: { current: () => { throw new Error("unused"); } },
      ...(opts.sites ? { sites: opts.sites } : {}),
    }),
  );
  return app;
}

describe("resolveWorkbench + stagePublishedSite", () => {
  it("stages plain ui/ directly and delegates to siteBuilder.buildSite(outDir) when provided", async () => {
    const dir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "demo", type: "module" }));
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<!doctype html><html><head></head><body>ok</body></html>");
    await fsp.writeFile(path.join(dir, "ui", "style.css"), "body{color:blue}");

    const folder = (await readFolder(dir, "demo"))!;
    const resolvedStatic = resolveWorkbench(folder, TAB_MANIFEST, { hasMain: false });
    expect(resolvedStatic.kind).toBe("static");
    expect(resolvedStatic.entry).toBe("ui/index.html");

    const plainPage = resolveWorkbench(folder, TAB_MANIFEST, { hasMain: true }).createPage({
      pageId: "page-test" as never,
      tree: EMPTY_WORKBENCH_TREE,
      main: { handle: async () => ({ status: 404, body: null }) },
    });
    const plainStaged = await stagePublishedSite(plainPage, { path: "/", query: {} });
    try {
      expect(plainStaged.title).toBe("Demo");
      expect(await fsp.readFile(path.join(plainStaged.dir, "ui", "style.css"), "utf8")).toBe("body{color:blue}");
    } finally {
      await plainStaged.cleanup();
    }

    const customPage = resolveWorkbench(folder, TAB_MANIFEST, { hasMain: true }).createPage({
      pageId: "page-test" as never,
      tree: EMPTY_WORKBENCH_TREE,
      main: { handle: async () => ({ body: null }) },
      siteBuilder: {
        async buildSite({ outDir, uiDir, path: reqPath, query }) {
          await fsp.cp(uiDir, path.join(outDir, "ui"), { recursive: true });
          await fsp.writeFile(path.join(outDir, "ui", "built.txt"), `${reqPath}:${query.rev ?? ""}`);
          return { title: `Built ${reqPath}`, entry: "ui/index.html" };
        },
      },
    });
    const built = await stagePublishedSite(customPage, { path: "/deck-1", query: { rev: "abc" } });
    try {
      expect(built.title).toBe("Built /deck-1");
      expect(await fsp.readFile(path.join(built.dir, "ui", "built.txt"), "utf8")).toBe("/deck-1:abc");
    } finally {
      await built.cleanup();
    }
  });
});

describe("workbenchRoutes publication + non-blocking lifecycle notifications", () => {
  it("validates path via URL.parse, deploys directory via SiteHost, and notifies main without veto", async () => {
    const dir = await makeTempDir();
    const hostRoot = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "slides", type: "module" }));
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<!doctype html><html><head></head><body>ok</body></html>");

    const notifications: WorkbenchRequest[] = [];
    const folder = (await readFolder(dir, "slides"))!;
    const page = resolveWorkbench(folder, TAB_MANIFEST, { hasMain: true }).createPage({
      pageId: "page-test" as never,
      tree: EMPTY_WORKBENCH_TREE,
      main: {
        async handle(req) {
          notifications.push(req);
          throw new Error("handler cannot veto");
        },
      },
      siteBuilder: {
        async buildSite({ outDir, uiDir, path: reqPath, query }) {
          await fsp.cp(uiDir, path.join(outDir, "ui"), { recursive: true });
          await fsp.writeFile(path.join(outDir, "ui", "meta.txt"), `${reqPath}:${query.rev ?? ""}`);
          return { title: `Deck ${reqPath}`, entry: "ui/index.html" };
        },
      },
    });

    const unwired = mountRoutes({ role: "owner", page });
    expect((await unwired.request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(404);
    expect((await unwired.request("/projects/p1/agents/a1/workbenches/slides/ui/index.html")).status).toBe(200);

    const sites = directorySiteHost(hostRoot);
    expect((await mountRoutes({ role: "member", sites, page }).request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(403);

    const owner = mountRoutes({ role: "owner", sites, page });
    expect(
      (await owner.request("/projects/p1/agents/a1/workbenches/slides/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: "//evil.com/deck" }),
      })).status,
    ).toBe(400);

    const pubRes = await owner.request("/projects/p1/agents/a1/workbenches/slides/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "/deck.md", query: { rev: "r9" } }),
    });
    expect(pubRes.status).toBe(200);
    const created = (await pubRes.json()) as WorkbenchPublication;
    expect(await fsp.readFile(path.join(hostRoot, created.id, "ui", "meta.txt"), "utf8")).toBe("/deck.md:r9");
    expect(notifications[0]!.path).toBe("/_site/published");
    expect(notifications[0]!.body).toMatchObject({ id: created.id, path: "/deck.md", query: { rev: "r9" } });

    expect((await owner.request(`/projects/p1/agents/a1/workbenches/slides/publications/${created.id}`, { method: "DELETE" })).status).toBe(200);
    expect(notifications[1]!.path).toBe("/_site/withdrawn");
  });
});

describe("UiRuntime.copyPublicFiles", () => {
  it("copies only servable runtime assets into destDir without manifest or types", async () => {
    const dest = path.join(await makeTempDir(), "sdk", "ui");
    const manifest = JSON.stringify({ version: "1", imports: { react: "react.js" }, stylesheet: "ui.css", types: "types" });
    const mem = new Map<string, Buffer>([
      ["workbench-runtime/manifest.json", Buffer.from(manifest)],
      ["workbench-runtime/react.js", Buffer.from("export default {};")],
      ["workbench-runtime/ui.css", Buffer.from("body{}")],
      ["workbench-runtime/types/react.d.ts", Buffer.from("declare module 'react';")],
    ]);
    openUiRuntime({ kind: "mem", files: mem })!.copyPublicFiles(dest);
    expect((await fsp.readdir(dest)).sort()).toEqual(["react.js", "ui.css"]);
  });
});
