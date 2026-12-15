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

export async function startL0(options: ListenAddress & { root: string }) {
  const { root, host } = options;
  const existing = await activeRootLock(root);
  if (existing) throw new RootInUse(existing);
  fs.mkdirSync(root, { recursive: true });

  let app: PlatformFetchTarget | undefined;
  const current = () => app;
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
  } catch (error) {
    await Promise.all(listeners.map(closePlatformServer));
    if (ownedLock !== null) {
      releaseServerLock(root, ownedLock);
      ownedLock = null;
    }
    throw error;
  }

  let activeCleanup: (() => Promise<void>) | undefined;
  let activated = false;
  let activating: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;

  async function activate<Api extends Park>(
    packaged: PlatformBundle,
    replace: Replace<Api>,
    prepare: (
      host: HmrHost<Api>,
      control: Hmr<Api>,
    ) => Promise<void | (() => void | Promise<void>)>,
    serve: () => PlatformFetchTarget,
  ): Promise<Hmr<Api>> {
    if (closing) throw new Error("L0 runtime is closing");
    if (activated || activating) throw new Error("Already activated or activating");

    const store = new HmrHost<Api>(root, packaged);
    let teardown: (() => void | Promise<void>) | undefined;
    const disposeOnce = async (): Promise<void> => {
      let firstErr: unknown;
      try {
        store.dispose();
      } catch (err) {
        firstErr = err;
      }
      if (teardown !== undefined) {
        const runTeardown = teardown;
        teardown = undefined;
        try {
          await runTeardown();
        } catch (err) {
          firstErr ??= err;
        }
      }
      if (firstErr !== undefined) throw firstErr;
    };

    const run = (async () => {
      try {
        const control = await hmrMain(store, replace, async (hmr) => {
          if (closing) throw new Error("L0 runtime closed during activation");
          const cleanup = await prepare(store, hmr);
          if (typeof cleanup === "function") teardown = cleanup;
          if (closing) throw new Error("L0 runtime closed during activation");
        });
        if (closing) throw new Error("L0 runtime closed during activation");
        const target = serve();
        if (closing) throw new Error("L0 runtime closed during activation");
        app = target;
        activeCleanup = disposeOnce;
        activated = true;
        return control;
      } catch (error) {
        app = undefined;
        try {
          await disposeOnce();
        } catch {
          // Preserve the activation error while unwinding partial host/product resources.
        }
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
      if (activeCleanup !== undefined) {
        const runCleanup = activeCleanup;
        activeCleanup = undefined;
        await runCleanup();
      }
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
