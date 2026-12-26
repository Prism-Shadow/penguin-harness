/**
 * The App's startup hook slot (src/runtime/startup-hooks.ts) at its two load-bearing seams.
 *
 * Every domain and every plugin module registers its own first pass on the slot, and the
 * boot runs it explicitly once the whole tree is up — after the plugin modules mounted
 * (hmr/platform.ts), with nothing hanging on a node's position. What the checks ride on:
 *
 * - The one blocking hook — the stored-config migration, registered by the real provider
 *   (ProjectConfigServiceProvider), only its migration and the error dashboard stood in
 *   for — holds the RUN until it settles: while the migration hangs, the run has not
 *   settled, and nothing after it would have started either. A migration that fails never
 *   holds the boot — it is recorded on the error dashboard instead, each file read again at
 *   its next pass through the server.
 * - A plugin module hooks the boot the way any plugin does — by requiring the slot's
 *   interface over the real platform tree: its hook is IN the run (not appended after it),
 *   its stop settles before the session manager drains, and the disposal that follows
 *   calls stop again — a no-op by then — before the plugin's own teardown effect.
 */
import { describe, expect, it, vi } from "vitest";
import { parseManifest, wire } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { StartupHooksProvider } from "../src/runtime/startup-hooks.js";
import type { StartupHooks } from "../src/runtime/startup-hooks.js";
import type { Paths } from "../src/hmr/capabilities.js";
import { ProjectConfigServiceProvider } from "../src/services/project-config-service.js";
import { createTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

// ───────────────── the blocking migration, over the real provider ─────────────────

/**
 * The one blocking hook — `projects.config-migration`, registered by the real provider
 * (services/project-config-service.ts): the promise the hook returns IS the migration, so
 * `blocking` holds the run until it settles, and a failure never does — it is recorded on
 * the error dashboard instead, each file read again at its next pass through the server.
 */
describe("the projects.config-migration hook", () => {
  /** The real provider over a raw slot, with only the error dashboard stood in for. */
  function wiredProvider(slot: StartupHooksProvider, codes: Array<string | undefined>) {
    const errors = {
      record: (args: { code?: string }) => codes.push(args.code),
    } as unknown as Errors;
    return wire(ProjectConfigServiceProvider, {
      paths: { root: "/nonexistent-test-root" } as Paths,
      errors,
      startupHooks: slot,
    });
  }

  it("is blocking: the run settles only once the migration has", async () => {
    const slot = new StartupHooksProvider();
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
    // Let microtasks turn: the hook fired and hangs inside the migration — the blocking
    // run itself is still pending (this is what the boot waits on), and nothing after it
    // would have started either.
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
    const slot = new StartupHooksProvider();
    const codes: Array<string | undefined> = [];
    const provider = wiredProvider(slot, codes);
    await provider.setup();
    provider.ProjectConfigService.migrateStoredConfigs = async () => {
      throw new Error("migration exploded");
    };
    // The caught promise IS the hook's start, so the blocking run settles with the
    // failure recorded — the boot is never left waiting on it.
    await slot.run();
    expect(codes).toEqual(["config_migration_failed"]);
  });
});

// ───────────────────── the slot over the real platform tree ─────────────────────

/**
 * A plugin module hooks the boot the way any plugin does — by requiring the slot's
 * interface (`requiringTasks` in agent-tasks.test.ts is the pattern) — over the real
 * platform tree. The run happens after the plugin modules mounted, so the plugin's hook is
 * registered by the time it runs; under the previous shape (a root-child step created
 * before the plugins) it was registered too late and never ran. The down side rides on the
 * same app, in the order an App comes down: the hooks' stops settle before the session
 * manager's drain, and the disposal's second stop is a no-op before the plugin's own
 * teardown effect.
 */
describe("the startup hooks over the real platform tree", { timeout: 30_000 }, () => {
  it("runs a plugin module's hook, stops it before the session drain, and tears it down once", async () => {
    const events: string[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "@acme/startup-hooks",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeStartupHooks",
            requires: { startupHooks: { iface: "penguin#StartupHooks" } },
            provides: {},
            contributes: {},
            children: [],
          }),
          create({ use, effect }) {
            const hooks = use.startupHooks as StartupHooks;
            // Priority 50: the plugin's hook runs first, ahead of the domains — it is IN
            // the run, not appended after it.
            hooks.onStart("acme.startup", () => events.push("start:acme"), { priority: 50 });
            hooks.onStop("acme.startup", () => events.push("stop:acme"));
            effect(() => events.push("teardown:acme"));
            return { api: {} };
          },
        } satisfies ModuleDef,
      ],
      replaces: [],
    });
    const t: TestApp = await createTestApp({ plugins: host });
    try {
      // The boot ran the plugin's hook — and nothing else pushed here.
      expect(events).toEqual(["start:acme"]);
      // The process-exit shutdown: the hooks' stops settle BEFORE the session manager's
      // drain — a hook closes what its start opened first. The manager's drain is recorded
      // by patching it, and restored, so the disposal below runs the real one.
      const drain = t.deps.manager.shutdown.bind(t.deps.manager);
      t.deps.manager.shutdown = async () => {
        events.push("session-drain");
      };
      const platform = await t.deps.hmr.ensure();
      await platform.api.shutdown();
      expect(events).toEqual(["start:acme", "stop:acme", "session-drain"]);
      t.deps.manager.shutdown = drain;
      // The disposal that follows (a swap, a process exit) calls stop() again — a no-op by
      // then — and the tree's teardown runs the plugin's own dispose effect.
      t.deps.hmr.dispose();
      expect(events).toEqual(["start:acme", "stop:acme", "session-drain", "teardown:acme"]);
    } finally {
      await t.cleanup();
    }
  });

  it("still runs remaining stop hooks and drains sessions when a stop handler fails", async () => {
    const events: string[] = [];
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const host = new PluginHost();
    host.use({
      specifier: "@acme/failing-stop",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeFailingStop",
            requires: { startupHooks: { iface: "penguin#StartupHooks" } },
            provides: {},
            contributes: {},
            children: [],
          }),
          create({ use }) {
            const hooks = use.startupHooks as StartupHooks;
            hooks.onStart("acme.first", () => events.push("start:first"), { priority: 50 });
            hooks.onStop("acme.first", () => events.push("stop:first"));
            hooks.onStart("acme.second", () => events.push("start:second"), { priority: 60 });
            hooks.onStop("acme.second", () => {
              events.push("stop:second:throws");
              throw new Error("stop handler exploded");
            });
            return { api: {} };
          },
        } satisfies ModuleDef,
      ],
      replaces: [],
    });
    const t: TestApp = await createTestApp({ plugins: host });
    try {
      expect(events).toEqual(["start:first", "start:second"]);
      const platform = await t.deps.hmr.ensure();
      const drain = t.deps.manager.shutdown.bind(t.deps.manager);
      t.deps.manager.shutdown = async () => {
        events.push("session-drain");
      };
      try {
        await platform.api.shutdown();
      } finally {
        t.deps.manager.shutdown = drain;
      }
      expect(events).toEqual([
        "start:first",
        "start:second",
        "stop:second:throws",
        "stop:first",
        "session-drain",
      ]);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("'acme.second' failed: stop handler exploded"),
      );
    } finally {
      log.mockRestore();
      await t.cleanup();
    }
  });
});
