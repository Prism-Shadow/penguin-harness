/**
 * The plugins after a restore onto another system or architecture (PRFC-0049 D7): what the
 * backup carried may not run here, so the backup plugin's server module installs each listed
 * plugin again — a registry one by name and version, an uploaded one from the package kept in
 * `plugins/archives/` — and records the outcome in the restore report, once.
 *
 * - Given a report that lists a registry plugin, an uploaded one and one the registry no longer
 *   has, each is installed again from where it came, the one that failed stays as it was, the
 *   report records it, the App loads what was installed, and a second try does nothing.
 * - Given a restore onto the same system, the plugins are left alone.
 * - Given the App booting with the plugin on such a data root, the module asks the host's
 *   installer and re-assembles the App, in the background, once.
 *
 * The installer is the one boundary stood in for: it records what it was asked and lays a
 * package down as npm would, or fails for the plugin a case names. Booting the App, the
 * re-assembly is stood in for as well, counted.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InstalledPackage } from "@prismshadow/penguin-library-plugin/install";
import type { PluginPackages } from "@prismshadow/penguin-library-plugin/mechanisms";
import {
  readRestoreReport,
  writeRestoreReport,
  type RestoreReport,
} from "../../../../plugins/backup/src/restore/report.js";
import { reinstallRestoredPlugins } from "../../../../plugins/backup/src/server/reinstall.js";
import { AppReassembly } from "../../src/hmr/capabilities.js";
import { createTestApp, makeTempRoot, removeTempRoot } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { backupPlugin } from "./plugin.js";

const REGISTRY = "@penguinharness/charts";
const UPLOADED = "my-uploaded-tool";
const BROKEN = "@penguinharness/gone-from-registry";

function report(plugins: RestoreReport["plugins"]): RestoreReport {
  return {
    restoredAt: "2026-12-14T09:30:00.000Z",
    archive: "/backups/b.tar.gz",
    createdAt: "2026-12-13T22:00:00.000Z",
    source: {
      os: "win32",
      arch: "x64",
      root: "C:\\Users\\alice\\.penguin\\data",
      version: "0.3.0",
    },
    counts: { projects: 1, agents: 1, sessions: 1 },
    aside: null,
    secrets: "none",
    missingSecrets: [],
    workspaces: [],
    external: [],
    conflicts: [],
    links: [],
    machines: [],
    plugins,
    paused: true,
    runningSessions: [],
  };
}

describe("reinstalling the plugins a restore carried from another system", () => {
  let root: string;
  let prefix: string;
  const asked: string[] = [];
  let applied = 0;

  /** The plugin as the backup carried it: in the prefix, built on the old system. */
  async function carried(name: string, version: string): Promise<void> {
    const dir = path.join(prefix, "node_modules", ...name.split("/"));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name, version }));
    await fs.writeFile(path.join(dir, "native.node"), "built on win32-x64");
  }

  /** What the installer lays down: the package, built here. */
  async function laid(name: string, version: string): Promise<InstalledPackage> {
    const dir = path.join(prefix, "node_modules", ...name.split("/"));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name, version }));
    await fs.writeFile(path.join(dir, "native.node"), "built here");
    return { name, version };
  }

  const packages = {
    install: async (_root: string, spec: string) => {
      asked.push(`install ${spec}`);
      if (spec.startsWith(BROKEN)) throw new Error("E404 not in this registry");
      const at = spec.lastIndexOf("@");
      return laid(spec.slice(0, at), spec.slice(at + 1));
    },
    installTarball: async (_root: string, file: string, name: string) => {
      asked.push(`tarball ${path.basename(file)} ${await fs.readFile(file, "utf8")}`);
      return laid(name, "2.0.0");
    },
  };

  beforeEach(async () => {
    root = await makeTempRoot();
    prefix = path.join(root, "plugins");
    asked.length = 0;
    applied = 0;
    await carried(REGISTRY, "1.4.0");
    await carried(UPLOADED, "2.0.0");
    await carried(BROKEN, "0.9.0");
    await fs.mkdir(path.join(prefix, "archives"), { recursive: true });
    await fs.writeFile(path.join(prefix, "archives", "my-uploaded-tool-2.0.0.tgz"), "the package");
    await fs.writeFile(
      path.join(prefix, "package.json"),
      JSON.stringify({
        name: "penguin-plugins",
        private: true,
        dependencies: {
          [REGISTRY]: "^1.4.0",
          [UPLOADED]: "file:archives/my-uploaded-tool-2.0.0.tgz",
          [BROKEN]: "^0.9.0",
        },
      }),
    );
  });
  afterEach(async () => {
    await removeTempRoot(root);
  });

  const run = () =>
    reinstallRestoredPlugins({
      root,
      packages,
      apply: async () => {
        applied += 1;
      },
      log: () => {},
    });

  it("installs each again from where it came, keeps the one that failed as it was, and records it", async () => {
    await writeRestoreReport(
      root,
      report({
        reinstall: true,
        list: [
          { name: REGISTRY, version: "1.4.0", source: "registry" },
          { name: UPLOADED, version: "2.0.0", source: "archive" },
          { name: BROKEN, version: "0.9.0", source: "registry" },
        ],
      }),
    );

    expect(await run()).toEqual({ reinstalled: [REGISTRY, UPLOADED], failed: [BROKEN] });

    expect(asked).toEqual([
      `install ${REGISTRY}@1.4.0`,
      "tarball my-uploaded-tool-2.0.0.tgz the package",
      `install ${BROKEN}@0.9.0`,
    ]);
    const built = (name: string) =>
      fs.readFile(path.join(prefix, "node_modules", ...name.split("/"), "native.node"), "utf8");
    expect(await built(REGISTRY)).toBe("built here");
    expect(await built(UPLOADED)).toBe("built here");
    // The one that could not be installed again is still there, as the backup carried it.
    expect(await built(BROKEN)).toBe("built on win32-x64");
    // The kept package is still kept.
    expect(
      await fs.readFile(path.join(prefix, "archives", "my-uploaded-tool-2.0.0.tgz"), "utf8"),
    ).toBe("the package");
    expect((await readRestoreReport(root))?.plugins).toMatchObject({
      done: true,
      failed: [BROKEN],
    });
    // The App loads what was installed.
    expect(applied).toBe(1);

    // Tried once: the next start does nothing.
    expect(await run()).toBeNull();
    expect(asked).toHaveLength(3);
  });

  it("leaves the plugins alone when the restore stayed on the same system", async () => {
    await writeRestoreReport(
      root,
      report({
        reinstall: false,
        list: [{ name: REGISTRY, version: "1.4.0", source: "registry" }],
      }),
    );
    expect(await run()).toBeNull();
    expect(asked).toEqual([]);
    expect(applied).toBe(0);
  });
});

