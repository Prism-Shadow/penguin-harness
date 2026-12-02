/**
 * Conditional PRFC-0027 featured-plugin packaging for desktop builds:
 * each platform/architecture bundle receives ONLY its own matching target backing package(s),
 * prunes other targets, and fails closed when `require: true` and a target package is missing.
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
const { desktopTargetEnv, stageFeaturedPluginsForTarget } = (await import(
  pathToFileURL(path.join(repoRoot, "scripts", "lib", "featured-plugins.mjs")).href
)) as {
  desktopTargetEnv: (platform: string, arch: number | string) => core.HostEnvironment;
  stageFeaturedPluginsForTarget: (opts: {
    prefixDir: string;
    targetEnv: core.HostEnvironment;
    sourcesDir?: string | null;
    require?: boolean;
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
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "desktop-featured-plugins-"));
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

  const sourcesDir = path.join(root, "sources");
  for (const dep of FACADE_IFACES.deps) {
    const dir = path.join(sourcesDir, ...dep.package.split("/"));
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: dep.package, version: "0.1.0", main: "./index.node" }),
    );
    await fsp.writeFile(path.join(dir, "index.node"), `binary:${dep.package}`);
  }
  return { root, prefixDir, sourcesDir };
}

describe("desktop conditional featured-plugin packaging", () => {
  it("stages only the matching arch/platform backing package and prunes others", async () => {
    const { prefixDir, sourcesDir } = await makeFixture();
    // Pre-populate a stale wrong-arch backing package to verify pruning.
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

    const res = await stageFeaturedPluginsForTarget({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 3), // Arch.arm64
      sourcesDir,
      require: true,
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
    const winRes = await stageFeaturedPluginsForTarget({
      prefixDir: win.prefixDir,
      targetEnv: desktopTargetEnv("win32", 1), // Arch.x64
      sourcesDir: win.sourcesDir,
      require: true,
      core,
    });
    expect(winRes.staged).toEqual(["@penguinharness/agent-state-gix-win32-x64-msvc"]);

    const lin = await makeFixture();
    const linRes = await stageFeaturedPluginsForTarget({
      prefixDir: lin.prefixDir,
      targetEnv: desktopTargetEnv("linux", 1), // Arch.x64
      sourcesDir: lin.sourcesDir,
      require: true,
      core,
    });
    expect(linRes.staged).toEqual(["@penguinharness/agent-state-gix-linux-x64-gnu"]);
  });

  it("fails closed when require is true and the target backing package is absent, but succeeds otherwise", async () => {
    const { prefixDir } = await makeFixture();
    await expect(
      stageFeaturedPluginsForTarget({
        prefixDir,
        targetEnv: desktopTargetEnv("darwin", 1), // Arch.x64
        sourcesDir: null,
        require: true,
        core,
      }),
    ).rejects.toThrow(/agent-state-gix-darwin-x64/);

    const soft = await stageFeaturedPluginsForTarget({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 1),
      sourcesDir: null,
      require: false,
      core,
    });
    expect(soft.missing).toEqual(["@penguinharness/agent-state-gix-darwin-x64"]);
  });

  it("after-pack.cjs hooks featured-plugins.cjs", async () => {
    const src = await fsp.readFile(path.join(pkgDir, "build", "after-pack.cjs"), "utf8");
    expect(src).toContain('require("./featured-plugins.cjs")');
  });
});
