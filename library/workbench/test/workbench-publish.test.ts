import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import { fileSiteStore } from "../src/published-sites.js";
import { workbenchRoutes } from "../src/routes.js";
import ts from "typescript";
import { compileWorkbenchUi } from "../src/compile-ui.js";
import { readFolder } from "../src/store.js";
import { openUiRuntime } from "../src/ui-runtime.js";
import type { Workbenches } from "../src/mechanism.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-wb-publish-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fsp.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const exampleUrl = (id: string, entry: string) => {
  const u = new URL(`https://${id}.sites.example/`);
  if (entry !== "ui/index.html" && entry !== "index.html") u.pathname = `/${entry}`;
  return u;
};

describe("fileSiteStore (pure immutable snapshot store)", () => {
  const siteId = (url: URL) => url.hostname.split(".")[0]!;

  it("writes immutable snapshots, never reuses retired IDs, and withdraws independently", async () => {
    const root = await makeTempDir();
    const factory = fileSiteStore(root, exampleUrl);
    const sites = factory("proj/agent/slides");
    const other = factory("other/agent/slides");

    const sourceDir = await makeTempDir();
    const img = path.join(sourceDir, "cover.txt");
    fs.writeFileSync(img, "original-bytes");

    const rng: { randomInt(max: number): number } = crypto;
    const draw = vi.spyOn(rng, "randomInt");
    try {
      for (const n of [1, 1, 2, 1, 3]) draw.mockReturnValueOnce(n);

      const first = await sites.deploy(
        new Map([
          ["ui/index.html", new Blob(["<h1>v1</h1>"])],
          ["ui/cover.txt", await fs.openAsBlob(img)],
        ]),
        "Agenda",
        "ui/index.html",
      );
      const second = await sites.deploy(
        new Map([["ui/index.html", new Blob(["<h1>v2</h1>"])]]),
        "Agenda",
        "ui/index.html",
      );
      fs.writeFileSync(img, "mutated-after-publish");

      const firstDir = path.join(root, "sites", "public", siteId(first));
      const secondDir = path.join(root, "sites", "public", siteId(second));
      expect(fs.readFileSync(path.join(firstDir, "ui/cover.txt"), "utf8")).toBe("original-bytes");
      expect(fs.readFileSync(path.join(secondDir, "ui/index.html"), "utf8")).toBe("<h1>v2</h1>");

      expect(await other.list()).toEqual([]);
      expect(await other.withdraw(siteId(first))).toBe(false);
      expect(await sites.list()).toHaveLength(2);

      expect(await sites.withdraw(siteId(first))).toBe(true);
      expect(fs.existsSync(firstDir)).toBe(false);
      expect(fs.existsSync(secondDir)).toBe(true);

      const third = await sites.deploy(
        new Map([["ui/index.html", new Blob(["<h1>v3</h1>"])]]),
        "Agenda",
        "ui/index.html",
      );
      expect(new Set([first.origin, second.origin, third.origin]).size).toBe(3);
    } finally {
      draw.mockRestore();
    }
  });

  it("rejects missing entry and traversal paths", async () => {
    const root = await makeTempDir();
    const sites = fileSiteStore(root, exampleUrl)("proj/agent/demo");
    await expect(sites.deploy(new Map(), "Demo", "ui/index.html")).rejects.toThrow(
      "Missing site entry",
    );
    await expect(
      sites.deploy(
        new Map([
          ["ui/index.html", new Blob(["ok"])],
          ["../escape.txt", new Blob(["nope"])],
        ]),
        "Demo",
        "ui/index.html",
      ),
    ).rejects.toThrow("Invalid site path");
  });
});