describe("the backup module coming up on a data root restored from another system", () => {
  let t: TestApp | undefined;
  const asked: string[] = [];
  let reassembled = 0;

  afterEach(async () => {
    await t?.cleanup();
    t = undefined;
  });

  it("installs the listed plugins again through the host's installer and re-assembles the App, once", async () => {
    const packages: PluginPackages = {
      check: async () => {},
      install: async (root, spec) => {
        asked.push(spec);
        const at = spec.lastIndexOf("@");
        const name = spec.slice(0, at);
        const dir = path.join(root, "plugins", "node_modules", ...name.split("/"));
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name }));
        return { name, version: spec.slice(at + 1) };
      },
      installFiles: async () => {
        throw new Error("not used");
      },
      installTarball: async () => {
        throw new Error("not used");
      },
      installChannel: async () => {
        throw new Error("not used");
      },
      remove: async () => {},
    };
    t = await createTestApp({
      plugins: backupPlugin(),
      pluginPackages: packages,
      nodes: [
        [
          AppReassembly,
          new AppReassembly(async () => {
            reassembled += 1;
            return true;
          }),
        ],
      ],
      // What a restore onto another system left: the report asking for the reinstall.
      beforeSeed: (root) =>
        writeRestoreReport(
          root,
          report({
            reinstall: true,
            list: [{ name: REGISTRY, version: "1.4.0", source: "registry" }],
          }),
        ),
    });
    const root = t.root;

    const deadline = Date.now() + 10_000;
    while ((await readRestoreReport(root))?.plugins.done !== true) {
      if (Date.now() > deadline) throw new Error("the reinstall did not finish");
      await new Promise((r) => setTimeout(r, 20));
    }
    expect((await readRestoreReport(root))?.plugins).toMatchObject({ done: true, failed: [] });
    expect(asked.filter((spec) => spec.startsWith(REGISTRY))).toEqual([`${REGISTRY}@1.4.0`]);
    // The re-assembly runs behind the report's write.
    const settled = Date.now() + 2000;
    while (reassembled === 0 && Date.now() < settled) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(reassembled).toBe(1);
  });
});
