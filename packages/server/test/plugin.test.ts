/**
 * Plugins are modules: the host holds what the loader paired (manifest ↔ code), the
 * platform boots them as children of its tree at EVERY App creation, and what a module
 * contributes lands on the same slots the built-in modules use.
 */
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import { parseManifest, boot, initialDoc } from "@prismshadow/penguin-core/kernel";
import { HotResources } from "@prismshadow/penguin-hmr";
import {
  PluginHost,
  PLUGINS_RESOURCE_ID,
  pluginHostFrom,
} from "@prismshadow/penguin-library-plugin/host";
import {
  HOST_SHARED_SPECIFIERS,
  hostSharedGeneration,
  registerHostSharedModules,
} from "@prismshadow/penguin-library-plugin/host-shared";
import {
  PLATFORM_HOST_SHARED_MODULES,
  registerPlatformHostSharedModules,
} from "../src/hmr/host-shared.js";
import { CreateIndex, CreateTable } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { PENGUIN_FAMILY, HMR_INTERFACES_RESOURCE_ID } from "../src/hmr/capabilities.js";
import { packagedPlatform } from "../src/hmr/platform.js";
import type { SandboxProvider } from "@prismshadow/penguin-core/plugin";
import { createTestApp } from "./helpers.js";

const provider = (name: string): SandboxProvider => ({
  dimensions: ["fs-write"],
  confine: (argv) => ({
    argv: [name, ...argv],
    enforcement: "full",
    denialSignatures: [],
    runnerFailureRules: [],
  }),
});

/** A backend as a plugin module: one provider contributed to sandbox.providers. */
function backend(name: string, onCreate?: () => void): ModuleDef {
  return {
    manifest: parseManifest({
      name: `ext-${name}`,
      requires: {},
      provides: {},
      contributes: {
        "SandboxModule.providers": [{ id: `ext-${name}.provider`, name, dimensions: ["fs-write"] }],
      },
      children: [],
    }),
    create() {
      onCreate?.();
      return { api: {}, bind: { [`ext-${name}.provider`]: provider(name) } };
    },
  };
}

describe("plugin host", () => {
  it("holds every plugin's modules in load order", () => {
    const host = new PluginHost();
    host.use({ specifier: "a", modules: [backend("a1"), backend("a2")], replaces: [] });
    host.use({ specifier: "b", modules: [backend("b1")], replaces: [] });
    expect(host.modules().map((m) => m.manifest.name)).toEqual(["ext-a1", "ext-a2", "ext-b1"]);
  });

  it("refuses a module name another plugin already loaded within the same policy group, while allowing required vs optional to reach unsatisfied leave-out", () => {
    const host = new PluginHost();
    host.use({ specifier: "a", modules: [backend("x")], replaces: [] });
    expect(() => host.use({ specifier: "b", modules: [backend("x")], replaces: [] })).toThrow(
      /plugin 'b': module 'ext-x' is already loaded/,
    );
    const mixed = new PluginHost();
    mixed.use({ specifier: "req-a", modules: [backend("x")], replaces: [], required: true });
    expect(() =>
      mixed.use({ specifier: "opt-b", modules: [backend("x")], replaces: [] }),
    ).not.toThrow();
    expect(mixed.requiredModules().map((m) => m.manifest.name)).toEqual(["ext-x"]);
    expect(mixed.entries().has("req-a")).toBe(false);
    expect(mixed.entries().has("opt-b")).toBe(true);
  });
});

describe("pluginHostFrom", () => {
  it("claims the host the runtime published", () => {
    const resources = new HotResources();
    const host = new PluginHost();
    resources.register(PLUGINS_RESOURCE_ID, host);
    expect(pluginHostFrom(resources)).toBe(host);
  });

  it("falls back to an empty host when nothing was published", () => {
    expect(pluginHostFrom(new HotResources()).modules()).toEqual([]);
  });

  it("reads a host of an older shape as no extensions, and one without replacements as having none", () => {
    // The activate-era runtime published a different object under the same id.
    const old = new HotResources();
    old.register(PLUGINS_RESOURCE_ID, { activated: [], iface: {} });
    expect(pluginHostFrom(old).modules()).toEqual([]);
    expect(pluginHostFrom(old).replacements().size).toBe(0);
    // A modules-only host (before replacements existed): its modules carry over.
    const partial = new HotResources();
    const m = backend("carried");
    partial.register(PLUGINS_RESOURCE_ID, { modules: () => [m] });
    const host = pluginHostFrom(partial);
    expect(host.modules()).toEqual([m]);
    expect(host.replacements().size).toBe(0);
  });
});

