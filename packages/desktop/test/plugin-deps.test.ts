/**
 * Conditional PRFC-0027 `ifaces.json#deps` sync for desktop builds:
 * each platform/architecture bundle receives only its own matching target dep(s) from
 * `PENGUIN_PLUGIN_TARBALLS`, prunes other targets, and fails closed when a tarball dir is
 * provided but a matching target dep is missing.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import * as core from "@prismshadow/penguin-core";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(pkgDir, "..", "..");
const { desktopTargetEnv, syncTargetPluginDeps } = (await import(
  pathToFileURL(path.join(repoRoot, "scripts", "lib", "plugin-deps.mjs")).href
)) as {
  desktopTargetEnv: (platform: string, arch: number | string) => core.HostEnvironment;
  syncTargetPluginDeps: (opts: {
    prefixDir: string;
    targetEnv: core.HostEnvironment;
    tarballsDir?: string | null;
    core?: typeof core;
    log?: (line: string) => void;
  }) => Promise<{ matched: string[]; staged: string[]; pruned: string[]; missing: string[] }>;
};

const tempDirs: string[] = [];
afterAll(async () => {
  await Promise.all(tempDirs.map((d) => fsp.rm(d, { recursive: true, force: true })));
});

const FACADE_IFACES = {
  ifaces: {},
  types: {},
  modules: {
    AgentStateGix: {
      name: "AgentStateGix",
      requires: {},
      provides: {},
      contributes: {},
      children: [],
    },
  },
  plugin: { modules: ["AgentStateGix"], replaces: [] },
  byFeature: ["target"],
  deps: [
    {
      package: "@penguinharness/agent-state-gix-linux-x64-gnu",
      when: "target:x86_64-unknown-linux-gnu",
    },
    {
      package: "@penguinharness/agent-state-gix-darwin-arm64",
      when: "target:aarch64-apple-darwin",
    },
    { package: "@penguinharness/agent-state-gix-darwin-x64", when: "target:x86_64-apple-darwin" },
    {
      package: "@penguinharness/agent-state-gix-win32-x64-msvc",
      when: "target:x86_64-pc-windows-msvc",
    },
  ],
};

async function makeFixture() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "desktop-plugin-deps-"));
  tempDirs.push(root);
  const prefixDir = path.join(root, "plugins");
  const facadeDir = path.join(prefixDir, "node_modules", "@penguinharness", "agent-state-gix");
  await fsp.mkdir(facadeDir, { recursive: true });
  await fsp.writeFile(
    path.join(prefixDir, "package.json"),
    JSON.stringify({
      name: "penguin-builtin-plugins",
      private: true,
      version: "0.0.0",
      dependencies: { "@penguinharness/agent-state-gix": "0.1.0" },
    }),
  );
  await fsp.writeFile(
    path.join(facadeDir, "package.json"),
    JSON.stringify({ name: "@penguinharness/agent-state-gix", version: "0.1.0" }),
  );
  await fsp.writeFile(path.join(facadeDir, "ifaces.json"), JSON.stringify(FACADE_IFACES));

  const tarballsDir = path.join(root, "tarballs");
  for (const dep of FACADE_IFACES.deps) {
    const dir = path.join(tarballsDir, ...dep.package.split("/"));
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: dep.package, version: "0.1.0", main: "./index.node" }),
    );
    await fsp.writeFile(path.join(dir, "index.node"), `binary:${dep.package}`);
  }
  return { root, prefixDir, tarballsDir };
}

describe("desktop conditional plugin target deps", () => {
  it("stages only the matching arch/platform target dep and prunes others", async () => {
    const { prefixDir, tarballsDir } = await makeFixture();
    const stale = path.join(
      prefixDir,
      "node_modules",
      "@penguinharness",
      "agent-state-gix-darwin-x64",
    );
    await fsp.mkdir(stale, { recursive: true });
    await fsp.writeFile(
      path.join(stale, "package.json"),
      JSON.stringify({ name: "@penguinharness/agent-state-gix-darwin-x64", version: "0.1.0" }),
    );

    const res = await syncTargetPluginDeps({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 3), // Arch.arm64
      tarballsDir,
      core,
    });
    expect(res.staged).toEqual(["@penguinharness/agent-state-gix-darwin-arm64"]);
    expect(res.pruned).toEqual(["@penguinharness/agent-state-gix-darwin-x64"]);
    expect(res.missing).toEqual([]);
    expect(
      fs.existsSync(
        path.join(
          prefixDir,
          "node_modules",
          "@penguinharness",
          "agent-state-gix-darwin-arm64",
          "index.node",
        ),
      ),
    ).toBe(true);
    expect(fs.existsSync(stale)).toBe(false);
    expect(
      fs.existsSync(
        path.join(prefixDir, "node_modules", "@penguinharness", "agent-state-gix-win32-x64-msvc"),
      ),
    ).toBe(false);
  });

  it("selects win32-x64-msvc and linux-x64-gnu for their respective desktop bundles", async () => {
    const win = await makeFixture();
    const winRes = await syncTargetPluginDeps({
      prefixDir: win.prefixDir,
      targetEnv: desktopTargetEnv("win32", 1),
      tarballsDir: win.tarballsDir,
      core,
    });
    expect(winRes.staged).toEqual(["@penguinharness/agent-state-gix-win32-x64-msvc"]);

    const lin = await makeFixture();
    const linRes = await syncTargetPluginDeps({
      prefixDir: lin.prefixDir,
      targetEnv: desktopTargetEnv("linux", 1),
      tarballsDir: lin.tarballsDir,
      core,
    });
    expect(linRes.staged).toEqual(["@penguinharness/agent-state-gix-linux-x64-gnu"]);
  });

  it("fails closed when tarballsDir is provided without the target dep, and skips when unset", async () => {
    const { root, prefixDir } = await makeFixture();
    const emptyTarballs = path.join(root, "empty-tarballs");
    await fsp.mkdir(emptyTarballs, { recursive: true });

    await expect(
      syncTargetPluginDeps({
        prefixDir,
        targetEnv: desktopTargetEnv("darwin", 1),
        tarballsDir: emptyTarballs,
        core,
      }),
    ).rejects.toThrow(/agent-state-gix-darwin-x64/);

    const soft = await syncTargetPluginDeps({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 1),
      tarballsDir: null,
      core,
    });
    expect(soft.missing).toEqual(["@penguinharness/agent-state-gix-darwin-x64"]);
  });

  it("after-pack.cjs hooks plugin-deps.cjs", async () => {
    const src = await fsp.readFile(path.join(pkgDir, "build", "after-pack.cjs"), "utf8");
    expect(src).toContain('require("./plugin-deps.cjs")');
  });
});
