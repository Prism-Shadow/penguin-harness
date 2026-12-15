/**
 * Published plugin-surface distribution check: verifies the actual built `@prismshadow/penguin-server`
 * package ships `dist/ifaces.json` at its declared `./ifaces.json` subpath (without restoring `./l0`
 * or `./l1`), and that an external plugin importing `Db` and `UiPrefsStore` from
 * `@prismshadow/penguin-server/plugin` builds cleanly against published ESM + `.d.ts` + generated
 * metadata alone (no workspace source) and passes the host's `checkIfaces` boundary check.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import { HotResources } from "@prismshadow/penguin-hmr";
import { parsePluginIfaceTable } from "@prismshadow/penguin-core";
import { checkIfaces, ifaceQuestions } from "@prismshadow/penguin-library-plugin/iface-check";
import { pluginPlatformPorts } from "@prismshadow/penguin-library-plugin/ports";
import { ensurePluginPlatformPorts } from "../src/plugin/platform-ports.js";
import {
  PLATFORM_PLUGIN_PAYLOAD_DIR,
  PLATFORM_PLUGIN_PAYLOAD_MANIFEST,
  PLATFORM_PLUGINS_PREFIX_RESOURCE_ID,
  SETTING_PLATFORM_PLUGIN,
  loadPlatformPlugins,
} from "../src/plugin/platform-plugins.js";

const SERVER_DIR = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(SERVER_DIR, "../..");
const CORE_DIR = path.join(REPO_ROOT, "packages/core");
const KIT_SCRIPT = path.join(REPO_ROOT, "scripts/penguin-kit.mjs");
const DIST_CLI = path.join(CORE_DIR, "dist/penguin-kit/cli.js");
const TSC_BIN = path.join(REPO_ROOT, "node_modules/typescript/bin/tsc");

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("published @prismshadow/penguin-server plugin distribution", () => {
  it("declares ./ifaces.json without ./l0 or ./l1 and builds external UiPrefsRepo from published dist alone", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
      files: string[];
    };
    expect(pkg.exports["./ifaces.json"]).toBe("./dist/ifaces.json");
    expect(pkg.exports).not.toHaveProperty("./l0");
    expect(pkg.exports).not.toHaveProperty("./l1");
    expect(pkg.files).toContain("dist");

    const distIfacesPath = path.join(SERVER_DIR, "dist/ifaces.json");
    expect(fs.existsSync(distIfacesPath), "dist/ifaces.json must be emitted by server build").toBe(
      true,
    );
    const distIfacesText = fs.readFileSync(distIfacesPath, "utf8");
    expect(distIfacesText).not.toMatch(/\/home\/|\/Users\/|[A-Z]:\\/);
    const hostParsed = parsePluginIfaceTable(distIfacesText, distIfacesPath);
    expect(hostParsed.aliases?.["@prismshadow/penguin-server#Db"]).toBe(
      "@prismshadow/penguin-library-db#Db",
    );
    expect(hostParsed.aliases?.["@prismshadow/penguin-server#UiPrefsStore"]).toBe(
      "@prismshadow/penguin-library-setting#UiPrefsStore",
    );

    // Stage an external consumer whose node_modules exposes ONLY package.json + dist (+ bin for core):
    // no src/ directories and no manual copy of ifaces.json.
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-srv-dist-")));
    dirs.push(root);
    const nm = path.join(root, "node_modules");
    const linkPublished = (name: string, srcPkgDir: string, withBin = false) => {
      const dest = path.join(nm, name);
      fs.mkdirSync(dest, { recursive: true });
      fs.copyFileSync(path.join(srcPkgDir, "package.json"), path.join(dest, "package.json"));
      fs.symlinkSync(path.join(srcPkgDir, "dist"), path.join(dest, "dist"));
      if (withBin) fs.symlinkSync(path.join(srcPkgDir, "bin"), path.join(dest, "bin"));
    };
    linkPublished("@prismshadow/penguin-core", CORE_DIR, true);
    linkPublished("@prismshadow/penguin-server", SERVER_DIR);
    linkPublished("@prismshadow/penguin-library-http", path.join(REPO_ROOT, "library/http"));
    for (const dep of ["hono", "yaml", "@types", "@prismshadow/amsp", "@prismshadow/mmsp"]) {
      const srcDep = path.join(REPO_ROOT, "node_modules", dep);
      const dstDep = path.join(nm, dep);
      if (fs.existsSync(srcDep) && !fs.existsSync(dstDep)) {
        fs.mkdirSync(path.dirname(dstDep), { recursive: true });
        fs.symlinkSync(srcDep, dstDep);
      }
    }

    fs.mkdirSync(path.join(root, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "@example/ext-ui-prefs", version: "1.0.0", type: "module" }),
    );
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        include: ["src"],
      }),
    );
    fs.writeFileSync(
      path.join(root, "src/ui-prefs.ts"),
      `import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db, UiPrefsStore } from "@prismshadow/penguin-server/plugin";

@Component()
export class UiPrefsRepo implements UiPrefsStore {
  @Use() private readonly db!: Db;
  get(userId: string): string | null {
    const r = this.db.prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?").get(userId);
    return r ? (r.prefs_json as string) : null;
  }
  set(userId: string, prefsJson: string): void {
    this.db.prepare("INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?)").run(userId, prefsJson);
  }
}
`,
    );
    fs.writeFileSync(
      path.join(root, "src/index.ts"),
      `import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { UiPrefsRepo } from "./ui-prefs.js";
export default { replaces: [UiPrefsRepo] } satisfies Plugin;
`,
    );

    const tscRes = spawnSync(process.execPath, [TSC_BIN, "--noEmit", "-p", "tsconfig.json"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(tscRes.status, tscRes.stdout + tscRes.stderr).toBe(0);

    const kitRes = spawnSync(
      process.execPath,
      [KIT_SCRIPT, "build", "--project", "tsconfig.json", "--out", "ifaces.json"],
      { cwd: root, encoding: "utf8" },
    );
    expect(kitRes.status, kitRes.stderr).toBe(0);
    const distRes = spawnSync(
      process.execPath,
      [DIST_CLI, "build", "--project", "tsconfig.json", "--out", "ifaces-dist.json"],
      { cwd: root, encoding: "utf8" },
    );
    expect(distRes.status, distRes.stderr).toBe(0);

    const outText = fs.readFileSync(path.join(root, "ifaces.json"), "utf8");
    expect(fs.readFileSync(path.join(root, "ifaces-dist.json"), "utf8")).toBe(outText);
    const emitted = JSON.parse(outText) as {
      ifaces: IfaceTable["ifaces"];
      types: IfaceTable["types"];
      modules: Record<string, unknown>;
      plugin: { modules: string[]; replaces: string[] };
    };
    expect(emitted.plugin).toEqual({ modules: [], replaces: ["UiPrefsRepo"] });
    expect(emitted.modules.UiPrefsRepo).toEqual({
      name: "UiPrefsRepo",
      kind: "component",
      requires: { db: { iface: "@prismshadow/penguin-library-db#Db" } },
      provides: {
        UiPrefsRepo: "@example/ext-ui-prefs#UiPrefsRepo",
        UiPrefsStore: "@prismshadow/penguin-library-setting#UiPrefsStore",
      },
      contributes: {},
      children: [],
    });

    // Boundary check against the real host table: both cross-package interfaces (Db, UiPrefsStore)
    // compare cleanly with zero problems and zero uncompared entries.
    const manifest = parseManifest(emitted.modules.UiPrefsRepo, "UiPrefsRepo");
    const boundaryQuestions = ifaceQuestions([manifest]).filter(
      (q) => !q.key.startsWith("@example/ext-ui-prefs#"),
    );
    expect(boundaryQuestions).toHaveLength(2);
    expect(checkIfaces(ts, hostParsed.ifaces, emitted, boundaryQuestions)).toEqual({
      problems: [],
      uncompared: [],
    });

    // Negative control against published @prismshadow/penguin-server/plugin.
    const badFile = path.join(root, "src/bad.ts");
    fs.writeFileSync(
      badFile,
      `import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AgentService, FsLimiter, HttpError } from "@prismshadow/penguin-server/plugin";
@Component()
export class BadPlugin implements FsLimiter {
  @Use() private readonly err!: HttpError;
  @Use() private readonly svc!: AgentService;
  run<T>(fn: () => Promise<T>): Promise<T> { return fn(); }
}
`,
    );
    const badRes = spawnSync(
      process.execPath,
      [DIST_CLI, "build", "--project", "tsconfig.json", "--out", "bad.json"],
      { cwd: root, encoding: "utf8" },
    );
    expect(badRes.status).toBe(1);
    expect(badRes.stderr).toContain("implements 'FsLimiter', which is not an interface class");
    expect(badRes.stderr).toContain("got 'HttpError'");
    expect(badRes.stderr).toContain("got 'AgentService'");
    expect(fs.existsSync(path.join(root, "bad.json"))).toBe(false);
  }, 60_000);

  it("ships required platform plugins in a non-node_modules dist payload, boots outside the workspace, and refuses missing or unlisted payloads", async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, "package.json"), "utf8")) as {
      files: string[];
      dependencies?: Record<string, string>;
    };
    const payloadDir = path.join(SERVER_DIR, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR);
    const manifestFile = path.join(payloadDir, PLATFORM_PLUGIN_PAYLOAD_MANIFEST);
    expect(fs.existsSync(manifestFile), "dist/platform-plugins/manifest.json must be staged").toBe(
      true,
    );
    const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
      platformPlugins: Record<string, string>;
    };
    expect(typeof manifest.platformPlugins[SETTING_PLATFORM_PLUGIN]).toBe("string");

    const stagedSettingDir = path.join(payloadDir, ...SETTING_PLATFORM_PLUGIN.split("/"));
    expect(fs.existsSync(path.join(stagedSettingDir, "package.json"))).toBe(true);
    expect(fs.existsSync(path.join(stagedSettingDir, "ifaces.json"))).toBe(true);
    expect(fs.existsSync(path.join(stagedSettingDir, "dist", "index.js"))).toBe(true);

    // Published npm tarballs exclude nested node_modules; ensure none exist under dist/.
    const hasNestedNodeModules = (dir: string): boolean => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (entry.name === "node_modules") return true;
        if (hasNestedNodeModules(path.join(dir, entry.name))) return true;
      }
      return false;
    };
    expect(hasNestedNodeModules(path.join(SERVER_DIR, "dist"))).toBe(false);

    // Stage ONLY package.json and its declared `files` list outside the workspace.
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-srv-pkg-boot-")));
    dirs.push(root);
    const srv = path.join(root, "srv");
    const nm = path.join(root, "node_modules");
    fs.mkdirSync(srv, { recursive: true });
    fs.mkdirSync(nm, { recursive: true });
    fs.copyFileSync(path.join(SERVER_DIR, "package.json"), path.join(srv, "package.json"));
    for (const rel of pkg.files) {
      const from = path.join(SERVER_DIR, rel);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(srv, rel), { recursive: true });
    }
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      const from = path.join(SERVER_DIR, "node_modules", ...dep.split("/"));
      if (!fs.existsSync(from)) continue;
      const to = path.join(nm, ...dep.split("/"));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.symlinkSync(from, to);
    }
    const webDist = path.join(root, "web-dist");
    fs.mkdirSync(webDist, { recursive: true });
    fs.writeFileSync(
      path.join(webDist, "index.html"),
      "<!doctype html><html><body>ok</body></html>",
    );

    const launchServer = (tag: string) => {
      const home = path.join(root, `home-${tag}`);
      const data = path.join(root, `data-${tag}`);
      const portFile = path.join(root, `port-${tag}.txt`);
      fs.mkdirSync(home, { recursive: true });
      fs.mkdirSync(data, { recursive: true });
      const child = spawn(process.execPath, [path.join(srv, "dist", "index.js")], {
        cwd: root,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: home,
          HOST: "127.0.0.1",
          PORT: "0",
          PENGUIN_HOME: data,
          PENGUIN_PORT_FILE: portFile,
          PENGUIN_WEB_DIST: webDist,
          PENGUIN_SEED_ADMIN_PASSWORD: "packaged-admin-password-123",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      return { child, portFile, output: () => ({ stdout, stderr }) };
    };

    // 1. Positive: boots cleanly from the packaged file set alone outside the workspace.
    const ok = launchServer("ok");
    try {
      const deadline = Date.now() + 20_000;
      let port: number | null = null;
      while (Date.now() < deadline) {
        if (ok.child.exitCode !== null) break;
        if (fs.existsSync(ok.portFile)) {
          const raw = fs.readFileSync(ok.portFile, "utf8").trim();
          if (/^\d+$/.test(raw)) {
            port = Number(raw);
            break;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(
        port,
        `server failed to boot:\n${ok.output().stdout}\n${ok.output().stderr}`,
      ).not.toBeNull();
      const origin = `http://localhost:${port}`;
      const loginRes = await fetch(`${origin}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ userId: "admin", password: "packaged-admin-password-123" }),
      });
      expect(loginRes.status).toBe(200);
      const cookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;
      const settingsRes = await fetch(`${origin}/api/admin/settings`, {
        headers: { cookie },
      });
      expect(settingsRes.status).toBe(200);
      ok.child.kill("SIGTERM");
      const exitCode = await new Promise<number | null>((resolve) =>
        ok.child.once("exit", (code) => resolve(code)),
      );
      expect(exitCode).toBe(0);
    } finally {
      if (ok.child.exitCode === null) ok.child.kill("SIGKILL");
    }

    // 2. Negative: unlisted package in manifest is refused (no arbitrary package execution).
    const srvPayloadDir = path.join(srv, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR);
    const srvManifest = path.join(srvPayloadDir, PLATFORM_PLUGIN_PAYLOAD_MANIFEST);
    fs.writeFileSync(srvManifest, JSON.stringify({ platformPlugins: {} }) + "\n", "utf8");
    const unlisted = launchServer("unlisted");
    const unlistedExit = await new Promise<number | null>((resolve) =>
      unlisted.child.once("exit", (code) => resolve(code)),
    );
    expect(unlistedExit).not.toBe(0);
    expect(fs.existsSync(unlisted.portFile)).toBe(false);
    expect(unlisted.output().stderr).toContain("Required platform plugin failed to load");
    expect(unlisted.output().stderr).toContain(SETTING_PLATFORM_PLUGIN);

    // 3. Negative: missing payload directory is refused with no workspace/user fallback.
    fs.rmSync(srvPayloadDir, { recursive: true, force: true });
    const missing = launchServer("missing");
    const missingExit = await new Promise<number | null>((resolve) =>
      missing.child.once("exit", (code) => resolve(code)),
    );
    expect(missingExit).not.toBe(0);
    expect(fs.existsSync(missing.portFile)).toBe(false);
    expect(missing.output().stderr).toContain("Required platform plugin failed to load");
    expect(missing.output().stderr).toContain(SETTING_PLATFORM_PLUGIN);
  }, 60_000);

  it("prefers pushed-generation plugins over an installed host payload without stale masking", async () => {
    ensurePluginPlatformPorts();
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-srv-push-prio-")));
    dirs.push(root);

    const payloadDir = path.join(root, "host-payload");
    fs.cpSync(path.join(SERVER_DIR, "dist", PLATFORM_PLUGIN_PAYLOAD_DIR), payloadDir, {
      recursive: true,
    });

    const assetsDir = path.join(root, "pushed-assets");
    const pushedPrefix = path.join(pluginPlatformPorts().unpackedAssetsDir(assetsDir), "plugins");
    const pushedPkgDir = path.join(
      pushedPrefix,
      "node_modules",
      ...SETTING_PLATFORM_PLUGIN.split("/"),
    );
    fs.mkdirSync(pushedPkgDir, { recursive: true });
    fs.cpSync(path.join(payloadDir, ...SETTING_PLATFORM_PLUGIN.split("/")), pushedPkgDir, {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(pushedPrefix, "package.json"),
      JSON.stringify({
        name: "penguin-builtin-plugins",
        private: true,
        dependencies: {},
        platformPlugins: { [SETTING_PLATFORM_PLUGIN]: "0.2.22" },
      }) + "\n",
      "utf8",
    );

    const resources = new HotResources();
    resources.register(PLATFORM_PLUGINS_PREFIX_RESOURCE_ID, { dir: payloadDir, isolated: true });

    const fromPush = await loadPlatformPlugins(resources, [SETTING_PLATFORM_PLUGIN], assetsDir);
    expect(fromPush.loaded).toHaveLength(1);
    expect(fromPush.loaded[0]!.specifier).toBe(SETTING_PLATFORM_PLUGIN);
    expect(fromPush.loaded[0]!.file).toBe(
      fs.realpathSync(path.join(pushedPkgDir, "dist", "index.js")),
    );

    const fromHost = await loadPlatformPlugins(resources, [SETTING_PLATFORM_PLUGIN], null);
    expect(fromHost.loaded).toHaveLength(1);
    expect(fromHost.loaded[0]!.specifier).toBe(SETTING_PLATFORM_PLUGIN);
    expect(fromHost.loaded[0]!.file).toBe(
      fs.realpathSync(
        path.join(payloadDir, ...SETTING_PLATFORM_PLUGIN.split("/"), "dist", "index.js"),
      ),
    );
  });
});