describe("workbenchRoutes publication DI and authorization", () => {
  it("returns 404 when no site host is wired, and enforces owner/admin when wired", async () => {
    const root = await makeTempDir();
    const fakeWorkbenches = {
      async installationKey(p: string, a: string, id: string) {
        return `${p}/${a}/${id}`;
      },
      async publicPage(_p: string, _a: string, id: string, at: string) {
        if (id === "notpub") {
          throw new HttpError(409, "not_publishable", "This Workbench does not offer a standalone site.");
        }
        return {
          title: "Deck",
          entry: "ui/index.html",
          assets: new Map([
            ["ui/index.html", new Blob(["<html>published</html>"])],
            ["ui/site.json", new Blob([JSON.stringify({ at })])],
          ]),
        };
      },
    } as unknown as Workbenches;

    const makeApp = (withSites: boolean) => {
      const app = new Hono<AppEnv>();
      app.onError((err, c) => handleError(err, c));
      app.use("*", async (c, next) => {
        const uid = c.req.header("x-user") ?? "owner";
        c.set("user", {
          userId: uid,
          passwordHash: "",
          isAdmin: uid === "admin",
          passwordIsInitial: false,
          displayName: uid,
          avatar: null,
          createdAt: new Date().toISOString(),
        });
        await next();
      });
      app.route(
        "/api/projects/:projectId/agents/:agentId/workbenches",
        workbenchRoutes({
          root,
          ...(withSites ? { sites: fileSiteStore(root, exampleUrl) } : {}),
          workbenches: fakeWorkbenches,
          access: {
            find(_u, projectId) {
              return { projectId, ownerUserId: "owner", createdAt: "", role: "owner" as const };
            },
            canAccess() {
              return true;
            },
            requireProjectAccess(userId, projectId) {
              return {
                projectId,
                ownerUserId: "owner",
                createdAt: "",
                role: userId === "owner" ? "owner" : "member",
              };
            },
            requireProjectOwner(_u, projectId) {
              return { projectId, ownerUserId: "owner", createdAt: "" };
            },
          },
          agentConfig: { async requireExists() {} },
          engines: { current() { throw new Error("unused"); } },
        }),
      );
      return app;
    };

    const base = "/api/projects/proj1/agents/default_agent/workbenches";

    // Without a wired site host: honest 404, no hidden HTTP server spawned
    const unwired = makeApp(false);
    expect((await unwired.request(`${base}/slides/publications`)).status).toBe(404);

    // With a wired site host: member 403, owner/admin 200
    const app = makeApp(true);
    expect(
      (await app.request(`${base}/slides/publications`, { headers: { "x-user": "member" } })).status,
    ).toBe(403);

    const pubRes = await app.request(`${base}/slides/publish`, {
      method: "POST",
      headers: { "x-user": "owner", "content-type": "application/json" },
      body: JSON.stringify({ at: "/deck-1" }),
    });
    expect(pubRes.status).toBe(200);
    const { url } = (await pubRes.json()) as { url: string };
    const id = new URL(url).hostname.split(".")[0]!;
    const siteJson = JSON.parse(
      fs.readFileSync(path.join(root, "sites", "public", id, "ui/site.json"), "utf8"),
    );
    expect(siteJson).toEqual({ at: "/deck-1" });

    const listRes = await app.request(`${base}/slides/publications`, {
      headers: { "x-user": "admin" },
    });
    expect(listRes.status).toBe(200);
    const { publications } = (await listRes.json()) as { publications: Array<{ id: string }> };
    expect(publications.map((p) => p.id)).toEqual([id]);

    const delRes = await app.request(`${base}/slides/publications/${id}`, {
      method: "DELETE",
      headers: { "x-user": "admin" },
    });
    expect(delRes.status).toBe(200);
    expect(fs.existsSync(path.join(root, "sites", "public", id))).toBe(false);
  });
});

describe("UiRuntime.publicFiles", () => {
  it("lists servable runtime files while omitting manifest.json and types/", async () => {
    const manifest = JSON.stringify({
      version: "1",
      imports: { react: "react.js" },
      stylesheet: "ui.css",
      types: "types",
    });
    const mem = new Map<string, Buffer>([
      ["workbench-runtime/manifest.json", Buffer.from(manifest)],
      ["workbench-runtime/react.js", Buffer.from("export default 1;")],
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
