/**
 * The `StartupHooks` slot (runtime/startup-hooks.ts): registration, run order, blocking
 * starts, stop order, and the platform's `Startup` step over it.
 *
 * - Hooks run by priority (lower first), ties in registration order — the six migrated
 *   domains' priorities reproduce the old `Startup` step's call order exactly.
 * - A blocking hook settles before the next one runs; the rest are fire-and-forget.
 * - A failing start never breaks the run: the slot logs and moves on.
 * - Stop hooks run once, in reverse start order — and only for hooks the run reached: a
 *   boot that failed before a hook's first pass never started it, and a stop that raced a
 *   still-running run closes what has started only.
 */
import { describe, expect, it, vi } from "vitest";
import {
  bootModules,
  moduleDefOf,
  parseManifest,
  wire,
  Component,
  Module,
  Use,
} from "@prismshadow/penguin-core/kernel";
import type {
  ClassCtx,
  IfaceDecl,
  ManifestTable,
  ModuleDef,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import { Startup } from "../src/platform.js";
import { StartupHooksProvider, StartupHooks } from "../src/runtime/startup-hooks.js";

/** The commands hold no live resources, so the registry holds nothing. */
const noResources: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

describe("StartupHooks order", () => {
  it("runs hooks by priority, ties in registration order", async () => {
    const slot = new StartupHooksProvider();
    const order: string[] = [];
    slot.onStart("late", () => order.push("late"), { priority: 1100 });
    slot.onStart("first", () => order.push("first"), { priority: 100 });
    slot.onStart("tied-a", () => order.push("tied-a"));
    slot.onStart("tied-b", () => order.push("tied-b"));
    await slot.run();
    expect(order).toEqual(["first", "tied-a", "tied-b", "late"]);
  });

  it("a blocking hook settles before the next one starts; the rest overlap", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    let releaseBlocking: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseBlocking = resolve;
    });
    slot.onStart(
      "blocking",
      () => {
        events.push("blocking-started");
        return gate;
      },
      { priority: 100, blocking: true },
    );
    slot.onStart("after", () => events.push("after-started"), { priority: 200 });
    const run = slot.run();
    // Let microtasks turn: the blocking hook started, the next one has not.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    releaseBlocking!();
    await run;
    expect(events).toEqual(["blocking-started", "after-started"]);
  });

  it("a failing start is logged and the run continues", async () => {
    const slot = new StartupHooksProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    slot.onStart("broken", () => {
      throw new Error("hook exploded");
    });
    slot.onStart("healthy", () => seen.push("healthy"));
    await slot.run();
    // The failure is a fire-and-forget pass's rejection: let its catch turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(["healthy"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("'broken' failed: hook exploded"));
    log.mockRestore();
  });

  it("run is once: a second call changes nothing", async () => {
    const slot = new StartupHooksProvider();
    const start = vi.fn();
    slot.onStart("once", start);
    await slot.run();
    await slot.run();
    expect(start).toHaveBeenCalledOnce();
  });

  it("a stop that lands mid-run leaves the hooks it never reached unstopped", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    slot.onStart(
      "blocking",
      () => {
        events.push("blocking-started");
        return gate;
      },
      { priority: 100, blocking: true },
    );
    slot.onStart("later", () => events.push("later-started"), { priority: 200 });
    slot.onStop("later", () => events.push("later-stopped"));
    const run = slot.run();
    // The blocking hook started and hangs; the stop closes what has started only.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    slot.stop();
    release();
    await run;
    // "later" was never dispatched: its start never ran, and neither did its stop.
    expect(events).toEqual(["blocking-started"]);
  });

  it("a run that never happened stops nothing: a failed boot started no hook", () => {
    const slot = new StartupHooksProvider();
    const stops: string[] = [];
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStop("a", () => stops.push("a"));
    slot.stop();
    expect(stops).toEqual([]);
  });

  it("onStop registered under a started name joins that hook; stop runs in reverse", async () => {
    const slot = new StartupHooksProvider();
    const stops: string[] = [];
    slot.onStart("first", () => undefined, { priority: 100 });
    slot.onStart("second", () => undefined, { priority: 200 });
    slot.onStop("first", () => stops.push("first"));
    slot.onStop("second", () => stops.push("second"));
    await slot.run();
    slot.stop();
    slot.stop(); // once
    expect(stops).toEqual(["second", "first"]);
  });

  it("a stop that throws is logged and the remaining stops still run", async () => {
    const slot = new StartupHooksProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stops: string[] = [];
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStart("b", () => undefined, { priority: 200 });
    slot.onStop("a", () => stops.push("a"));
    slot.onStop("b", () => {
      throw new Error("stop exploded");
    });
    await slot.run();
    slot.stop();
    expect(stops).toEqual(["a"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("'b' failed: stop exploded"));
    log.mockRestore();
  });
});

// ───────────────────────── the slot in a booted tree ─────────────────────────

/**
 * The slot's provider node as a tree child boots it, plus two domains that register on it,
 * a PLUGIN module appended after the declared children (the way `platformDef` appends the
 * plugins), and the platform's `Startup` step as the LAST node the boot creates — the class
 * form over a hand-written table, the same shape the generator produces for the real tree.
 *
 * The provider's manifest declares no requirement: if the class carried a stale `@Use`
 * field, `moduleDefOf` would reject the table before anything boots.
 */
