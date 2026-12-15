import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { expect, it, vi } from "vitest";
import { startL0, RootInUse } from "../src/l0.js";
import { acquireServerLock, readServerLock } from "../src/lock.js";
import { TRY_AGAIN_LATER } from "../src/hmr/starting.js";
import type { StartProgress, StartStep } from "../src/start-progress.js";

function wsCloseCode(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`);
    ws.once("close", (code) => resolve(code));
    ws.once("error", reject);
  });
}

it("holds one port and root through a failed start, then activates the packaged platform", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-"));
  const options = { root, host: "127.0.0.1", port: 0 };
  const runtime = await startL0(options);
  const primary = runtime.listeners[0]!;
  let closes = 0;
  let extraListens = 0;
  primary.on("close", () => {
    closes += 1;
  });
  primary.on("listening", () => {
    extraListens += 1;
  });
  const get = () => fetch(`http://127.0.0.1:${runtime.port}/`);
  try {
    expect(readServerLock(root)?.port).toBe(runtime.port);
    await expect(startL0(options)).rejects.toBeInstanceOf(RootInUse);
    expect((await get()).status).toBe(503);
    expect(await wsCloseCode(runtime.port)).toBe(TRY_AGAIN_LATER);
    expect(fs.existsSync(path.join(root, "web.db"))).toBe(false);
    const { packagedPlatform } = await import("../src/hmr/platform.js");
    const { HMR_INTERFACES_RESOURCE_ID, PENGUIN_FAMILY } =
      await import("../src/hmr/capabilities.js");
    const ready = () => ({ fetch: () => new Response("ready") });
    await expect(
      runtime.activate(
        packagedPlatform,
        () => {},
        async () => {},
        ready,
      ),
    ).rejects.toThrow("no interface descriptor");
    expect((await get()).status).toBe(503);
    expect(closes).toBe(0);
    expect(extraListens).toBe(0);
    const hmr = await runtime.activate(
      packagedPlatform,
      () => {},
      async (host) => {
        host.resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
      },
      ready,
    );
    expect((await hmr.current()).api.park).toBeTypeOf("function");
    expect(await (await get()).text()).toBe("ready");
    await expect(
      runtime.activate(
        packagedPlatform,
        () => {},
        async () => {},
        ready,
      ),
    ).rejects.toThrow(/already activated/i);
    expect(closes).toBe(0);
    expect(extraListens).toBe(0);
  } finally {
    await runtime.close();
    expect(closes).toBe(1);
    expect(extraListens).toBe(0);
    expect(readServerLock(root)).toBeNull();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("serializes concurrent binds on empty and stale roots without clobbering the winner", async () => {
  for (const seedStale of [false, true]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-race-"));
    try {
      if (seedStale) {
        acquireServerLock(root, { pid: process.pid, port: 1, startedAt: "2020-01-01T00:00:00Z" });
      }
      const options = { root, host: "127.0.0.1", port: 0 };
      const results = await Promise.allSettled([
        startL0(options),
        startL0(options),
        startL0(options),
      ]);
      const winners = results.filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof startL0>>> =>
          r.status === "fulfilled",
      );
      const losers = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(2);
      const winner = winners[0]!.value;
      try {
        expect(readServerLock(root)?.port).toBe(winner.port);
        for (const loser of losers) {
          expect(loser.reason).toBeInstanceOf(RootInUse);
          const owner = (loser.reason as RootInUse).owner;
          if (!seedStale && owner !== null) expect(owner.port).toBe(winner.port);
        }
        // Once bound and published, any further contender observes the live owner's metadata.
        const postBind = await startL0(options).catch((err: unknown) => err);
        expect(postBind).toBeInstanceOf(RootInUse);
        expect((postBind as RootInUse).owner?.port).toBe(winner.port);
        expect((await fetch(`http://127.0.0.1:${winner.port}/`)).status).toBe(503);
      } finally {
        await winner.close();
      }
      expect(readServerLock(root)).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

it("aborts in-flight activation cleanly on close() without publishing serve() or leaking lock", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-close-"));
  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  try {
    const { packagedPlatform } = await import("../src/hmr/platform.js");
    const { HMR_INTERFACES_RESOURCE_ID, PENGUIN_FAMILY } =
      await import("../src/hmr/capabilities.js");
    let releasePrepare!: () => void;
    const inPrepare = new Promise<void>((resolve) => {
      releasePrepare = resolve;
    });
    let enteredPrepare!: () => void;
    const prepareStarted = new Promise<void>((resolve) => {
      enteredPrepare = resolve;
    });
    let serveCalled = false;

    const activation = runtime.activate(
      packagedPlatform,
      () => {},
      async (host) => {
        host.resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
        enteredPrepare();
        await inPrepare;
      },
      () => {
        serveCalled = true;
        return { fetch: () => new Response("should-not-publish") };
      },
    );

    await prepareStarted;
    const closing = runtime.close();
    releasePrepare();

    await expect(activation).rejects.toThrow(/closed during activation/i);
    await closing;
    expect(serveCalled).toBe(false);
    expect(runtime.listeners.every((s) => !s.listening)).toBe(true);
    expect(readServerLock(root)).toBeNull();
    await expect(
      runtime.activate(
        packagedPlatform,
        () => {},
        async () => {},
        () => ({ fetch: () => new Response("late") }),
      ),
    ).rejects.toThrow(/closing/i);
  } finally {
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("never clobbers a successor owner's lock in the same process on close()", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-owner-"));
  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  try {
    const successor = {
      pid: process.pid,
      port: runtime.port + 1,
      startedAt: "2099-01-01T00:00:00.000Z",
    };
    acquireServerLock(root, successor);
    await runtime.close();
    expect(readServerLock(root)).toEqual(successor);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("still closes listeners and releases the root lock when an activated disposer throws", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-dispose-"));
  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  const throwingBundle = {
    id: "throwing-dispose",
    iface: {
      kind: "iface" as const,
      name: "throwing-dispose",
      version: 1,
      context: {
        strictParse: () => ({ ok: true as const, value: {} }),
        describe: () => ({ kind: "any" }),
      },
      methods: ["park"],
      children: {},
      migrations: {},
    },
    impl: {
      create(ctx: { effect: (dispose: () => void) => void }) {
        ctx.effect(() => {
          throw new Error("simulated disposer failure");
        });
        return { park: () => ({}) };
      },
    },
    context: {},
  };
  try {
    await runtime.activate(
      throwingBundle as unknown as Parameters<typeof runtime.activate>[0],
      () => {},
      async () => {},
      () => ({ fetch: () => new Response("ok") }),
    );
    await expect(runtime.close()).rejects.toThrow("simulated disposer failure");
    expect(runtime.listeners.every((s) => !s.listening)).toBe(true);
    expect(readServerLock(root)).toBeNull();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("destroys active upgraded WebSockets and runs prepare teardown before releasing root lock", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-ws-"));
  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  const wss = new WebSocketServer({ noServer: true });
  const events: string[] = [];
  try {
    const { packagedPlatform } = await import("../src/hmr/platform.js");
    const { HMR_INTERFACES_RESOURCE_ID, PENGUIN_FAMILY } =
      await import("../src/hmr/capabilities.js");

    // 1. Failed serve() runs prepare's teardown and keeps runtime reusable.
    await expect(
      runtime.activate(
        packagedPlatform,
        () => {},
        async (host) => {
          host.resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
          return () => {
            events.push(`failed-teardown:lock=${readServerLock(root) !== null}`);
          };
        },
        () => {
          throw new Error("serve-boom");
        },
      ),
    ).rejects.toThrow("serve-boom");
    expect(events).toEqual(["failed-teardown:lock=true"]);

    // 2. Retry succeeds, upgrade a live WebSocket, then close() destroys it before unlocking.
    await runtime.activate(
      packagedPlatform,
      () => {},
      async (host) => {
        host.resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
        return async () => {
          await new Promise((r) => setTimeout(r, 20));
          events.push(`close-teardown:lock=${readServerLock(root) !== null}`);
        };
      },
      () => {
        runtime.listeners[0]!.on("upgrade", (req, socket, head) => {
          wss.handleUpgrade(req, socket, head, () => {});
        });
        return { fetch: () => new Response("live") };
      },
    );

    const ws = new WebSocket(`ws://127.0.0.1:${runtime.port}/desktop-link`);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const wsClosed = new Promise<void>((resolve) => ws.once("close", () => resolve()));

    await runtime.close();
    await wsClosed;
    expect(events).toEqual(["failed-teardown:lock=true", "close-teardown:lock=true"]);
    expect(readServerLock(root)).toBeNull();
  } finally {
    wss.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("bootAppDeps closes owned DB and channels on platform failure without disposing borrowed resources", async () => {
  const { HmrHost } = await import("@prismshadow/penguin-hmr");
  const { PLUGINS_RESOURCE_ID, PluginHost } =
    await import("@prismshadow/penguin-library-plugin/host");
  const { ChannelHub } = await import("@prismshadow/penguin-library-session/runtime/channel");
  const { bootAppDeps } = await import("../src/app.js");
  const { resolveServerConfig } = await import("../src/config.js");
  const { packagedPlatform } = await import("../src/hmr/platform.js");
  const { HMR_CHANNELS_RESOURCE_ID, HMR_DB_RESOURCE_ID } =
    await import("../src/hmr/capabilities.js");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-boot-fail-"));
  const config = resolveServerConfig({
    PENGUIN_HOME: root,
    PENGUIN_WEB_DB: path.join(root, "web.db"),
    HOST: "127.0.0.1",
    PORT: "0",
  });

  // 1. Borrowed host + borrowed plugins: owned DB and channels close; borrowed host/plugins do not.
  const borrowedHost = new HmrHost(root, packagedPlatform);
  const borrowedPlugins = new PluginHost();
  const borrowedHostDispose = vi.spyOn(borrowedHost, "dispose");
  const borrowedPluginsDispose = vi.spyOn(borrowedPlugins, "dispose");
  const channelDisposeSpy = vi.spyOn(ChannelHub.prototype, "dispose");

  let capturedDb: { prepare: (sql: string) => unknown } | undefined;
  const origRegister = borrowedHost.resources.register.bind(borrowedHost.resources);
  borrowedHost.resources.register = (id, resource, dispose) => {
    if (id === HMR_DB_RESOURCE_ID) {
      capturedDb = resource as { prepare: (sql: string) => unknown };
    }
    return origRegister(id, resource, dispose);
  };
  vi.spyOn(borrowedHost, "ensure").mockRejectedValueOnce(new Error("platform-create-boom"));

  try {
    await expect(
      bootAppDeps(config, [], borrowedPlugins, undefined, borrowedHost as never),
    ).rejects.toThrow("platform-create-boom");

    expect(capturedDb).toBeDefined();
    expect(() => capturedDb!.prepare("SELECT 1")).toThrow();
    expect(channelDisposeSpy).toHaveBeenCalledTimes(1);
    expect(borrowedHostDispose).not.toHaveBeenCalled();
    expect(borrowedPluginsDispose).not.toHaveBeenCalled();
    expect(borrowedHost.resources.claim(HMR_DB_RESOURCE_ID)).toBeUndefined();
    expect(borrowedHost.resources.claim(HMR_CHANNELS_RESOURCE_ID)).toBeUndefined();
    expect(borrowedHost.resources.claim(PLUGINS_RESOURCE_ID)).toBeUndefined();

    // 2. Locally owned host + borrowed plugins: owned host, DB, and channels close; borrowed plugins do not.
    channelDisposeSpy.mockClear();
    let ownedDb: { prepare: (sql: string) => unknown } | undefined;
    const ownedHostDispose = vi.spyOn(HmrHost.prototype, "dispose");
    const ownedHostEnsure = vi.spyOn(HmrHost.prototype, "ensure").mockImplementationOnce(function (
      this: InstanceType<typeof HmrHost>,
    ) {
      ownedDb = this.resources.claim(HMR_DB_RESOURCE_ID) as { prepare: (sql: string) => unknown };
      return Promise.reject(new Error("owned-platform-boom"));
    });
    try {
      await expect(bootAppDeps(config, [], borrowedPlugins)).rejects.toThrow("owned-platform-boom");
      expect(ownedDb).toBeDefined();
      expect(() => ownedDb!.prepare("SELECT 1")).toThrow();
      expect(channelDisposeSpy).toHaveBeenCalledTimes(1);
      expect(ownedHostDispose).toHaveBeenCalledTimes(1);
      expect(borrowedPluginsDispose).not.toHaveBeenCalled();
    } finally {
      ownedHostEnsure.mockRestore();
      ownedHostDispose.mockRestore();
    }
  } finally {
    channelDisposeSpy.mockRestore();
    borrowedHostDispose.mockRestore();
    borrowedPluginsDispose.mockRestore();
    borrowedHost.dispose();
    await borrowedPlugins.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("holds the root lock on SIGTERM during syncCarriedImage and stops start-progress cleanly", async () => {
  const { bootProduct } = await import("../src/boot.js");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-boot-sync-"));
  const prevHome = process.env.PENGUIN_HOME;
  const prevDb = process.env.PENGUIN_WEB_DB;
  const prevHost = process.env.HOST;
  const prevPort = process.env.PORT;
  process.env.PENGUIN_HOME = root;
  process.env.PENGUIN_WEB_DB = path.join(root, "web.db");
  process.env.HOST = "127.0.0.1";
  process.env.PORT = "0";

  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  const events: string[] = [];
  const steps: StartStep[] = [];
  let progressDoneCalls = 0;
  const progress: StartProgress = {
    step(step) {
      steps.push(step);
    },
    done() {
      progressDoneCalls += 1;
    },
  };

  let syncStarted!: () => void;
  const onSyncStarted = new Promise<void>((resolve) => {
    syncStarted = resolve;
  });
  let finishSync!: () => void;
  const releaseSync = new Promise<void>((resolve) => {
    finishSync = resolve;
  });

  let shutdownHandler: ((signal: string, exitCode?: number) => Promise<void>) | undefined;
  let shuttingDown = false;
  let shutdownDone: Promise<void> | undefined;
  const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);

  try {
    const bootPromise = bootProduct(
      runtime,
      {
        setShutdown(fn) {
          shutdownHandler = fn;
        },
        requestShutdown(signal, exitCode) {
          if (shuttingDown) return;
          shuttingDown = true;
          shutdownDone = shutdownHandler?.(signal, exitCode);
        },
        isShuttingDown: () => shuttingDown,
      },
      {
        progress,
        syncCarried: async () => {
          events.push("sync-start");
          syncStarted();
          await releaseSync;
          events.push(`sync-end:lock=${readServerLock(root) !== null}`);
          return { kind: "absent", reason: "no-body" };
        },
      },
    );

    await onSyncStarted;
    expect(steps).toEqual(["migrate-data-root", "sync-harness-image"]);
    expect(shutdownHandler).toBeDefined();
    shuttingDown = true;
    shutdownDone = shutdownHandler!("SIGTERM");

    // Give shutdown a turn to attempt closing; root lock must remain held while sync is pending.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readServerLock(root)?.port).toBe(runtime.port);
    expect(runtime.listeners[0]!.listening).toBe(true);
    expect(exitSpy).not.toHaveBeenCalled();

    finishSync();
    await Promise.all([bootPromise, shutdownDone]);

    expect(events).toEqual(["sync-start", "sync-end:lock=true"]);
    expect(progressDoneCalls).toBeGreaterThanOrEqual(1);
    expect(readServerLock(root)).toBeNull();
    expect(runtime.listeners.every((s) => !s.listening)).toBe(true);
    // Undefined exitCode leaves process.exitCode untouched (preserving SERVER_RESTART_EXIT_CODE).
    expect(exitSpy).toHaveBeenCalledWith(undefined);
  } finally {
    exitSpy.mockRestore();
    if (prevHome === undefined) delete process.env.PENGUIN_HOME;
    else process.env.PENGUIN_HOME = prevHome;
    if (prevDb === undefined) delete process.env.PENGUIN_WEB_DB;
    else process.env.PENGUIN_WEB_DB = prevDb;
    if (prevHost === undefined) delete process.env.HOST;
    else process.env.HOST = prevHost;
    if (prevPort === undefined) delete process.env.PORT;
    else process.env.PORT = prevPort;
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("does not expose candidate-only l0/l1 package exports or tsup build entries", () => {
  const pkgPath = new URL("../package.json", import.meta.url);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
    exports?: Record<string, unknown>;
  };
  expect(pkg.exports).toBeDefined();
  expect(pkg.exports!["./l0"]).toBeUndefined();
  expect(pkg.exports!["./l1"]).toBeUndefined();

  const tsupSrc = fs.readFileSync(new URL("../tsup.config.ts", import.meta.url), "utf8");
  expect(tsupSrc).not.toMatch(/\bl0\s*:\s*"src\/l0\.ts"/);
  expect(tsupSrc).not.toMatch(/\bl1\s*:\s*"src\/l1\/index\.ts"/);
  expect(tsupSrc).not.toMatch(/"l1\/platform"\s*:\s*"src\/l1\/platform\.ts"/);
});

it("keeps listener, l0, and pre-bind index free of the full Core barrel and upper-layer implementations", async () => {
  const { fileURLToPath } = await import("node:url");
  const esbuild = await import("esbuild");
  const { pushBundleOptions } = await import("../../../scripts/push-bundle.mjs");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-l0-meta-"));
  const forbidden = [
    /(?:^|\/)packages\/core\/(?:src|dist)\/index\.[jt]s$/,
    /node_modules\/@prismshadow\/penguin-core\/dist\/index\.js$/,
    /@prismshadow\/amsp/,
    /@prismshadow\/mmsp/,
    /@aws-sdk\//,
    /@modelcontextprotocol\//,
    /(?:^|\/)library\/(?!cli\/)/,
    /(?:^|\/)packages\/server\/src\/(?:config|boot|app|platform)\.ts$/,
  ];
  try {
    const inspect = async (relEntry: string, external?: string[]) => {
      const entry = fileURLToPath(new URL(relEntry, import.meta.url));
      const outfile = path.join(tmp, `${path.basename(relEntry)}.mjs`);
      const opts = {
        ...pushBundleOptions(entry, outfile),
        metafile: true as const,
        ...(external ? { external } : {}),
      };
      const result = await esbuild.build(opts);
      const inputs = Object.keys(result.metafile.inputs).filter((k) => !k.startsWith("node:"));
      const bytes = fs.statSync(outfile).size;
      return { inputs, bytes };
    };

    const listener = await inspect("../src/hmr/listener.ts");
    expect(listener.inputs.filter((k) => /penguin-core|packages\/core/.test(k))).toEqual([]);

    const lockGraph = await inspect("../src/lock.ts");
    expect(lockGraph.inputs.filter((k) => /fs-native-extensions/.test(k))).toEqual([]);

    const l0 = await inspect("../src/l0.ts");
    const indexPreBind = await inspect("../src/index.ts", ["./boot.js"]);
    for (const [name, graph] of [
      ["listener.ts", listener],
      ["lock.ts", lockGraph],
      ["l0.ts", l0],
      ["index.ts (pre-bind)", indexPreBind],
    ] as const) {
      expect(graph.inputs.filter((k) => /fs-native-extensions/.test(k))).toEqual([]);
      for (const pattern of forbidden) {
        const hits = graph.inputs.filter((input) => pattern.test(input));
        expect(hits, `${name} unexpectedly pulled ${pattern}`).toEqual([]);
      }
      expect(graph.bytes, `${name} exceeded minimal host budget`).toBeLessThan(1_000_000);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

it("shares listen defaults with core runtime-env without duplicating defaults", async () => {
  const { resolveListenOptions } = await import("../src/hmr/listen-options.js");
  const runtimeEnv = await import("@prismshadow/penguin-core/runtime-env");
  const coreBarrel = await import("@prismshadow/penguin-core");

  expect(runtimeEnv.DEFAULT_SERVER_PORT).toBe(coreBarrel.DEFAULT_SERVER_PORT);
  expect(runtimeEnv.NODE_FLOOR).toBe(coreBarrel.NODE_FLOOR);
  expect(runtimeEnv.SERVER_RESTART_EXIT_CODE).toBe(coreBarrel.SERVER_RESTART_EXIT_CODE);
  expect(runtimeEnv.resolveRoot()).toBe(coreBarrel.resolveRoot());

  const home = "/tmp/penguin-listen-opts-test";
  expect(resolveListenOptions({ PENGUIN_HOME: home })).toEqual({
    root: home,
    host: "127.0.0.1",
    port: runtimeEnv.DEFAULT_SERVER_PORT,
  });
  expect(resolveListenOptions({ PENGUIN_HOME: home, PORT: "" }).port).toBe(
    runtimeEnv.DEFAULT_SERVER_PORT,
  );
  expect(resolveListenOptions({ PENGUIN_HOME: home, PORT: "0", HOST: "0.0.0.0" })).toEqual({
    root: home,
    host: "0.0.0.0",
    port: 0,
  });
  expect(() => resolveListenOptions({ PENGUIN_HOME: home, PORT: "70000" })).toThrow(/Invalid port/);
});

it("bootProduct failure during buildDeps disposes HmrHost exactly once before product teardown", async () => {
  const { HmrHost } = await import("@prismshadow/penguin-hmr");
  const { PluginHost } = await import("@prismshadow/penguin-library-plugin/host");
  const { bootProduct } = await import("../src/boot.js");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-boot-err-"));
  const prevHome = process.env.PENGUIN_HOME;
  const prevDb = process.env.PENGUIN_WEB_DB;
  const prevHost = process.env.HOST;
  const prevPort = process.env.PORT;
  process.env.PENGUIN_HOME = root;
  process.env.PENGUIN_WEB_DB = path.join(root, "web.db");
  process.env.HOST = "127.0.0.1";
  process.env.PORT = "0";

  const runtime = await startL0({ root, host: "127.0.0.1", port: 0 });
  const order: string[] = [];
  const origHostDispose = HmrHost.prototype.dispose;
  const origPluginDispose = PluginHost.prototype.dispose;
  const hostDisposeSpy = vi.spyOn(HmrHost.prototype, "dispose").mockImplementation(function (
    this: InstanceType<typeof HmrHost>,
  ) {
    order.push("host.dispose");
    return origHostDispose.call(this);
  });
  const pluginDisposeSpy = vi.spyOn(PluginHost.prototype, "dispose").mockImplementation(function (
    this: InstanceType<typeof PluginHost>,
  ) {
    order.push("plugins.dispose");
    return origPluginDispose.call(this);
  });
  const ensureSpy = vi
    .spyOn(HmrHost.prototype, "ensure")
    .mockRejectedValueOnce(new Error("build-deps-boom"));

  try {
    await expect(
      bootProduct(
        runtime,
        {
          setShutdown() {},
          requestShutdown() {},
          isShuttingDown: () => false,
        },
        { syncCarried: async () => ({ kind: "absent", reason: "no-body" }) },
      ),
    ).rejects.toThrow("build-deps-boom");

    expect(hostDisposeSpy).toHaveBeenCalledTimes(1);
    expect(pluginDisposeSpy).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["host.dispose", "plugins.dispose"]);

    await runtime.close();
    expect(hostDisposeSpy).toHaveBeenCalledTimes(1);
    expect(readServerLock(root)).toBeNull();
  } finally {
    ensureSpy.mockRestore();
    hostDisposeSpy.mockRestore();
    pluginDisposeSpy.mockRestore();
    if (prevHome === undefined) delete process.env.PENGUIN_HOME;
    else process.env.PENGUIN_HOME = prevHome;
    if (prevDb === undefined) delete process.env.PENGUIN_WEB_DB;
    else process.env.PENGUIN_WEB_DB = prevDb;
    if (prevHost === undefined) delete process.env.HOST;
    else process.env.HOST = prevHost;
    if (prevPort === undefined) delete process.env.PORT;
    else process.env.PORT = prevPort;
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
