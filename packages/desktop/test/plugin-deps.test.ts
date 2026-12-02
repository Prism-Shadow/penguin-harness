/**
 * Conditional PRFC-0027 `ifaces.json#deps` sync for desktop builds:
 * each platform/architecture bundle unpacks only its own matching target `.tgz` from
 * `PENGUIN_PLUGIN_TARBALLS` via `scripts/lib/external-plugins.mjs`'s `unpackPackage`,
 * prunes other targets, and fails closed when a tarball dir is provided without the target tarball.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import * as core from "@prismshadow/penguin-core";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(pkgDir, "..", "..");
const require = createRequire(import.meta.url);
const tar = createRequire(path.join(repoRoot, "packages/server/package.json"))("tar") as {
  c: (opts: { gzip: boolean; file: string; cwd: string }, files: string[]) => Promise<void>;
};
const { tarballName } = (await import(
  pathToFileURL(path.join(repoRoot, "scripts/lib/external-plugins.mjs")).href
)) as { tarballName: (pin: { name: string; version: string }) => string };

const { desktopTargetEnv, syncTargetPluginDeps } = require("../build/plugin-deps.cjs") as {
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
      version: "=0.1.0",
      when: "target:x86_64-unknown-linux-gnu",
    },
    {
      package: "@penguinharness/agent-state-gix-darwin-arm64",
      version: "=0.1.0",
      when: "target:aarch64-apple-darwin",
    },
    {
      package: "@penguinharness/agent-state-gix-darwin-x64",
      version: "=0.1.0",
      when: "target:x86_64-apple-darwin",
    },
    {
      package: "@penguinharness/agent-state-gix-win32-x64-msvc",
      version: "=0.1.0",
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
  await fsp.mkdir(tarballsDir, { recursive: true });
  for (const dep of FACADE_IFACES.deps) {
    const stage = await fsp.mkdtemp(path.join(root, "stage-"));
    const pkgRoot = path.join(stage, "package");
    await fsp.mkdir(pkgRoot, { recursive: true });
    await fsp.writeFile(
      path.join(pkgRoot, "package.json"),
      JSON.stringify({ name: dep.package, version: "0.1.0", main: "./index.node" }),
    );
    await fsp.writeFile(path.join(pkgRoot, "index.node"), `binary:${dep.package}`);
    await tar.c(
      {
        gzip: true,
        file: path.join(tarballsDir, tarballName({ name: dep.package, version: "0.1.0" })),
        cwd: stage,
      },
      ["package"],
    );
  }
  return { root, prefixDir, tarballsDir };
}

describe("desktop conditional plugin target deps", () => {
  it("unpacks only the matching arch/platform target tarball and prunes others", async () => {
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
    const addon = path.join(
      prefixDir,
      "node_modules",
      "@penguinharness",
      "agent-state-gix-darwin-arm64",
      "index.node",
    );
    expect(await fsp.readFile(addon, "utf8")).toBe(
      "binary:@penguinharness/agent-state-gix-darwin-arm64",
    );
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

  it("fails closed when tarballsDir is provided without the target tarball, and skips when unset", async () => {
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
    ).rejects.toThrow(/penguinharness-agent-state-gix-darwin-x64-0\.1\.0\.tgz/);

    const soft = await syncTargetPluginDeps({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 1),
      tarballsDir: null,
      core,
    });
    expect(soft.missing).toEqual(["penguinharness-agent-state-gix-darwin-x64-0.1.0.tgz"]);
  });

  it("after-pack.cjs hooks plugin-deps.cjs", async () => {
    const src = await fsp.readFile(path.join(pkgDir, "build", "after-pack.cjs"), "utf8");
    expect(src).toContain('require("./plugin-deps.cjs")');
  });

  it("rejects tarballs whose unpacked package.json version or index.node is invalid", async () => {
    const { root, prefixDir } = await makeFixture();
    const badTarballs = path.join(root, "bad-tarballs");
    await fsp.mkdir(badTarballs, { recursive: true });
    const stage = await fsp.mkdtemp(path.join(root, "bad-stage-"));
    const pkgRoot = path.join(stage, "package");
    await fsp.mkdir(pkgRoot, { recursive: true });
    await fsp.writeFile(
      path.join(pkgRoot, "package.json"),
      JSON.stringify({
        name: "@penguinharness/agent-state-gix-darwin-x64",
        version: "0.2.0",
        main: "./index.node",
      }),
    );
    await fsp.writeFile(path.join(pkgRoot, "index.node"), "wrong-version");
    await tar.c(
      {
        gzip: true,
        file: path.join(
          badTarballs,
          tarballName({ name: "@penguinharness/agent-state-gix-darwin-x64", version: "0.1.0" }),
        ),
        cwd: stage,
      },
      ["package"],
    );

    await expect(
      syncTargetPluginDeps({
        prefixDir,
        targetEnv: desktopTargetEnv("darwin", 1),
        tarballsDir: badTarballs,
        core,
      }),
    ).rejects.toThrow(/does not satisfy =0\.1\.0/);
  });

  it("intersects same-name dep constraints and respects default-enabled feature guards", async () => {
    const { root, prefixDir, tarballsDir } = await makeFixture();
    // Write a 0.2.0 darwin-x64 tarball alongside 0.1.0; =0.1.0 + >=0.1.0 must pick 0.1.0, not 0.2.0.
    const stage = await fsp.mkdtemp(path.join(root, "v2-stage-"));
    const pkgRoot = path.join(stage, "package");
    await fsp.mkdir(pkgRoot, { recursive: true });
    await fsp.writeFile(
      path.join(pkgRoot, "package.json"),
      JSON.stringify({
        name: "@penguinharness/agent-state-gix-darwin-x64",
        version: "0.2.0",
        main: "./index.node",
      }),
    );
    await fsp.writeFile(path.join(pkgRoot, "index.node"), "v0.2.0");
    await tar.c(
      {
        gzip: true,
        file: path.join(
          tarballsDir,
          tarballName({ name: "@penguinharness/agent-state-gix-darwin-x64", version: "0.2.0" }),
        ),
        cwd: stage,
      },
      ["package"],
    );

    const facadeDir = path.join(prefixDir, "node_modules", "@penguinharness", "agent-state-gix");
    await fsp.writeFile(
      path.join(facadeDir, "ifaces.json"),
      JSON.stringify({
        ...FACADE_IFACES,
        features: { fast: { kind: "config", default: true } },
        deps: [
          {
            package: "@penguinharness/agent-state-gix-darwin-x64",
            version: "=0.1.0",
            when: "fast && target:x86_64-apple-darwin",
          },
          {
            package: "@penguinharness/agent-state-gix-darwin-x64",
            version: ">=0.1.0",
            when: "target:x86_64-apple-darwin",
          },
        ],
      }),
    );

    const res = await syncTargetPluginDeps({
      prefixDir,
      targetEnv: desktopTargetEnv("darwin", 1),
      tarballsDir,
      core,
    });
    expect(res.staged).toEqual(["@penguinharness/agent-state-gix-darwin-x64"]);
    const installedPkg = JSON.parse(
      await fsp.readFile(
        path.join(
          prefixDir,
          "node_modules",
          "@penguinharness",
          "agent-state-gix-darwin-x64",
          "package.json",
        ),
        "utf8",
      ),
    ) as { version: string };
    expect(installedPkg.version).toBe("0.1.0");
  });
});