const HOOKS_IFACE: IfaceDecl = {
  name: "StartupHooks",
  methods: {
    onStart: { params: [], returns: { void: true } },
    onStop: { params: [], returns: { void: true } },
    run: { params: [], returns: { promise: { void: true } } },
    stop: { params: [], returns: { void: true } },
  },
  slots: {},
};

const MANIFESTS: ManifestTable = {
  HookTree: {
    name: "HookTree",
    requires: {},
    provides: {},
    contributes: {},
    children: ["StartupHooksProvider", "DomainA", "DomainB"],
  },
  StartupHooksProvider: {
    name: "StartupHooksProvider",
    requires: {},
    provides: { startupHooks: "test#StartupHooks" },
    contributes: {},
    children: [],
  },
  DomainA: {
    name: "DomainA",
    requires: { startupHooks: { iface: "test#StartupHooks" } },
    provides: { DomainA: "DomainA" },
    contributes: {},
    children: [],
  },
  DomainB: {
    name: "DomainB",
    requires: { startupHooks: { iface: "test#StartupHooks" } },
    provides: { DomainB: "DomainB" },
    contributes: {},
    children: [],
  },
  StartupStep: {
    name: "StartupStep",
    requires: { startupHooks: { iface: "test#StartupHooks" } },
    provides: { StartupStep: "StartupStep" },
    contributes: {},
    children: [],
  },
};

const IFACES = {
  "DomainA#DomainA": { name: "DomainA", methods: {}, slots: {} },
  "DomainB#DomainB": { name: "DomainB", methods: {}, slots: {} },
  "StartupStep#StartupStep": { name: "StartupStep", methods: {}, slots: {} },
  "test#StartupHooks": HOOKS_IFACE,
};

/** Hooks fire and stops run into these, in call order; each domain's own teardown lands here too. */
const startOrder: string[] = [];
const down: string[] = [];

/** A domain node that registers a hook: the way the six migrated domains hook the boot. */
@Component()
class DomainA {
  @Use() private readonly startupHooks!: StartupHooks;
  setup({ effect }: ClassCtx) {
    this.startupHooks.onStart("domain-a", () => startOrder.push("a"), { priority: 100 });
    this.startupHooks.onStop("domain-a", () => down.push("stop:a"));
    effect(() => down.push("teardown:a"));
  }
}
@Component()
class DomainB {
  @Use() private readonly startupHooks!: StartupHooks;
  setup({ effect }: ClassCtx) {
    this.startupHooks.onStart("domain-b", () => startOrder.push("b"), { priority: 200 });
    this.startupHooks.onStop("domain-b", () => down.push("stop:b"));
    effect(() => down.push("teardown:b"));
  }
}

/** The platform's Startup step: the tree's last node runs what the domains registered. */
@Component()
class StartupStep {
  @Use() private readonly startupHooks!: StartupHooks;
  async setup({ effect }: ClassCtx) {
    effect(() => this.startupHooks.stop());
    await this.startupHooks.run();
  }
}

/** A plugin module, appended under the root the way `platformDef` appends the plugins: it registers its hooks from its own create. */
const pluginDef: ModuleDef = {
  manifest: parseManifest({
    name: "PluginModule",
    requires: { startupHooks: { iface: "test#StartupHooks" } },
    provides: {},
    contributes: {},
    children: [],
  }),
  create: (ctx) => {
    const hooks = (ctx.use as { startupHooks: StartupHooks }).startupHooks;
    hooks.onStart("plugin", () => startOrder.push("plugin"), { priority: 300 });
    hooks.onStop("plugin", () => down.push("stop:plugin"));
    ctx.effect(() => down.push("teardown:plugin"));
    return { api: {} };
  },
};

@Module({ children: [StartupHooksProvider, DomainA, DomainB] })
class HookTree {}

describe("the StartupHooks tree", () => {
  it("boots: the plugin's hooks run with the domains' at the last step; dispose stops them before teardown", async () => {
    startOrder.length = 0;
    down.length = 0;
    const tree = await bootModules(
      moduleDefOf(HookTree, {
        manifests: MANIFESTS,
        extra: [pluginDef, moduleDefOf(StartupStep, { manifests: MANIFESTS })],
      }),
      { ifaces: IFACES, resources: noResources },
    );
    // The domains registered during their create; the plugin — appended after the declared
    // children, the way the platform appends its plugins — registered during its own; the
    // step, the LAST node the boot creates, ran all of them in priority order.
    expect(startOrder).toEqual(["a", "b", "plugin"]);
    tree.dispose();
    // The step's dispose is drained FIRST (created last): every stop precedes every
    // consumer's own teardown — the plugin's included — each in reverse start order, once.
    expect(down).toEqual([
      "stop:plugin",
      "stop:b",
      "stop:a",
      "teardown:plugin",
      "teardown:b",
      "teardown:a",
    ]);
  });
});

describe("the platform's Startup step", () => {
  it("only requires the startup slot, and runs it", async () => {
    const slot = new StartupHooksProvider();
    const started: string[] = [];
    slot.onStart("hook", () => started.push("hook"));
    const step = wire(Startup, { startupHooks: slot as StartupHooks });
    const disposers: Array<() => void> = [];
    await step.setup({
      contributions: {},
      resources: noResources,
      effect: (d) => disposers.push(d),
    });
    expect(started).toEqual(["hook"]);
    // The step registered the slot's stop as its own dispose effect: the stops run before
    // any consumer is torn down.
    expect(disposers).toHaveLength(1);
    slot.onStop("hook", () => started.push("stopped"));
    disposers[0]!();
    expect(started).toEqual(["hook", "stopped"]);
  });
});
