/**
 * Loading the plugin host, after the loading moved below the seam.
 *
 * The host every surface reads from must always describe the tree that is actually running.
 * The platform's own create() reads the closure and imports it, and only a create() that
 * succeeded writes the registry; applying a change is the App re-assembling itself
 * (hmr/platform.ts), which plugins-installed.test.ts drives end to end. What these tests pin
 * is the load: what is reused, what is dropped, which assets are read, and what a failure does.
 */
import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { HotResources } from "@prismshadow/penguin-hmr";
import {
  PLUGINS_RESOURCE_ID,
  PluginHost,
  pluginHostFrom,
  runningPluginModules,
} from "../src/host.js";
import { loadPluginHost, loadRootPluginHost } from "../src/loader.js";
import { bindPluginPlatformPorts, type PluginPlatformPorts } from "../src/ports.js";
import { writeClassPackage } from "./fixtures/plugin-fixtures.js";
import type { LoadedPlugin } from "../src/host.js";

/**
 * The loader reads the platform's facts (a push's assets, the platform's interface table)
 * through the ports; the server's startup and platform entry points bind them, and a test binds
 * its own: the assets dir stands in as is, and the interface table stays empty — a fixture
 * package's ifaces are its own, so the loader asks the platform nothing.
 */
bindPluginPlatformPorts({
  unpackedAssetsDir: (dir) => dir,
  platformIfaceTable: { ifaces: {}, types: {} },
  isDevProfile: () => false,
} satisfies PluginPlatformPorts);

/** A data root whose one Project asks for these specifiers. */
async function rootAsking(specifiers: string[]): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "penguin-apply-"));
  await mkdir(path.join(root, "projects", "p1"), { recursive: true });
  await writeFile(
    path.join(root, "projects", "p1", ".project_config.toml"),
    `models = []\n[plugins]\n${specifiers.map((s) => `${JSON.stringify(s)} = "*"`).join("\n")}\n`,
    "utf8",
  );
  return root;
}

/** An entry as an earlier App would have left it: one module, already imported. */
const entry = (specifier: string, name: string, file?: string): LoadedPlugin => ({
  specifier,
  ...(file === undefined ? {} : { file }),
  modules: [
    {
      manifest: { name, requires: {}, provides: {}, contributes: {}, children: [] },
      create: () => ({ api: {} }),
    },
  ],
  replaces: [],
});

