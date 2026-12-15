/**
 * The listening process owns the port and the root lock. The product is not an import of
 * this module: it can be loaded after bind, and only activate() may start its first tree.
 */
import fs from "node:fs";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Park } from "@prismshadow/penguin-core/kernel";
import {
  HmrHost,
  hmrMain,
  type Hmr,
  type PlatformBundle,
  type Replace,
} from "@prismshadow/penguin-hmr";
import { activeRootLock, claimServerLock, releaseServerLock, type ServerLock } from "./lock.js";
import {
  closePlatformServer,
  listenForPlatform,
  type ListenAddress,
  type PlatformFetchTarget,
} from "./hmr/listener.js";

export class RootInUse extends Error {
  constructor(readonly owner: { pid: number; port: number }) {
    super(`Another PenguinHarness server is already running on this data root (pid ${owner.pid}).`);
    this.name = "RootInUse";
  }
}

async function claimDataRoot(root: string, port: number): Promise<ServerLock> {
  const candidate: ServerLock = {
    pid: process.pid,
    port,
    startedAt: new Date().toISOString(),
  };
  const owner = await claimServerLock(root, candidate);
  if (owner !== null) throw new RootInUse(owner);
  return candidate;
}

/** Best-effort `::1` companion bind so `localhost` previews resolve alongside `127.0.0.1`. */
async function bindIpv6Companion(
  port: number,
  current: () => PlatformFetchTarget | undefined,
): Promise<Server | null> {
  const companion = listenForPlatform({ host: "::1", port }, current) as Server;
  const bound = await new Promise<boolean>((resolve) => {
    const onError = (err: NodeJS.ErrnoException) => {
      companion.off("listening", onListening);
      console.warn(
        `[server] IPv6 loopback listener unavailable (${err.code ?? err.message}); previews via localhost may not resolve.`,
      );
      resolve(false);
    };
    const onListening = () => {
      companion.off("error", onError);
      companion.on("error", (err: NodeJS.ErrnoException) => {
        console.warn(`[server] IPv6 loopback listener error (${err.code ?? err.message}).`);
      });
      resolve(true);
    };
    companion.once("error", onError);
    companion.once("listening", onListening);
  });
  return bound ? companion : null;
}

async function bindListenersAndLock(
  options: ListenAddress & { root: string },
  current: () => PlatformFetchTarget | undefined,
): Promise<{ port: number; listeners: Server[]; ownedLock: ServerLock }> {
  const { root, host } = options;
  const existing = await activeRootLock(root);
  if (existing) throw new RootInUse(existing);
  fs.mkdirSync(root, { recursive: true });

  const primary = listenForPlatform(options, current) as Server;
  await once(primary, "listening");
  const port = (primary.address() as AddressInfo).port;
  const listeners: Server[] = [primary];
  let ownedLock: ServerLock | null = null;
  try {
    ownedLock = await claimDataRoot(root, port);
    if (host === "127.0.0.1" || host === "localhost") {
      const companion = await bindIpv6Companion(port, current);
      if (companion !== null) listeners.push(companion);
    }
    return { port, listeners, ownedLock };
  } catch (error) {
    await Promise.all(listeners.map(closePlatformServer));
    if (ownedLock !== null) releaseServerLock(root, ownedLock);
    throw error;
  }
}

/**
 * Single-owner activation cleanup: disposes the L0-owned `HmrHost` once first (tearing down any
 * live platform instance before product dependencies close), then runs registered product
 * teardowns in reverse registration order.
 */
function createActivationDisposer<Api extends Park>(store: HmrHost<Api>) {
  const teardowns: Array<() => void | Promise<void>> = [];
  let disposed = false;

  return {
    add(fn: () => void | Promise<void>): void {
      teardowns.push(fn);
    },
    async dispose(): Promise<void> {
      if (disposed) return;
      disposed = true;
      let firstErr: unknown;
      try {
        store.dispose();
      } catch (err) {
        firstErr = err;
      }
      for (const runTeardown of teardowns.splice(0).reverse()) {
        try {
          await runTeardown();
        } catch (err) {
          firstErr ??= err;
        }
      }
      if (firstErr !== undefined) throw firstErr;
    },
  };
}

export async function startL0(options: ListenAddress & { root: string }) {
  const { root } = options;
  let app: PlatformFetchTarget | undefined;
  const bound = await bindListenersAndLock(options, () => app);
  const { port, listeners } = bound;
  let ownedLock: ServerLock | null = bound.ownedLock;

  let activeCleanup: (() => Promise<void>) | undefined;
  let activated = false;
  let activating: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;

  const assertOpen = () => {
    if (closing) throw new Error("L0 runtime closed during activation");
  };

  async function activate<Api extends Park>(
    packaged: PlatformBundle,
    replace: Replace<Api>,
    prepare: (
      host: HmrHost<Api>,
      control: Hmr<Api>,
      onDispose: (fn: () => void | Promise<void>) => void,
    ) => Promise<void | (() => void | Promise<void>)>,
    serve: () => PlatformFetchTarget,
  ): Promise<Hmr<Api>> {
    if (closing) throw new Error("L0 runtime is closing");
    if (activated || activating) throw new Error("Already activated or activating");

    const store = new HmrHost<Api>(root, packaged);
    const cleanup = createActivationDisposer(store);

    const run = (async () => {
      try {
        const control = await hmrMain(store, replace, async (hmr) => {
          assertOpen();
          const teardown = await prepare(store, hmr, cleanup.add);
          if (typeof teardown === "function") cleanup.add(teardown);
          assertOpen();
        });
        assertOpen();
        const target = serve();
        assertOpen();
        app = target;
        activeCleanup = cleanup.dispose;
        activated = true;
        return control;
      } catch (error) {
        app = undefined;
        await cleanup.dispose().catch(() => {});
        throw error;
      } finally {
        activating = undefined;
      }
    })();

    activating = run;
    return run;
  }

  async function shutdown(): Promise<void> {
    if (activating) await activating.catch(() => {});
    app = undefined;
    let cleanupErr: unknown;
    try {
      await Promise.all(listeners.map(closePlatformServer));
      const runCleanup = activeCleanup;
      activeCleanup = undefined;
      if (runCleanup !== undefined) await runCleanup();
    } catch (err) {
      cleanupErr = err;
    } finally {
      if (ownedLock !== null) {
        releaseServerLock(root, ownedLock);
        ownedLock = null;
      }
    }
    if (cleanupErr !== undefined) throw cleanupErr;
  }

  return {
    port,
    listeners: listeners as readonly Server[],
    activate,
    close: () => (closing ??= shutdown()),
  };
}

export type L0 = Awaited<ReturnType<typeof startL0>>;
