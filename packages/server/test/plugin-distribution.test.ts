import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { parseManifest, type IfaceTable } from "@prismshadow/penguin-core/kernel";
import { parsePluginIfaceTable } from "@prismshadow/penguin-core";
import { checkIfaces, ifaceQuestions } from "@prismshadow/penguin-library-plugin/iface-check";
import { APP_PLUGINS_DIR } from "../src/hmr/platform.js";
import {
  declaredAppPluginNames,
  libraryPluginPackages,
} from "../../../scripts/lib/app-plugins.mjs";

const SERVER_DIR = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(SERVER_DIR, "../..");
const CORE_DIR = path.join(REPO_ROOT, "packages/core");
const DIST_CLI = path.join(CORE_DIR, "dist/penguin-kit/cli.js");

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("published @prismshadow/penguin-server plugin distribution", () => {
  const distIfacesPath = path.join(SERVER_DIR, "dist/ifaces.json");
  const distIfacesText = fs.readFileSync(distIfacesPath, "utf8");
  const hostParsed = parsePluginIfaceTable(distIfacesText, distIfacesPath);

  it("ships ./ifaces.json and staged dist/app-plugins", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
      files: string[];
    };
    expect(pkg.exports["./ifaces.json"]).toBe("./dist/ifaces.json");
    expect(pkg.exports).not.toHaveProperty("./l0");
    expect(pkg.exports).not.toHaveProperty("./l1");
    expect(pkg.files).toContain("dist");

    expect(distIfacesText).not.toMatch(/\/home\/|\/Users\/|[A-Z]:\\/);
    const hostRaw = JSON.parse(distIfacesText) as Record<string, unknown>;
    expect(hostRaw).not.toHaveProperty("aliases");
    expect(hostParsed.ifaces.ifaces).toHaveProperty(["penguin#Db"]);
    expect(hostParsed.ifaces.ifaces).toHaveProperty(["penguin#UiPrefsStore"]);
    expect(hostParsed.ifaces.ifaces).toHaveProperty(["penguin#ProjectMachines"]);
    expect(hostParsed.ifaces.ifaces).toHaveProperty(["penguin.server#ProjectMachines"]);
    expect(hostParsed.ifaces.ifaces).not.toHaveProperty(["penguin.server#Db"]);
    expect(hostParsed.ifaces.ifaces).not.toHaveProperty(["@prismshadow/penguin-server#Db"]);

    const payloadDir = path.join(SERVER_DIR, "dist", APP_PLUGINS_DIR);
    const staged = JSON.parse(fs.readFileSync(path.join(payloadDir, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    for (const name of declaredAppPluginNames(REPO_ROOT)) {
      expect(typeof staged.dependencies[name]).toBe("string");
      expect(fs.existsSync(path.join(payloadDir, ...name.split("/"), "ifaces.json"))).toBe(true);
      expect(fs.existsSync(path.join(payloadDir, ...name.split("/"), "dist", "index.js"))).toBe(
        true,
      );
    }
  });

  it("carries neither core nor a model SDK in a plugin", () => {
    // Each plugin is a bundle of its own, and core comes from the platform (host-shared.ts). An
    // import of core that is not listed there is copied in, and with core's root every model SDK:
    // 8 MB, read and held at every start.
    const carried = libraryPluginPackages(REPO_ROOT).flatMap(({ dir }) => {
      const { sources } = JSON.parse(
        fs.readFileSync(path.join(dir, "dist", "app-plugin.js.map"), "utf8"),
      ) as { sources: string[] };
      return sources.filter(
        (file) => !file.startsWith("app:") && /@prismshadow\/(?:penguin-core|mmsp)\//.test(file),
      );
    });
    // It reads folders, and holds no class and no state of core's.
    expect(carried.map((file) => path.parse(file).name)).toEqual(["workspace-access"]);
  });

  // The npm packaging smoke test builds the declarations that JS-only shards omit.
  const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";
  it("builds a plugin from dist alone", { skip: jsOnly, timeout: 60_000 }, () => {
    expect(fs.existsSync(path.join(SERVER_DIR, "dist/plugin/index.d.ts"))).toBe(true);
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-srv-dist-")));
    dirs.push(root);
    const nm = path.join(root, "node_modules");
    for (const [name, srcPkgDir] of [
      ["@prismshadow/penguin-core", CORE_DIR],
      ["@prismshadow/penguin-server", SERVER_DIR],
      ["@prismshadow/penguin-library-http", path.join(REPO_ROOT, "library/http")],
    ] as const) {
      const dest = path.join(nm, name);
      fs.mkdirSync(dest, { recursive: true });
      fs.copyFileSync(path.join(srcPkgDir, "package.json"), path.join(dest, "package.json"));
      fs.symlinkSync(path.join(srcPkgDir, "dist"), path.join(dest, "dist"));
    }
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
      path.join(root, "src/reexport.ts"),
      `export type { Db } from "@prismshadow/penguin-server/plugin";
export type { Db as ServerDb, ProjectMachines as HostProjectMachines } from "@prismshadow/penguin-server/plugin";
`,
    );
    fs.writeFileSync(
      path.join(root, "src/index.ts"),
      `import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { UiPrefsStore } from "@prismshadow/penguin-server/plugin";
import type { HostProjectMachines, ServerDb as LocalDb } from "./reexport.js";
@Component()
export class UiPrefsRepo implements UiPrefsStore {
  @Use() private readonly db!: LocalDb;
  @Use() private readonly machines!: HostProjectMachines;
  get(userId: string): string | null {
    const r = this.db.prepare("SELECT prefs_json FROM ui_prefs WHERE user_id = ?").get(userId);
    return r ? (r.prefs_json as string) : null;
  }
  set(userId: string, prefsJson: string): void {
    this.db.prepare("INSERT INTO ui_prefs (user_id, prefs_json) VALUES (?, ?)").run(userId, prefsJson);
  }
}
export default { replaces: [UiPrefsRepo] } satisfies Plugin;
`,
    );

    const runCli = (out: string) =>
      spawnSync(process.execPath, [DIST_CLI, "build", "--project", "tsconfig.json", "--out", out], {
        cwd: root,
        encoding: "utf8",
      });
    const ok = runCli("ifaces.json");
    expect(ok.status, ok.stderr).toBe(0);

    const emitted = JSON.parse(fs.readFileSync(path.join(root, "ifaces.json"), "utf8")) as {
      ifaces: IfaceTable["ifaces"];
      types: IfaceTable["types"];
      modules: Record<string, unknown>;
      plugin: { modules: string[]; replaces: string[] };
    };
    expect(emitted).not.toHaveProperty("aliases");
    expect(emitted.plugin).toEqual({ modules: [], replaces: ["UiPrefsRepo"] });
    expect(emitted.ifaces).toHaveProperty(["penguin#Db"]);
    expect(emitted.ifaces).toHaveProperty(["penguin.server#ProjectMachines"]);
    expect(emitted.ifaces).not.toHaveProperty(["@example/ext-ui-prefs#Db"]);
    expect(emitted.ifaces).not.toHaveProperty(["@example/ext-ui-prefs#ProjectMachines"]);
    const manifest = parseManifest(emitted.modules.UiPrefsRepo, "UiPrefsRepo");
    expect(manifest.requires.db?.iface).toBe("penguin#Db");
    expect(manifest.requires.machines?.iface).toBe("penguin.server#ProjectMachines");
    expect(manifest.provides.UiPrefsStore).toBe("penguin#UiPrefsStore");
    const questions = ifaceQuestions([manifest]).filter(
      (q) => !q.key.startsWith("@example/ext-ui-prefs#"),
    );
    expect(questions).toHaveLength(3);
    expect(checkIfaces(ts, hostParsed.ifaces, emitted, questions)).toEqual({
      problems: [],
      uncompared: [],
    });

    fs.writeFileSync(
      path.join(root, "src/bad.ts"),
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
    const bad = runCli("bad.json");
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("implements 'FsLimiter', which is not an interface class");
    expect(bad.stderr).toContain("got 'HttpError'");
    expect(bad.stderr).toContain("got 'AgentService'");
    expect(fs.existsSync(path.join(root, "bad.json"))).toBe(false);
  });
});
