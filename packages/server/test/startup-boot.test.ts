/**
 * The platform's startup step (src/platform.ts `Startup`) over the `StartupHooks` slot.
 *
 * `Startup` no longer names any business domain: the six domains register their own first
 * passes on the slot (runtime/startup-hooks.ts), and this component runs them. What the old
 * step pinned still holds, per hook:
 *
 * - A first pass can fire a missed slot, and a fire can reach the network before it is queued
 *   (a model's credential refresh): the boot must not wait on it, so the port is announced
 *   and local pages are served first. The one blocking hook — the stored-config migration —
 *   settles before the next hook runs, exactly as the old step awaited it.
 * - A first pass that fails is recorded (by the domain's own callback) and the boot is
 *   untouched.
 *
 * The blocking and the record sides are checked against the real provider
 * (ProjectConfigServiceProvider), only its migration replaced with a test double; the last
 * block boots the real platform tree with a plugin module that hooks the boot the way any
 * plugin does: the step runs the plugin's hook, and its dispose stops the hook before the
 * tree tears the plugin down.
 */
import { describe, expect, it } from "vitest";
import { parseManifest, wire } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef, Resources } from "@prismshadow/penguin-core/kernel";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { Startup } from "../src/platform.js";
import { StartupHooksProvider } from "../src/runtime/startup-hooks.js";
import type { StartupHooks } from "../src/runtime/startup-hooks.js";
import type { Paths } from "../src/hmr/capabilities.js";
import { ProjectConfigServiceProvider } from "../src/services/project-config-service.js";
import { createTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** The step's setup registers no live resource, so the registry holds nothing. */
const noResources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/**
 * The startup step over the real slot, with the six migrated hooks registered exactly as
 * their domains register them — same names, priorities, blocking flag and error codes —
 * over a first pass whose behavior `pass` decides.
 */
function startup(pass: () => Promise<void>) {
  const slot = new StartupHooksProvider();
  /** The hook callbacks as they fire, in fire order. */
  const events: string[] = [];
  /** The codes the domains' own callbacks recorded. */
  const codes: string[] = [];
  slot.onStart(
    "projects.config-migration",
    () => {
      events.push("projects.config-migration");
      return Promise.reject(new Error("migration failed")).catch(() =>
        codes.push("config_migration_failed"),
      );
    },
    { priority: 100, blocking: true },
  );
  slot.onStart(
    "schedules.start",
    () => {
      events.push("schedules.start");
      void pass().catch(() => codes.push("scheduler_start_failed"));
    },
    { priority: 200 },
  );
  slot.onStart(
    "company.scheduler-start",
    () => {
      events.push("company.scheduler-start");
      void pass().catch(() => codes.push("org_scheduler_start_failed"));
    },
    { priority: 300 },
  );
  slot.onStart(
    "sessions.adopt-traces",
    () => {
      events.push("sessions.adopt-traces");
      void pass().catch(() => codes.push("trace_adoption_failed"));
    },
    { priority: 400 },
  );
  slot.onStart(
    "agents.resume-deletions",
    () => {
      events.push("agents.resume-deletions");
      void pass().catch(() => codes.push("agent_purge_failed"));
    },
    { priority: 500 },
  );
  slot.onStart(
    "machines.reconnect",
    () => {
      events.push("machines.reconnect");
      void pass().catch(() => codes.push("machines_reconnect_failed"));
    },
    { priority: 600 },
  );
  const step = wire(Startup, { startupHooks: slot });
  return { step, slot, events, codes };
}

describe("the startup step", () => {
  it("runs the hooks in the migrated order and completes while non-blocking passes hang", async () => {
    const { step, events } = startup(() => new Promise<void>(() => {}));
    await step.setup({ contributions: {}, resources: noResources, effect: () => {} });
    // The blocking migration settled; the rest fired and were left to run — the boot
    // did not wait for them, so the setup returned with their passes still pending.
    expect(events).toEqual([
      "projects.config-migration",
      "schedules.start",
      "company.scheduler-start",
      "sessions.adopt-traces",
      "agents.resume-deletions",
      "machines.reconnect",
    ]);
  });

  it("names no business domain: the step carries exactly the slot field", () => {
    const { step } = startup(async () => {});
    // `wire` assigns exactly the fields it is given; a business dependency would need a
    // second field on the class, and this is where a @Use() field would show up.
    expect(Object.getOwnPropertyNames(step)).toEqual(["startupHooks"]);
  });

  it("a pass that fails is recorded by the domain's own callback; the boot is untouched", async () => {
    const { step, codes, events } = startup(async () => {
      throw new Error("credential refresh failed");
    });
    await step.setup({ contributions: {}, resources: noResources, effect: () => {} });
    // Let the fire-and-forget passes settle: their catches record the domain codes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(codes).toEqual([
      "config_migration_failed",
      "scheduler_start_failed",
      "org_scheduler_start_failed",
      "trace_adoption_failed",
      "agent_purge_failed",
      "machines_reconnect_failed",
    ]);
    expect(events).toHaveLength(6);
  });
});

// ───────────────── the blocking migration, over the real provider ─────────────────

/**
 * The one blocking hook — `projects.config-migration`, registered by the real provider
 * (services/project-config-service.ts): the promise the hook returns IS the migration, so
 * `blocking` holds the boot until it settles, and a failure never does — it is recorded on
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
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    provider.ProjectConfigService.migrateStoredConfigs = async () => {
      await gate;
      finished = true;
    };
    const run = slot.run();
    // Let microtasks turn: the hook fired and hangs inside the migration — the blocking
    // run has not settled, and nothing after it would have started either.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(finished).toBe(false);
    release();
    await run;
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

// ───────────────────── the step over the real platform tree ─────────────────────

/**
 * A plugin module hooks the boot the way any plugin does — by requiring the slot's
 * interface (`requiringTasks` in agent-tasks.test.ts is the pattern) — over the real
 * platform tree. The step is the LAST node the boot creates, after the plugin modules, so
 * the plugin's hook is registered by the time it runs: the boot executes it. Under the
 * previous shape (the step a declared child of the root, created before the plugins) the
 * hook was registered too late and never ran. The stop side rides along on the same app:
 * the step's dispose is drained first on the way down, so the plugin's stop precedes its
 * own teardown effect.
 */
describe("the startup step over the real platform tree", { timeout: 30_000 }, () => {
  it("runs a plugin module's hook, and stops it before the plugin's own teardown", async () => {
    const events: string[] = [];
    const host = new PluginHost();
    host.use({
      specifier: "@acme/startup-hooks",
      modules: [
        {
          manifest: parseManifest({
            name: "AcmeStartupHooks",
            requires: { startupHooks: { iface: "@prismshadow/penguin-server#StartupHooks" } },
            provides: {},
            contributes: {},
            children: [],
          }),
          create({ use, effect }) {
            const hooks = use.startupHooks as StartupHooks;
            // Priority 50: the plugin's hook runs first, ahead of the six domains — it is
            // IN the run, not appended after it.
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
      // Down the tree, the step's dispose is drained first: the plugin's stop runs before
      // its own teardown — and before every other consumer's.
      t.deps.tree.dispose();
      expect(events.indexOf("stop:acme")).toBeGreaterThan(-1);
      expect(events.indexOf("stop:acme")).toBeLessThan(events.indexOf("teardown:acme"));
    } finally {
      await t.cleanup();
    }
  });
});