describe("loadPluginHost", () => {
  it("keeps what the closure still asks for, by identity, and drops the rest", async () => {
    const root = await rootAsking(["@acme/kept"]);
    try {
      const resources = new HotResources();
      const inherited = new PluginHost();
      // Held from a file that no longer resolves (nothing installs @acme/kept here): the
      // held file and the resolved one are both absent-or-different, so this is the case
      // where an entry is NOT reused. Kept for the drop half of the assertion.
      const kept = entry("@acme/kept", "Kept");
      inherited.use(kept);
      inherited.use(entry("@acme/dropped", "Dropped"));
      resources.register(PLUGINS_RESOURCE_ID, inherited);

      const host = await loadPluginHost(resources, root);

      // A plugin the closure no longer names is simply not in the new host.
      expect([...host.entries().keys()]).toEqual([]);
      // Registering is the caller's, at its commit: a create() that throws must leave the
      // previous App's host in place.
      expect(pluginHostFrom(resources)).toBe(inherited);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("reuses an entry only while the same file is behind the name", async () => {
    // The push this rule exists for: a hot update writes the builtin plugins to a NEW assets
    // directory, so an entry held by specifier alone would keep running the previous build's
    // plugin code — the push would land everywhere except the plugins. Seen for real: a fixed
    // claude-code plugin shipped to a machine and the old one kept spawning.
    const root = await rootAsking(["@acme/real"]);
    try {
      const dir = path.join(root, "plugins", "node_modules", "@acme", "real");
      await writeClassPackage(dir, { name: "@acme/real", module: "AcmeReal" });

      const resources = new HotResources();
      const first = await loadPluginHost(resources, root);
      const held = first.entries().get("@acme/real");
      expect(held?.file).toBe(path.join(dir, "index.js"));

      // Same file behind the name: the same object, not a second import.
      resources.register(PLUGINS_RESOURCE_ID, first);
      const again = await loadPluginHost(resources, root);
      expect(again.entries().get("@acme/real")).toBe(held);

      // A different file behind it — what a push produces — is imported again.
      const moved = new PluginHost();
      moved.use({ ...held!, file: path.join(root, "old-assets", "index.js") });
      resources.register(PLUGINS_RESOURCE_ID, moved);
      const afterPush = await loadPluginHost(resources, root);
      expect(afterPush.entries().get("@acme/real")).not.toBe(held);
      expect(afterPush.entries().get("@acme/real")?.file).toBe(path.join(dir, "index.js"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("loads the assets it is BOOTING with, not the ones already committed", async () => {
    // A hot upgrade materializes the new assets and publishes them before create() runs, but
    // commits harness.json only after that boot succeeds. A loader reading the committed
    // pointer therefore reads the version it is replacing — and every push would ship plugins
    // one version stale. Seen exactly that way on a machine: a corrected plugin arrived and
    // the previous build's copy kept running until the next push.
    const root = await rootAsking(["@acme/shipped"]);
    try {
      const build = async (dir: string, marker: string) => {
        const pkg = path.join(dir, "plugins", "node_modules", "@acme", "shipped");
        await writeClassPackage(pkg, { name: "@acme/shipped", module: marker });
      };
      const committed = path.join(root, "hmr", "store", "assets", "old");
      const booting = path.join(root, "hmr", "store", "assets", "new");
      await build(committed, "Old");
      await build(booting, "New");
      await mkdir(path.join(root, "hmr"), { recursive: true });
      await writeFile(
        path.join(root, "hmr", "harness.json"),
        JSON.stringify({ assets: { dir: "store/assets/old" } }),
      );

      // What harness.json names, when nobody says otherwise.
      const committedHost = await loadPluginHost(new HotResources(), root);
      expect(committedHost.modules().map((m) => m.manifest.name)).toEqual(["Old"]);

      // What the booting version carries, when the host says which assets those are.
      const bootingHost = await loadPluginHost(new HotResources(), root, booting);
      expect(bootingHost.modules().map((m) => m.manifest.name)).toEqual(["New"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("skips a specifier it cannot import instead of failing the boot", async () => {
    const root = await rootAsking(["@acme/not-installed"]);
    try {
      const resources = new HotResources();
      const host = await loadPluginHost(resources, root);
      expect([...host.entries().keys()]).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("loads required and optional plugins into one host, hides required from UI lists, and reuses both across generations", async () => {
    const root = await rootAsking([]);
    try {
      const reqDir = path.join(root, "plugins", "node_modules", "@acme", "req");
      const optDir = path.join(root, "plugins", "node_modules", "@acme", "opt");
      await writeClassPackage(reqDir, { name: "@acme/req", module: "ReqMod" });
      await writeClassPackage(optDir, { name: "@acme/opt", module: "OptMod" });

      const resources = new HotResources();
      const first = await loadRootPluginHost(resources, root, ["@acme/opt"], null, {
        required: ["@acme/req"],
      });
      // Optional plugins appear in UI surfaces; required plugins do not.
      expect([...first.entries().keys()]).toEqual(["@acme/opt"]);
      expect(runningPluginModules(first)).toEqual(["OptMod"]);
      expect(first.requiredModules().map((m) => m.manifest.name)).toEqual(["ReqMod"]);
      expect([...first.allEntries().keys()]).toEqual(["@acme/req", "@acme/opt"]);

      // Both required and optional entries are reused by identity on the next generation.
      const heldReq = first.allEntries().get("@acme/req");
      const heldOpt = first.allEntries().get("@acme/opt");
      resources.register(PLUGINS_RESOURCE_ID, first);
      const second = await loadRootPluginHost(resources, root, ["@acme/req"], null, {
        required: ["@acme/opt"],
      });
      expect(second.entries().get("@acme/req")).toBe(heldReq);
      expect(second.entries().has("@acme/opt")).toBe(false);
      expect([...first.entries().keys()]).toEqual(["@acme/opt"]);
      expect(second.allEntries().get("@acme/opt")).toBe(heldOpt);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
