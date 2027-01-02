/**
 * The App's declarative startup initializer slots (src/runtime/app-initializers.ts) at their
 * load-bearing seams.
 *
 * Every domain and every plugin module contributes its startup pass statically to
 * `AppInitializersModule.init` or `AppInitializersModule.ready`, and the boot host runs the
 * collected initializers explicitly once the whole tree is up — after the plugin modules mounted
 * (hmr/platform.ts). `AppInitializersHostModule` encapsulates `AppInitializersModule` with
 * `exports: []`, so no module or plugin can `@Use()` `AppInitializers` or invoke `run()`.
 * Teardown stays on each module's own DI `effect` so `tree.dispose()` tears down in reverse DI
 * creation order. What the checks ride on:
 *
 * - The blocking initializer — the stored-config migration, bound by the real provider
 *   (ProjectConfigServiceProvider), only its migration and the error dashboard stood in for —
 *   holds `run()` until it settles: while the migration hangs, `run()` has not settled, and no
 *   ready hook has started either. A migration that fails never holds the boot — it is recorded
 *   on the error dashboard instead, each file read again at its next pass through the server.
 * - An older Project without a thinking level has its previous default written before boot
 *   returns, and completed Projects are skipped on subsequent boots.
 * - A plugin module hooks the boot the way any plugin does — by contributing to
 *   `AppInitializersModule.init` and `AppInitializersModule.ready` over the real platform tree:
 *   its `init` runs before `ready` during boot, and its own `effect()` runs on disposal.
 * - Capability isolation: a plugin that tries to `requires` `penguin#AppInitializers` directly
 *   is rejected by `checkTree` (left out as unsatisfied) and can never obtain `run()`.
 */
import { describe, expect, it } from "vitest";
import { saveProjectConfig } from "@prismshadow/penguin-core";
import { parseManifest, wire } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { createAppInitializerRunner } from "../src/runtime/app-initializers.js";
import type { Paths } from "../src/hmr/capabilities.js";
import { ProjectConfigServiceProvider } from "../src/services/project-config-service.js";
import { createTestApp, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

// ───────────────── the blocking migration, over the real provider ─────────────────

/**
 * The blocking initializer — `projects.config-migration`, contributed by the real provider
 * (services/project-config-service.ts): the promise `migrateConfigs` returns IS the migration,
 * so boot waits for it to settle, and a failure never blocks boot — it is recorded on the error
 * dashboard instead, each file read again at its next pass through the server.
 */
describe("the projects.config-migration initializer", () => {
  /** The real provider with only the error dashboard stood in for. */
  function wiredProvider(codes: Array<string | undefined>) {
    const errors = {
      record: (args: { code?: string }) => codes.push(args.code),
    } as unknown as Errors;
    return wire(ProjectConfigServiceProvider, {
      paths: { root: "/nonexistent-test-root" } as Paths,
      errors,
    });
  }

  it("is blocking: the run settles only once the migration has", async () => {
    const codes: Array<string | undefined> = [];
    const provider = wiredProvider(codes);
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
    const runner = createAppInitializerRunner(
      [{ id: "projects.config-migration", run: provider.migrateConfigs }],
      [],
    );
    const run = runner.run().finally(() => {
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
    const codes: Array<string | undefined> = [];
    const provider = wiredProvider(codes);
    await provider.setup();
    provider.ProjectConfigService.migrateStoredConfigs = async () => {
      throw new Error("migration exploded");
    };
    const runner = createAppInitializerRunner(
      [{ id: "projects.config-migration", run: provider.migrateConfigs }],
      [],
    );
    // The caught promise IS the initializer: the blocking run settles with the failure
    // recorded — the boot is never left waiting on it.
    await runner.run();
    expect(codes).toEqual(["config_migration_failed"]);
  });
});

// ───────────────────── the slots over the real platform tree ─────────────────────

/**
 * A plugin module hooks the boot declaratively by contributing to `AppInitializersModule.init`
 * and `AppInitializersModule.ready` over the real platform tree. `AppInitializers` itself is
 * encapsulated by `AppInitializersHostModule` (`exports: []`) so plugins cannot `@Use` it to
 * invoke `run()` prematurely.
 */
describe("the app initializers over the real platform tree", { timeout: 30_000 }, () => {
  it("writes the missing thinking level of an older Project before boot returns and skips completed ones on restart", async () => {
    let t = await createTestApp({
      durableDatabase: true,
      beforeSeed: async (root) => {
        await saveProjectConfig(root, "older", { name: "Older", models: [] });
        await saveProjectConfig(root, "chosen", {
          name: "Chosen",
          models: [],
          default_chat: { thinking_level: "high" },
        });
      },
    });
    try {
      expect((await t.deps.projectConfigService.readRaw("older")).default_chat).toMatchObject({
        thinking_level: "medium",
      });
      expect((await t.deps.projectConfigService.readRaw("chosen")).default_chat).toMatchObject({
        thinking_level: "high",
      });
      // Clearing the level after completion verifies the next boot honors the ledger.
      await saveProjectConfig(t.root, "older", { name: "Older", models: [] });
      t = await restartTestApp(t);
      expect((await t.deps.projectConfigService.readRaw("older")).default_chat).toBeUndefined();
      expect((await t.deps.projectConfigService.readRaw("chosen")).default_chat).toMatchObject({
        thinking_level: "high",
      });
    } finally {
      await t.cleanup();
    }
  });

  it("runs a plugin module's contributed init and ready during boot, and tears down via effect on dispose", async () => {
    const events: string[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "@acme/app-initializers",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeAppInitializers",
            requires: {},
            provides: {},
            contributes: {
              "AppInitializersModule.ready": [{ id: "acme.ready" }],
              "AppInitializersModule.init": [{ id: "acme.init" }],
            },
            children: [],
          }),
          create({ effect }) {
            effect(() => events.push("teardown:acme"));
            return {
              api: {},
              bind: {
                "acme.init": () => events.push("init:acme"),
                "acme.ready": () => events.push("ready:acme"),
              },
            };
          },
        } satisfies ModuleDef,
      ],
      replaces: [],
    });
    const t: TestApp = await createTestApp({ plugins: host });
    try {
      // The boot ran the plugin's contributed init ahead of ready.
      expect(events).toEqual(["init:acme", "ready:acme"]);
      // Disposing the platform runs the plugin's own DI teardown effect once.
      t.deps.hmr.dispose();
      expect(events).toEqual(["init:acme", "ready:acme", "teardown:acme"]);
    } finally {
      await t.cleanup();
    }
  });

  it("refuses a plugin that tries to require AppInitializers directly", async () => {
    let booted = false;
    const host = new PluginHost();
    host.use({
      specifier: "@acme/illegal-runner-use",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeIllegalRunnerUse",
            requires: { appInitializers: { iface: "penguin#AppInitializers" } },
            provides: {},
            contributes: {},
            children: [],
          }),
          create() {
            booted = true;
            return { api: {} };
          },
        } satisfies ModuleDef,
      ],
      replaces: [],
    });
    const t: TestApp = await createTestApp({ plugins: host });
    try {
      expect(booted).toBe(false);
    } finally {
      await t.cleanup();
    }
  });
});
