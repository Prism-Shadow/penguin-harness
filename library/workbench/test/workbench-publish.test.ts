import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  createWorkbenchPage,
  EMPTY_WORKBENCH_TREE,
  resolveWorkbenchKind,
  type WorkbenchPage,
} from "../src/page.js";
import {
  stagePublishedSite,
  type SiteHost,
  type WorkbenchPublication,
} from "../src/published-sites.js";
import { workbenchRoutes } from "../src/routes.js";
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

function directorySiteHost(root: string): SiteHost {
  const byOwner = new Map<string, WorkbenchPublication[]>();
  let seq = 0;
  return {
    async list(owner) {
      return [...(byOwner.get(owner) ?? [])];
    },
    async deploy(owner, srcDir, meta) {
      const id = `site-${++seq}`;
      await fsp.cp(srcDir, path.join(root, id), { recursive: true });
      const pub: WorkbenchPublication = {
        id,
        url: `https://sites.example.test/${id}/${meta.entry}`,
        publishedAt: new Date(2026, 11, 25, 12, 0, seq).toISOString(),
        mode: "static",
      };
      const items = byOwner.get(owner) ?? [];
      items.push(pub);
      byOwner.set(owner, items);
      return pub;
    },
    async withdraw(owner, id) {
      const items = byOwner.get(owner) ?? [];
      const idx = items.findIndex((p) => p.id === id);
      if (idx === -1) return false;
      items.splice(idx, 1);
      await fsp.rm(path.join(root, id), { recursive: true, force: true });
      return true;
    },
  };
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

describe("stagePublishedSite (directory-native static site + optional WorkbenchSiteBuilder)", () => {
  it("stages plain ui/ directly without double-compiling, and delegates to siteBuilder.buildSite(outDir) when provided", async () => {
    const dir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(
      path.join(dir, "ui", "index.html"),
      "<!doctype html><html><head><title>Demo</title></head><body>ok</body></html>",
    );
    await fsp.writeFile(path.join(dir, "ui", "style.css"), "body{color:blue}");

    expect(resolveWorkbenchKind(["ui/index.html"], false)).toBe("static");
    expect(resolveWorkbenchKind(["ui/index.html"], true)).toBe("plain");
    expect(resolveWorkbenchKind(["ui/app.tsx"], true)).toBe("tsx");

    const plain = createWorkbenchPage({
      kind: "plain",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
      tree: EMPTY_WORKBENCH_TREE,
      main: { handle: async () => ({ status: 404, body: null }) },
    });
    const plainStaged = await stagePublishedSite(plain, { path: "/", query: {} });
    try {
      expect(plainStaged.title).toBe("Demo");
      expect(plainStaged.entry).toBe("ui/index.html");
      expect(await fsp.readFile(path.join(plainStaged.dir, "ui", "style.css"), "utf8")).toBe("body{color:blue}");
    } finally {
      await plainStaged.cleanup();
    }

    const custom = createWorkbenchPage({
      kind: "plain",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
      tree: EMPTY_WORKBENCH_TREE,
      main: { handle: async () => ({ body: null }) },
      siteBuilder: {
        async buildSite({ outDir, uiDir, path: reqPath, query }) {
          await fsp.cp(uiDir, path.join(outDir, "ui"), { recursive: true });
          const html = await fsp.readFile(path.join(outDir, "ui", "index.html"), "utf8");
          await fsp.writeFile(
            path.join(outDir, "ui", "index.html"),
            html.replace("<head>", `<head><script id="custom-doc" type="application/json">${JSON.stringify({ reqPath, query })}</script>`),
          );
          return { title: `Built ${reqPath}`, entry: "ui/index.html" };
        },
      },
    });
    const built = await stagePublishedSite(custom, { path: "/deck-1", query: { rev: "abc" } });
    try {
      expect(built.title).toBe("Built /deck-1");
      const html = await fsp.readFile(path.join(built.dir, "ui", "index.html"), "utf8");
      expect(html).toContain('{"reqPath":"/deck-1","query":{"rev":"abc"}}');
    } finally {
      await built.cleanup();
    }
  });
});

describe("workbenchRoutes publication (directory SiteHost + { path, query } + non-blocking notifications)", () => {
  function mount(opts: { role: "owner" | "member"; sites?: SiteHost; page: WorkbenchPage }) {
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

  it("validates path via URL.parse, deploys directory via SiteHost, and notifies main without veto", async () => {
    const dir = await makeTempDir();
    const hostRoot = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<!doctype html><html><head></head><body>ok</body></html>");

    const notifications: WorkbenchRequest[] = [];
    const page = createWorkbenchPage({
      kind: "plain",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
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

    const unwired = mount({ role: "owner", page });
    expect((await unwired.request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(404);
    expect((await unwired.request("/projects/p1/agents/a1/workbenches/slides/ui/index.html")).status).toBe(200);

    const sites = directorySiteHost(hostRoot);
    expect((await mount({ role: "member", sites, page }).request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(403);

    const owner = mount({ role: "owner", sites, page });
    const badPath = await owner.request("/projects/p1/agents/a1/workbenches/slides/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "//evil.com/deck" }),
    });
    expect(badPath.status).toBe(400);

    const pubRes = await owner.request("/projects/p1/agents/a1/workbenches/slides/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "/deck.md?rev=r9" }),
    });
    expect(pubRes.status).toBe(200);
    const created = (await pubRes.json()) as WorkbenchPublication;
    expect(created.url).toBe("https://sites.example.test/site-1/ui/index.html");
    expect(await fsp.readFile(path.join(hostRoot, created.id, "ui", "meta.txt"), "utf8")).toBe("/deck.md:r9");
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.path).toBe("/_site/published");
    expect(notifications[0]!.body).toMatchObject({
      id: created.id,
      url: created.url,
      mode: "static",
      path: "/deck.md",
      query: { rev: "r9" },
    });

    const delRes = await owner.request(`/projects/p1/agents/a1/workbenches/slides/publications/${created.id}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(200);
    expect(notifications).toHaveLength(2);
    expect(notifications[1]!.path).toBe("/_site/withdrawn");
    expect(notifications[1]!.body).toEqual({ id: created.id });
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
    const files = await openUiRuntime({ kind: "mem", files: mem })!.publicFiles();
    expect([...files.keys()].sort()).toEqual(["react.js", "ui.css"]);
  });
});