describe("host-shared plugin runtime bridge", () => {
  it("keeps loader allowlist and platform module table in exact parity and restores on rollback", () => {
    expect([...Object.keys(PLATFORM_HOST_SHARED_MODULES)].sort()).toEqual(
      [...HOST_SHARED_SPECIFIERS].sort(),
    );

    const xterm = PLATFORM_HOST_SHARED_MODULES["@xterm/headless"] as {
      default?: { Terminal?: unknown };
      Terminal?: unknown;
    };
    expect(typeof xterm.default?.Terminal).toBe("function");

    const g1 = registerPlatformHostSharedModules();
    // Intra-generation re-registration is idempotent and keeps the same generation.
    expect(registerPlatformHostSharedModules()).toBe(g1);
    // Simulating a pushed generation G2 that later rolls back to G1 restores G1's original generation id.
    const g2 = registerHostSharedModules({ "@prismshadow/penguin-core": {} });
    expect(g2).toBeGreaterThan(g1);
    const g3 = registerPlatformHostSharedModules();
    expect(g3).toBe(g1);
    expect(hostSharedGeneration()).toBe(g1);
  });
});

describe("plugin modules on the real platform", () => {
  /** A bare-kernel boot (no capabilities): the sandbox floor plus whatever plugins contribute. */
  async function bootWith(modules: ModuleDef[]) {
    const resources = new HotResources();
    resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
    const host = new PluginHost();
    host.use({ specifier: "test", modules, replaces: [] });
    resources.register(PLUGINS_RESOURCE_ID, host);
    return boot(
      packagedPlatform.impl,
      packagedPlatform.iface,
      initialDoc(packagedPlatform.iface, { motd: "m" }),
      resources,
    );
  }

  it("boots an App when the runtime published no host at all", async () => {
    const resources = new HotResources();
    resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
    const inst = await boot(
      packagedPlatform.impl,
      packagedPlatform.iface,
      initialDoc(packagedPlatform.iface, { motd: "m" }),
      resources,
    );
    expect(inst.api.info()).toMatchObject({ impl: "packaged" });
    inst.dispose();
  });

  it("creates every plugin module per App, so a swap never carries an instance across", async () => {
    let created = 0;
    const a = await bootWith([backend("one", () => created++)]);
    expect(created).toBe(1);
    a.dispose();
    const b = await bootWith([backend("one", () => created++)]);
    expect(created).toBe(2);
    b.dispose();
  });

  it("a contribution to a slot no module declares is dropped, and the tree boots", async () => {
    const stray: ModuleDef = {
      manifest: parseManifest({
        name: "ext-stray",
        requires: {},
        provides: {},
        contributes: { "nowhere.slot": [{ id: "ext-stray.x" }] },
        children: [],
      }),
      create: () => ({ api: {} }),
    };
    const inst = await bootWith([stray]);
    expect(inst.api.info()).toMatchObject({ impl: "packaged" });
    inst.dispose();
  });

  it("applies plugin DbModule.schemas replacements and indexes over built-in AddColumn upgrades", async () => {
    const usageIndexPlugin: ModuleDef = {
      manifest: parseManifest({
        name: "UsageModalitiesIndexPlugin",
        requires: {},
        provides: {},
        contributes: { "DbModule.schemas": [{ id: "usage.modalities.index" }] },
        children: [],
      }),
      create: () => ({
        api: {},
        bind: {
          "usage.modalities.index": [
            new CreateIndex(
              "CREATE INDEX IF NOT EXISTS idx_usage_modalities_probe ON usage_records(modalities);",
            ),
          ],
        },
      }),
    };
    const sessionReplacement: ModuleDef = {
      manifest: parseManifest({
        name: "SessionSchema",
        requires: {},
        provides: { SessionSchema: "penguin#SessionSchema" },
        contributes: { "DbModule.schemas": [{ id: "session.schema" }] },
        children: [],
      }),
      create: () => ({
        api: { SessionSchema: {} },
        bind: {
          "session.schema": [
            ...SESSION_SCHEMA,
            new CreateTable(
              "CREATE TABLE IF NOT EXISTS session_override_probe (id TEXT PRIMARY KEY);",
            ),
          ],
        },
      }),
    };
    const testPlugins = new PluginHost();
    testPlugins.use({
      specifier: "@acme/usage-modalities-index",
      modules: [usageIndexPlugin],
      replaces: [],
    });
    testPlugins.use({
      specifier: "@acme/session-schema-override",
      modules: [],
      replaces: [sessionReplacement],
    });
    const t = await createTestApp({ plugins: testPlugins });
    try {
      expect(
        t.deps.db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sessions'")
          .get(),
      ).toEqual({ name: "sessions" });
      expect(
        t.deps.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'session_override_probe'",
          )
          .get(),
      ).toEqual({ name: "session_override_probe" });
      expect(
        t.deps.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_usage_modalities_probe'",
          )
          .get(),
      ).toEqual({ name: "idx_usage_modalities_probe" });
    } finally {
      await t.cleanup();
    }
  });
});
