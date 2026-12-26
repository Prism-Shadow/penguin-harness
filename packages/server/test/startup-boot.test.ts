/**
 * The App's startup initializer slot (src/runtime/app-initializers.ts) at its two load-bearing seams.
 *
 * Every domain and every plugin module registers its own startup pass on `AppInitializers`, and
 * the boot runs it explicitly once the whole tree is up — after the plugin modules mounted
 * (hmr/platform.ts), with nothing hanging on a node's position. Teardown stays on each module's
 * own DI `effect` so `tree.dispose()` tears down in reverse DI creation order. What the checks
 * ride on:
 *
 * - The blocking initializer — the stored-config migration, registered by the real provider
 *   (ProjectConfigServiceProvider), only its migration and the error dashboard stood in
 *   for — holds `run()` until it settles: while the migration hangs, `run()` has not settled,
 *   and no ready hook has started either. A migration that fails never holds the boot — it is
 *   recorded on the error dashboard instead, each file read again at its next pass through the
 *   server.
 * - A plugin module hooks the boot the way any plugin does — by requiring `penguin#AppInitializers`
 *   over the real platform tree: its `onInit` and `onReady` hooks run in phase order during boot,
 *   and its own `effect()` runs on disposal.
 */
import { describe, expect, it } from "vitest";
import { parseManifest, wire } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { AppInitializersProvider } from "../src/runtime/app-initializers.js";
import type { AppInitializers } from "../src/runtime/app-initializers.js";
import type { Paths } from "../src/hmr/capabilities.js";
import { ProjectConfigServiceProvider } from "../src/services/project-config-service.js";
import { createTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

// ───────────────── the blocking migration, over the real provider ─────────────────

/**
 * The blocking initializer — `projects.config-migration`, registered by the real provider
 * (services/project-config-service.ts): the promise `onInit` returns IS the migration, so boot
 * waits for it to settle, and a failure never blocks boot — it is recorded on the error
 * dashboard instead, each file read again at its next pass through the server.
 */
describe("the projects.config-migration initializer", () => {
  /** The real provider over a raw slot, with only the error dashboard stood in for. */
  function wiredProvider(slot: AppInitializersProvider, codes: Array<string | undefined>) {
    const errors = {
      record: (args: { code?: string }) => codes.push(args.code),
    } as unknown as Errors;
    return wire(ProjectConfigServiceProvider, {
      paths: { root: "/nonexistent-test-root" } as Paths,
      errors,
      appInitializers: slot,
    });
  }

  it("is blocking: the run settles only once the migration has", async () => {
    const slot = new AppInitializersProvider();
    const codes: Array<string | undefined> = [];
    const provider = wiredProvider(slot, codes);
    await provider.setup();
    let finished = false;
    let runSettled = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    provider.ProjectConfigService.migrateStoredConfigs = async () => {
      await gate;
      finished = true;
    };
    const run = slot.run().finally(() => {
      runSettled = true;
    });
    // Let microtasks turn: the initializer fired and hangs inside the migration — the
    // blocking run itself is still pending (this is what the boot waits on), and nothing
    // after it would have started either.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(finished).toBe(false);
    expect(runSettled).toBe(false);
    release();
    await run;
    expect(runSettled).toBe(true);
    expect(finished).toBe(true);
    expect(codes).toEqual([]);
  });

  it("a failing migration is recorded, and the run still settles", async () => {
    const slot = new AppInitializersProvider();
    const codes: Array<string | undefined> = [];
    const provider = wiredProvider(slot, codes);
    await provider.setup();
    provider.ProjectConfigService.migrateStoredConfigs = async () => {
      throw new Error("migration exploded");
    };
    // The caught promise IS the initializer: the blocking run settles with the failure
    // recorded — the boot is never left waiting on it.
    await slot.run();
    expect(codes).toEqual(["config_migration_failed"]);
  });
});

// ───────────────────── the slot over the real platform tree ─────────────────────

/**
 * A plugin module hooks the boot the way any plugin does — by requiring `penguin#AppInitializers`
 * over the real platform tree. The run happens after the plugin modules mounted, so the plugin's
 * initializers are registered by the time it runs; teardown happens via the module's own DI
 * `effect()` when the tree disposes.
 */
describe("the app initializers over the real platform tree", { timeout: 30_000 }, () => {
  it("runs a plugin module's onInit and onReady during boot, and tears down via effect on dispose", async () => {
    const events: string[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "@acme/app-initializers",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeAppInitializers",
            requires: { appInitializers: { iface: "penguin#AppInitializers" } },
            provides: {},
            contributes: {},
            children: [],
          }),
          create({ use, effect }) {
            const initializers = use.appInitializers as AppInitializers;
            initializers.onReady("acme.ready", () => events.push("ready:acme"));
            initializers.onInit("acme.init", () => events.push("init:acme"));
            effect(() => events.push("teardown:acme"));
            return { api: {} };
          },
        } satisfies ModuleDef,
      ],
      replaces: [],
    });
    const t: TestApp = await createTestApp({ plugins: host });
    try {
      // The boot ran the plugin's onInit ahead of onReady.
      expect(events).toEqual(["init:acme", "ready:acme"]);
      // Disposing the platform runs the plugin's own DI teardown effect once.
      t.deps.hmr.dispose();
      expect(events).toEqual(["init:acme", "ready:acme", "teardown:acme"]);
    } finally {
      await t.cleanup();
    }
  });
});
