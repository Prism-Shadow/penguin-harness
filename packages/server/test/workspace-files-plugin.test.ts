/**
 * WorkspaceFiles plugin boundary and consumer round-trip:
 * - Resolving the real built `@prismshadow/penguin-library-workspace` package (not a
 *   `stageAppPlugins` rewritten manifest) via its ordinary npm root entry (`exports["."]`,
 *   re-exporting `default` from `./plugin.js`) in an isolated temp fixture with its declared
 *   runtime dependencies keeps both named exports and `WorkspaceFilesModule`, boots against
 *   `ifaces.json`, persists writes across reads, and throws a host-recognized branded
 *   `HttpError` on stale `ifVersion`.
 * - A consumer plugin requiring `penguin#WorkspaceFiles` from `WorkspaceFilesModule` inside
 *   `createTestApp` shares the same Workspace file state as the host's Session file routes
 *   in both directions (plugin write -> host read, host write -> plugin read).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { readPluginTable } from "@prismshadow/penguin-core";
import {
  bootModules,
  moduleDefOf,
  parseManifest,
  type ModuleDef,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { isHttpError } from "@prismshadow/penguin-library-http/errors";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import type { SessionCreateResponse } from "../src/api/types.js";
import type { WorkspaceFiles } from "../src/mechanisms/workspace.js";
import { libraryPluginPackages, stageAppPlugins } from "../../../scripts/lib/app-plugins.mjs";
import { apiClient, createTestApp, loginAdmin, removeTempRoot, type TestApp } from "./helpers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WORKSPACE_PKG_DIR = path.join(REPO_ROOT, "library", "workspace");
const REQUIRED_PLUGINS = libraryPluginPackages(REPO_ROOT);
const PROJECT = "default_project";

function wsConsumerPlugin(): ModuleDef {
  return {
    manifest: parseManifest({
      name: "AcmeWorkspaceConsumer",
      requires: {
        files: {
          iface: "penguin#WorkspaceFiles",
          from: "WorkspaceFilesModule",
        },
      },
      provides: {},
      contributes: {
        "HttpModule.routes": [{ id: "acme.ws", prefix: "/api/acme-ws", auth: "user", order: 900 }],
      },
      children: [],
    }),
    create({ use }) {
      const files = use.files as WorkspaceFiles;
      const app = new Hono<AppEnv>();

      app.post("/write", async (c) => {
        const body = (await c.req.json()) as {
          workspace: string;
          rel: string;
          content: string;
          ifVersion?: string;
        };
        try {
          const version = await files.write(
            body.workspace,
            body.rel,
            Buffer.from(body.content, "utf8"),
            body.ifVersion,
          );
          return c.json({ version });
        } catch (err) {
          if (isHttpError(err)) {
            return c.json({ branded: true, status: err.status, code: err.code }, err.status as 409);
          }
          throw err;
        }
      });

      app.get("/read", async (c) => {
        const workspace = c.req.query("workspace") ?? "";
        const rel = c.req.query("rel") ?? "";
        const file = await files.read(workspace, rel);
        return c.json({ content: file.data.toString("utf8"), version: file.version });
      });

      return { api: {}, bind: { "acme.ws": app } };
    },
  };
}

describe("WorkspaceFiles library plugin", () => {
  const dirsToClean: string[] = [];
  let appHandle: TestApp | null = null;

  const makeScratchDir = (prefix: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    dirsToClean.push(dir);
    return dir;
  };

  afterEach(async () => {
    if (appHandle !== null) {
      await appHandle.cleanup();
      appHandle = null;
    }
    while (dirsToClean.length > 0) await removeTempRoot(dirsToClean.pop()!);
  });

  it("loads default export and named exports from the ordinary un-sliced package root and enforces branded HttpError conflicts", async () => {
    const fixtureDir = makeScratchDir("penguin-ws-pkg-");
    const workspace = makeScratchDir("penguin-ws-root-");
    const nm = path.join(fixtureDir, "node_modules");
    const installedPkgDir = path.join(nm, "@prismshadow", "penguin-library-workspace");
    await fsp.mkdir(installedPkgDir, { recursive: true });
    for (const rel of ["package.json", "dist", "ifaces.json"]) {
      await fsp.cp(path.join(WORKSPACE_PKG_DIR, rel), path.join(installedPkgDir, rel), {
        recursive: true,
      });
    }
    // Ordinary declared runtime dependencies of library/workspace (no monorepo tsconfig paths).
    for (const [name, srcDir] of [
      ["@prismshadow/penguin-core", path.join(REPO_ROOT, "packages", "core")],
      ["@prismshadow/penguin-library-http", path.join(REPO_ROOT, "library", "http")],
    ] as const) {
      const dest = path.join(nm, name);
      await fsp.mkdir(dest, { recursive: true });
      await fsp.copyFile(path.join(srcDir, "package.json"), path.join(dest, "package.json"));
      await fsp.symlink(path.join(srcDir, "dist"), path.join(dest, "dist"));
    }
    const honoSrc = path.join(REPO_ROOT, "node_modules", "hono");
    if (fs.existsSync(honoSrc)) await fsp.symlink(honoSrc, path.join(nm, "hono"));

    await fsp.writeFile(
      path.join(fixtureDir, "package.json"),
      JSON.stringify({ name: "ws-boundary-fixture", version: "0.0.0", type: "module" }),
    );
    const resolveScript = path.join(fixtureDir, "resolve.mjs");
    await fsp.writeFile(
      resolveScript,
      'console.log(import.meta.resolve("@prismshadow/penguin-library-workspace"));\n',
    );

    const entryUrl = execFileSync(process.execPath, [resolveScript], {
      cwd: fixtureDir,
      encoding: "utf8",
    }).trim();
    expect(entryUrl).toBe(pathToFileURL(path.join(installedPkgDir, "dist", "index.js")).href);

    const mod = (await import(entryUrl)) as { default?: Plugin; WorkspaceFiles?: unknown };
    expect(typeof mod.WorkspaceFiles).toBe("function");
    const pluginModules = mod.default?.modules ?? [];
    expect(pluginModules).toHaveLength(1);

    const table = readPluginTable(installedPkgDir);
    expect(table).not.toBeNull();
    expect(table!.ifaces.ifaces).toHaveProperty(["penguin#WorkspaceFiles"]);
    expect(table!.manifests).toHaveProperty("WorkspaceFilesModule");

    const rootDef: ModuleDef = {
      manifest: parseManifest({
        name: "FixtureRoot",
        requires: {},
        provides: {},
        contributes: {},
        children: ["WorkspaceFilesModule"],
      }),
      children: [moduleDefOf(pluginModules[0]!, { manifests: table!.manifests })],
      create: () => ({ api: {} }),
    };
    const resources: Resources = { register: () => () => {}, claim: () => undefined };
    const tree = await bootModules(rootDef, { ifaces: table!.ifaces, resources });
    try {
      const files = tree.api<WorkspaceFiles>("WorkspaceFilesModule", "WorkspaceFiles");
      const v1 = await files.write(workspace, "hello.txt", Buffer.from("from-pkg", "utf8"));
      const readBack = await files.read(workspace, "hello.txt");
      expect(readBack.data.toString("utf8")).toBe("from-pkg");
      expect(readBack.version).toBe(v1);

      let conflict: unknown;
      try {
        await files.write(workspace, "hello.txt", Buffer.from("stale", "utf8"), 'W/"0-0"');
      } catch (err) {
        conflict = err;
      }
      expect(isHttpError(conflict)).toBe(true);
      expect(conflict).toMatchObject({ status: 409, code: "file_changed" });
      expect((await files.read(workspace, "hello.txt")).data.toString("utf8")).toBe("from-pkg");
    } finally {
      tree.dispose();
    }
  });

  it("shares WorkspaceFiles state between an installed consumer plugin and host Session routes", async () => {
    const workDir = makeScratchDir("penguin-ws-host-");
    const appPluginsDir = path.join(workDir, APP_PLUGINS_DIR);
    await stageAppPlugins(appPluginsDir, REQUIRED_PLUGINS);

    const host = new PluginHost();
    host.use({ specifier: "@acme/ws-consumer", modules: [wsConsumerPlugin()], replaces: [] });
    appHandle = await createTestApp({ appPluginsDir, plugins: host });

    const api = apiClient(appHandle.app, (await loginAdmin(appHandle.app)).cookie);
    const configured = await api.put(`/api/projects/${PROJECT}/models`, {
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6", contextWindow: 128000 }],
    });
    expect(configured.status).toBe(200);

    const created = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
    expect(created.status).toBe(201);
    const { sessionId, workspace } = ((await created.json()) as SessionCreateResponse).session;

    // Plugin writes -> host reads the exact bytes and version marker.
    const written = await api.post("/api/acme-ws/write", {
      workspace,
      rel: "shared.txt",
      content: "from-plugin",
    });
    expect(written.status).toBe(200);
    const { version: v1 } = (await written.json()) as { version: string };

    const hostUrl = `/api/sessions/${sessionId}/files/content?path=shared.txt`;
    const hostRead = await api.get(hostUrl);
    expect(hostRead.status).toBe(200);
    expect(await hostRead.text()).toBe("from-plugin");
    expect(hostRead.headers.get("etag")).toBe(v1);

    // Host writes with precondition -> plugin reads the updated content and rejects stale writes.
    const hostWrite = await api.put(hostUrl, {
      dataBase64: Buffer.from("from-host", "utf8").toString("base64"),
      ifVersion: v1,
    });
    expect(hostWrite.status).toBe(204);
    const v2 = hostWrite.headers.get("etag");
    expect(v2).toMatch(/^W\/"\d+-\d+"$/);

    const pluginRead = await api.get(
      `/api/acme-ws/read?workspace=${encodeURIComponent(workspace)}&rel=shared.txt`,
    );
    expect(pluginRead.status).toBe(200);
    expect(await pluginRead.json()).toEqual({ content: "from-host", version: v2 });

    const stale = await api.post("/api/acme-ws/write", {
      workspace,
      rel: "shared.txt",
      content: "stale-overwrite",
      ifVersion: v1,
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ branded: true, status: 409, code: "file_changed" });

    expect(await (await api.get(hostUrl)).text()).toBe("from-host");

    const stat = await api.post(`/api/sessions/${sessionId}/files/stat`, {
      paths: ["shared.txt", "../escape.txt"],
    });
    expect(stat.status).toBe(200);
    expect(await stat.json()).toEqual({ existing: ["shared.txt"] });

    // Removing the staged workspace plugin must fail closed rather than falling back to the repo tree.
    await appHandle.cleanup();
    appHandle = null;
    await fsp.rm(path.join(appPluginsDir, "@prismshadow", "penguin-library-workspace"), {
      recursive: true,
      force: true,
    });
    await expect(createTestApp({ appPluginsDir })).rejects.toThrow(
      /@prismshadow\/penguin-library-workspace/,
    );
  }, 30_000);
});
