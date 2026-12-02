/**
 * The `StartupHooks` slot (runtime/startup-hooks.ts): registration, run order, blocking
 * starts, stop order, and the platform's `Startup` step over it.
 *
 * - Hooks run by priority (lower first), ties in registration order — the six migrated
 *   domains' priorities reproduce the old `Startup` step's call order exactly.
 * - A blocking hook settles before the next one runs; the rest are fire-and-forget.
 * - A failing start never breaks the run: the slot logs and moves on.
 * - Stop hooks run once, in reverse start order, when the tree is disposed.
 */
import { describe, expect, it, vi } from "vitest";
import {
  bootModules,
  moduleDefOf,
  wire,
  Component,
  Module,
  Provide,
  Use,
} from "@prismshadow/penguin-core/kernel";
import type {
  IfaceDecl,
  Manifest,
  ManifestTable,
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

  it("a stop that throws is logged and the remaining stops still run", () => {
    const slot = new StartupHooksProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stops: string[] = [];
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStart("b", () => undefined, { priority: 200 });
    slot.onStop("a", () => stops.push("a"));
    slot.onStop("b", () => {
      throw new Error("stop exploded");
    });
    slot.stop();
    expect(stops).toEqual(["a"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("'b' failed: stop exploded"));
    log.mockRestore();
  });
});

// ───────────────────────── the slot in a booted tree ─────────────────────────

/**
 * The slot's provider node as a tree child boots it, plus two domains that register on it
 * and the platform's last step that runs it — the class form over a hand-written table,
 * the same shape the generator produces for the real tree.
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

const selfComponent = (name: string): Manifest => ({
  name,
  requires: {},
  provides: { [name]: name },
  contributes: {},
  children: [],
});

const MANIFESTS: ManifestTable = {
  HookTree: {
    name: "HookTree",
    requires: {},
    provides: {},
    contributes: {},
    children: ["StartupHooksProvider", "DomainA", "DomainB", "BootStep"],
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
  BootStep: {
    name: "BootStep",
    requires: { startupHooks: { iface: "test#StartupHooks" } },
    provides: { BootStep: "BootStep" },
    contributes: {},
    children: [],
  },
};

const IFACES = {
  "DomainA#DomainA": { name: "DomainA", methods: {}, slots: {} },
  "DomainB#DomainB": { name: "DomainB", methods: {}, slots: {} },
  "BootStep#BootStep": { name: "BootStep", methods: {}, slots: {} },
  "test#StartupHooks": HOOKS_IFACE,
};

/** A domain node that registers a hook: the way the six migrated domains hook the boot. */
const startOrder: string[] = [];
const stopOrder: string[] = [];
@Component()
class DomainA {
  @Use() private readonly startupHooks!: StartupHooks;
  setup() {
    this.startupHooks.onStart("domain-a", () => startOrder.push("a"), { priority: 100 });
    this.startupHooks.onStop("domain-a", () => stopOrder.push("a"));
  }
}
@Component()
class DomainB {
  @Use() private readonly startupHooks!: StartupHooks;
  setup() {
    this.startupHooks.onStart("domain-b", () => startOrder.push("b"), { priority: 200 });
    this.startupHooks.onStop("domain-b", () => stopOrder.push("b"));
  }
}
/** The platform's Startup step: the tree's last node runs what the domains registered. */
@Component()
class BootStep {
  @Use() private readonly startupHooks!: StartupHooks;
  async setup() {
    await this.startupHooks.run();
  }
}

@Module({ children: [StartupHooksProvider, DomainA, DomainB, BootStep] })
class HookTree {}

describe("the StartupHooks tree", () => {
  it("boots: the domains' hooks run at the last step; dispose stops them in reverse", async () => {
    startOrder.length = 0;
    stopOrder.length = 0;
    const tree = await bootModules(moduleDefOf(HookTree, { manifests: MANIFESTS }), {
      ifaces: IFACES,
      resources: noResources,
    });
    // DomainA and DomainB registered during their create; BootStep ran the hooks after.
    expect(startOrder).toEqual(["a", "b"]);
    tree.dispose();
    // The slot's own dispose effect runs the stop hooks once, in reverse start order.
    expect(stopOrder).toEqual(["b", "a"]);
  });
});

describe("the platform's Startup step", () => {
  it("only requires the startup slot, and runs it", async () => {
    const slot = new StartupHooksProvider();
    const started: string[] = [];
    slot.onStart("hook", () => started.push("hook"));
    const step = wire(Startup, { startupHooks: slot as StartupHooks });
    await step.setup();
    expect(started).toEqual(["hook"]);
  });
});
