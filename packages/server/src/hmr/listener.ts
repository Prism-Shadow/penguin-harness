/**
 * Physical HTTP listener binding and root-ownership lifecycle for the server process.
 *
 * Pure transport and ownership boundary (no HMR, business, or DB imports): claims exclusive
 * root ownership, binds the primary HTTP listener and best-effort `::1` loopback companion,
 * answers starting 503 / WebSocket 1013 until `serve(target)` installs an App, tracks upgraded
 * sockets, and tears down listeners -> optional teardown -> root ownership on `close()`.
 */
import { once } from "node:events";
import type { Server as HttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { serve as serveHttp, type HttpBindings } from "@hono/node-server";
import { acquireRootOwner, type ServerLock } from "../lock.js";
import { answerStartingUpgrades, startingResponse } from "./starting.js";

/**
 * How long one request may take to arrive whole — headers and body — before Node answers it
 * 408 and closes the connection. Node's default is five minutes, which a hot update cannot meet
 * over a slow link: the hub that installed this machine POSTs its whole build (100 MB and more)
 * to `/api/hmr/upgrade` through an ssh tunnel, and at a few hundred KB/s the body is still
 * arriving when the five minutes are up. Node keeps one such deadline per server, not per
 * route, so it is set for the server: two hours carries 200 MB over the 32 KB/s uplink the
 * machine transfers are sized for (install-server.ts). The headers keep Node's own, much
 * shorter deadline (`headersTimeout`), which is what turns away a client that never finishes
 * its request line.
 */
export const REQUEST_TIMEOUT_MS = 2 * 60 * 60_000;

export interface ListenAddress {
  readonly host: string;
  readonly port: number;
}

export interface PlatformFetchTarget {
  fetch(request: Request, env: HttpBindings): Response | Promise<Response>;
}

export class RootInUse extends Error {
  constructor(readonly owner: ServerLock | null) {
    super(
      owner !== null
        ? `Another PenguinHarness server is already running on this data root (pid ${owner.pid}).`
        : "Another PenguinHarness server is already running on this data root.",
    );
    this.name = "RootInUse";
  }
}

export interface BoundServer {
  readonly port: number;
  readonly tls: boolean;
  readonly listeners: readonly HttpServer[];
  serve(target: PlatformFetchTarget): void;
  close(teardown?: () => Promise<void>): Promise<void>;
}

/** Active upgraded sockets per listener (`server.closeAllConnections()` skips upgraded sockets). */
const upgradedSockets = new WeakMap<HttpServer, Set<Duplex>>();

function listenOnAddress(
  address: ListenAddress,
  current: () => PlatformFetchTarget | undefined,
  tlsOptions?: HttpsServerOptions,
): HttpServer {
  const server = serveHttp({
    // `env` carries the Node request: app.ts sets an event stream's idle timeout on its socket.
    fetch: (request, env) => current()?.fetch(request, env as HttpBindings) ?? startingResponse(),
    hostname: address.host,
    port: address.port,
    ...(tlsOptions !== undefined ? { createServer: createHttpsServer } : {}),
    serverOptions: {
      requestTimeout: REQUEST_TIMEOUT_MS,
      ...(tlsOptions ?? {}),
    },
  }) as unknown as HttpServer;
  const tracked = new Set<Duplex>();
  upgradedSockets.set(server, tracked);
  server.on("upgrade", (_req, socket) => {
    tracked.add(socket);
    socket.once("close", () => tracked.delete(socket));
  });
  answerStartingUpgrades(server, () => current() !== undefined);
  return server;
}

/** Closes a listener and destroys all HTTP keep-alive and upgraded WebSocket connections. */
async function closeListener(server: HttpServer): Promise<void> {
  const tracked = upgradedSockets.get(server);
  if (tracked !== undefined) {
    for (const socket of tracked) socket.destroy();
    tracked.clear();
  }
  if (!server.listening) return;
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

/** Best-effort `::1` companion bind so `localhost` previews resolve alongside `127.0.0.1`. */
async function bindIpv6Companion(
  port: number,
  current: () => PlatformFetchTarget | undefined,
  tlsOptions?: HttpsServerOptions,
): Promise<HttpServer | null> {
  const companion = listenOnAddress({ host: "::1", port }, current, tlsOptions);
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

export async function bindServer(
  options: ListenAddress & { root: string; tls?: HttpsServerOptions },
): Promise<BoundServer> {
  const claim = await acquireRootOwner(options.root);
  if (!claim.ok) throw new RootInUse(claim.existing);
  const { owner } = claim;

  let target: PlatformFetchTarget | undefined;
  const current = () => target;
  const listeners: HttpServer[] = [];
  let port: number;
  try {
    const primary = listenOnAddress(options, current, options.tls);
    await once(primary, "listening");
    listeners.push(primary);
    port = (primary.address() as AddressInfo).port;
    owner.publish({ pid: process.pid, port, startedAt: new Date().toISOString() });
    if (options.host === "127.0.0.1" || options.host === "localhost") {
      const companion = await bindIpv6Companion(port, current, options.tls);
      if (companion !== null) listeners.push(companion);
    }
  } catch (error) {
    await Promise.all(listeners.map(closeListener));
    owner.release();
    throw error;
  }

  let closing: Promise<void> | undefined;
  return {
    port,
    tls: options.tls !== undefined,
    listeners,
    serve(next: PlatformFetchTarget): void {
      target = next;
    },
    close(teardown?: () => Promise<void>): Promise<void> {
      return (closing ??= (async () => {
        target = undefined;
        let firstErr: unknown;
        try {
          await Promise.all(listeners.map(closeListener));
        } catch (err) {
          firstErr = err;
        }
        try {
          if (teardown !== undefined) await teardown();
        } catch (err) {
          firstErr ??= err;
        } finally {
          owner.release();
        }
        if (firstErr !== undefined) throw firstErr;
      })());
    },
  };
}
