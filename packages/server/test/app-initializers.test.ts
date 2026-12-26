/**
 * `AppInitializers` (runtime/app-initializers.ts): blocking `init` phase ahead of non-blocking
 * `ready` phase, DI topological ordering of contributed slots, error isolation, once-only
 * execution, and capability isolation (`AppInitializersHostModule` hides `run()` from DI).
 */
import { describe, expect, it, vi } from "vitest";
import { bootModules, parseManifest } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable, ModuleDef, Resources } from "@prismshadow/penguin-core/kernel";
import { createAppInitializerRunner } from "../src/runtime/app-initializers.js";
import type { AppInitializers } from "../src/runtime/app-initializers.js";

describe("AppInitializers", () => {
  it("runs blocking init hooks first, then ready hooks, preserving order within each phase", async () => {
    const order: string[] = [];
    const runner = createAppInitializerRunner(
      [
        { id: "init-a", run: () => order.push("init-a") },
        { id: "init-b", run: () => order.push("init-b") },
      ],
      [
        { id: "ready-a", run: () => order.push("ready-a") },
        { id: "ready-b", run: () => order.push("ready-b") },
      ],
    );
    await runner.run();
    expect(order).toEqual(["init-a", "init-b", "ready-a", "ready-b"]);
  });

  it("awaits each init sequentially before firing ready hooks", async () => {
    const events: string[] = [];
    let releaseBlocking: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseBlocking = resolve;
    });
    const runner = createAppInitializerRunner(
      [
        {
          id: "blocking",
          run: () => {
            events.push("blocking-started");
            return gate;
          },
        },
      ],
      [{ id: "after", run: () => events.push("after-started") }],
    );
    const run = runner.run();
    // Let microtasks turn: the blocking initializer started, the ready hook has not.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    releaseBlocking!();
    await run;
    expect(events).toEqual(["blocking-started", "after-started"]);
  });

  it("logs a failing init or ready and continues running the remaining hooks", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    const runner = createAppInitializerRunner(
      [
        {
          id: "broken-init",
          run: () => {
            throw new Error("init exploded");
          },
        },
        { id: "healthy-init", run: () => seen.push("healthy-init") },
      ],
      [
        {
          id: "broken-ready",
          run: () => {
            throw new Error("ready exploded");
          },
        },
        { id: "healthy-ready", run: () => seen.push("healthy-ready") },
      ],
    );
    await runner.run();
    // Let fire-and-forget ready catches turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(["healthy-init", "healthy-ready"]);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("'broken-init' failed: init exploded"),
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("'broken-ready' failed: ready exploded"),
    );
    log.mockRestore();
  });

  it("run is once: a second call is a no-op", async () => {
    const init = vi.fn();
    const ready = vi.fn();
    const runner = createAppInitializerRunner(
      [{ id: "once-init", run: init }],
      [{ id: "once-ready", run: ready }],
    );
    await runner.run();
    await runner.run();
    expect(init).toHaveBeenCalledOnce();
    expect(ready).toHaveBeenCalledOnce();
  });

  it("delivers contributed initializers in DI topological order (dependencies before dependents)", async () => {
    const resources: Resources = {
      register: () => () => {},
      claim: () => undefined,
    };
    const ifaces: IfaceTable = {
      ifaces: {
        "test#Base": { name: "Base", methods: {}, slots: {} },
        "test#AppInitializers": {
          name: "AppInitializers",
          methods: { run: { params: [], returns: { promise: { void: true } } } },
          slots: {
            init: { data: {}, code: { opaque: "AppInitializerFn" } },
            ready: { data: {}, code: { opaque: "AppInitializerFn" } },
          },
        },
      },
      types: {},
    };
    const order: string[] = [];
    // Dependent is listed BEFORE Base in children, yet depends on Base via `requires`:
    // kernel topological sort must deliver Base's contribution ahead of Dependent's.
    const dependentDef: ModuleDef = {
      manifest: parseManifest({
        name: "Dependent",
        requires: { base: { iface: "test#Base" } },
        provides: {},
        contributes: { "AppInitializersModule.ready": [{ id: "dep.ready" }] },
        children: [],
      }),
      create: () => ({ api: {}, bind: { "dep.ready": () => order.push("dep") } }),
    };
    const baseDef: ModuleDef = {
      manifest: parseManifest({
        name: "Base",
        requires: {},
        provides: { base: "test#Base" },
        contributes: { "AppInitializersModule.ready": [{ id: "base.ready" }] },
        children: [],
      }),
      create: () => ({ api: { base: {} }, bind: { "base.ready": () => order.push("base") } }),
    };
    const hostDef: ModuleDef = {
      manifest: parseManifest({
        name: "AppInitializersHostModule",
        requires: {},
        provides: {},
        contributes: {},
        children: ["AppInitializersModule"],
      }),
      children: [
        {
          manifest: parseManifest({
            name: "AppInitializersModule",
            requires: {},
            provides: { appInitializers: "test#AppInitializers" },
            contributes: {},
            children: [],
          }),
          create: ({ contributions }) => ({
            api: {
              appInitializers: createAppInitializerRunner(
                (contributions.init ?? []).map((c) => ({
                  id: c.id,
                  run: c.code as () => unknown,
                })),
                (contributions.ready ?? []).map((c) => ({
                  id: c.id,
                  run: c.code as () => unknown,
                })),
              ),
            },
          }),
        },
      ],
      create: () => ({ api: {} }),
    };
    const root: ModuleDef = {
      manifest: parseManifest({
        name: "root",
        requires: {},
        provides: {},
        contributes: {},
        children: ["Dependent", "Base", "AppInitializersHostModule"],
      }),
      children: [dependentDef, baseDef, hostDef],
      create: () => ({ api: {} }),
    };
    const tree = await bootModules(root, { ifaces, resources });
    try {
      await tree.api<AppInitializers>("AppInitializersModule", "appInitializers").run();
      expect(order).toEqual(["base", "dep"]);
    } finally {
      tree.dispose();
    }
  });
});
