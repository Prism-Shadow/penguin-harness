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
  snapshotPublishedSite,
  type PublishedSiteAssets,
  type SiteHost,
  type WorkbenchPublication,
} from "../src/published-sites.js";
import { workbenchRoutes } from "../src/routes.js";
import { openUiRuntime } from "../src/ui-runtime.js";

const dirs: string[] = [];
afterEach(async () => {
  while (dirs.length > 0) await fsp.rm(dirs.pop()!, { recursive: true, force: true });
});

async function makeTempDir() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "wb-publish-"));
  dirs.push(dir);
  return dir;
}

function memorySiteHost(): SiteHost {
  const byOwner = new Map<string, WorkbenchPublication[]>();
  let seq = 0;
  return {
    async list(owner) {
      return [...(byOwner.get(owner) ?? [])];
    },
    async deploy(owner, site: PublishedSiteAssets) {
      const id = `site-${++seq}`;
      const pub: WorkbenchPublication = {
        id,
        url: `https://sites.example.test/${id}/${site.entry}`,
        publishedAt: new Date(2026, 11, 25, 12, 0, seq).toISOString(),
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

describe("snapshotPublishedSite + resolveWorkbenchKind", () => {
  it("snapshots a static workbench without a handler directly, and rejects plain handlers without publicData", async () => {
    const dir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<h1>static</h1>");
    await fsp.writeFile(path.join(dir, "ui", "style.css"), "h1{color:blue}");

    expect(resolveWorkbenchKind(["ui/index.html"], false)).toBe("static");
    expect(resolveWorkbenchKind(["ui/index.html"], true)).toBe("plain");
    expect(resolveWorkbenchKind(["ui/app.tsx"], true)).toBe("tsx");

    const staticPage = createWorkbenchPage({
      kind: "static",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
      tree: EMPTY_WORKBENCH_TREE,
      main: null,
    });
    const snap = await snapshotPublishedSite(staticPage, "/");
    expect(snap.title).toBe("Demo");
    expect(snap.entry).toBe("ui/index.html");
    expect(await snap.assets.get("ui/index.html")!.text()).toBe("<h1>static</h1>");
    expect(await snap.assets.get("ui/style.css")!.text()).toBe("h1{color:blue}");
    expect(snap.assets.has("ui/site.json")).toBe(false);

    const unpublishable = createWorkbenchPage({
      kind: "plain",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
      tree: EMPTY_WORKBENCH_TREE,
      main: { handle: async () => ({ body: null }) },
    });
    await expect(snapshotPublishedSite(unpublishable, "/")).rejects.toThrow(/standalone site/);
  });
});

describe("workbenchRoutes publication + ui/* via Workbenches.open()", () => {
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

  it("returns 404 when unwired, 403 for members, and serves ui/* + publishes/lists/withdraws via SiteHost", async () => {
    const dir = await makeTempDir();
    await fsp.mkdir(path.join(dir, "ui"), { recursive: true });
    await fsp.writeFile(path.join(dir, "ui", "index.html"), "<!doctype html><html><head></head><body>ok</body></html>");

    const page = createWorkbenchPage({
      kind: "plain",
      dir,
      uiSubdir: "ui",
      pageId: "page-test" as never,
      revision: "r1",
      manifests: TAB_MANIFEST,
      tree: EMPTY_WORKBENCH_TREE,
      main: {
        handle: async () => ({ body: null }),
        publicData: async (at: string) => ({ title: `Deck ${at}`, data: { at } }),
      },
    });

    const unwired = mount({ role: "owner", page });
    expect((await unwired.request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(404);
    const liveUi = await unwired.request("/projects/p1/agents/a1/workbenches/slides/ui/index.html");
    expect(liveUi.status).toBe(200);
    expect(await liveUi.text()).toContain("<body>ok</body>");

    const sites = memorySiteHost();
    expect((await mount({ role: "member", sites, page }).request("/projects/p1/agents/a1/workbenches/slides/publications")).status).toBe(403);

    const owner = mount({ role: "owner", sites, page });
    const pubRes = await owner.request("/projects/p1/agents/a1/workbenches/slides/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ at: "/deck.md" }),
    });
    expect(pubRes.status).toBe(200);
    const created = (await pubRes.json()) as WorkbenchPublication;
    expect(created.url).toBe("https://sites.example.test/site-1/ui/index.html");

    const listRes = await owner.request("/projects/p1/agents/a1/workbenches/slides/publications");
    expect(((await listRes.json()) as { publications: WorkbenchPublication[] }).publications).toEqual([created]);

    const delRes = await owner.request(`/projects/p1/agents/a1/workbenches/slides/publications/${created.id}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(200);
    const after = await owner.request("/projects/p1/agents/a1/workbenches/slides/publications");
    expect(((await after.json()) as { publications: WorkbenchPublication[] }).publications).toEqual([]);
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
