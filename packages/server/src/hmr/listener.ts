/**
 * Physical HTTP listener binding and root-ownership lifecycle for the server process.
 *
 * Pure transport and ownership boundary (no HMR, business, or DB imports): claims exclusive
 * root ownership, binds the primary HTTP listener and best-effort `::1` loopback companion,
 * answers starting 503 / WebSocket 1013 until `serve(target)` installs an App, tracks upgraded
 * sockets, and tears down listeners -> optional teardown -> root ownership on `close()`.
 */
import { once } from "node:events";
import { STATUS_CODES } from "node:http";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { serve as serveHttp, type HttpBindings } from "@hono/node-server";
import type { SysAuthorizer } from "@prismshadow/penguin-library-sys/bootstrap";
import { acquireRootOwner, type ServerLock } from "../lock.js";
import { answerStartingUpgrades, startingResponse } from "./starting.js";

/** Dedicated transport pre-auth header (kept separate from app `Authorization` / cookies). */
const BOOTSTRAP_HEADER = "x-penguin-bootstrap";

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

/** Active raw/upgraded sockets per listener (`server.closeAllConnections()` skips upgraded and mid-TLS-handshake sockets). */
const openSockets = new WeakMap<HttpServer, Set<Duplex>>();

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function refuseUpgrade(socket: Duplex, status: number): void {
  const reason = STATUS_CODES[status] ?? "Error";
  socket.on("error", () => {});
  socket.once("finish", () => socket.destroy());
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
}

function listenOnAddress(
  address: ListenAddress,
  current: () => PlatformFetchTarget | undefined,
  tlsOptions?: HttpsServerOptions,
  authorize?: SysAuthorizer,
  fastUi?: (request: Request) => Promise<Response | null>,
  waitForTarget?: (signal: AbortSignal) => Promise<PlatformFetchTarget | undefined>,
): HttpServer {
  const server = serveHttp({
    // `env` carries the Node request: app.ts sets an event stream's idle timeout on its socket.
    fetch: async (request, env) => {
      if (authorize !== undefined) {
        const check = authorize({
          origin: request.headers.get("origin"),
          host: request.headers.get("host"),
          bootstrapToken: request.headers.get(BOOTSTRAP_HEADER),
        });
        if (!check.ok) {
          return new Response(JSON.stringify({ error: check.code }), {
            status: check.status,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }
        delete (env as HttpBindings).incoming.headers[BOOTSTRAP_HEADER];
        request.headers.delete(BOOTSTRAP_HEADER);
      }
      const live = current();
      if (live !== undefined) return live.fetch(request, env as HttpBindings);
      if (fastUi !== undefined) {
        const early = await fastUi(request);
        if (early !== null) return early;
      }
      if (waitForTarget !== undefined) {
        const ready = await waitForTarget(request.signal);
        if (ready !== undefined) return ready.fetch(request, env as HttpBindings);
      }
      return startingResponse();
    },
    hostname: address.host,
    port: address.port,
    ...(tlsOptions !== undefined ? { createServer: createHttpsServer } : {}),
    serverOptions: {
      requestTimeout: REQUEST_TIMEOUT_MS,
      ...(tlsOptions ?? {}),
    },
  }) as unknown as HttpServer;
  if (authorize !== undefined) {
    const rawEmit = server.emit.bind(server) as (
      event: string | symbol,
      ...args: unknown[]
    ) => boolean;
    server.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (event === "upgrade") {
        const [req, socket] = args as [IncomingMessage, Duplex];
        const check = authorize({
          origin: singleHeader(req.headers.origin),
          host: singleHeader(req.headers.host),
          bootstrapToken: singleHeader(req.headers[BOOTSTRAP_HEADER]),
        });
        if (!check.ok) {
          refuseUpgrade(socket, check.status);
          return true;
        }
        delete req.headers[BOOTSTRAP_HEADER];
      }
      return rawEmit(event, ...args);
    }) as typeof server.emit;
  }
  const tracked = new Set<Duplex>();
  openSockets.set(server, tracked);
  const trackSocket = (socket: Duplex) => {
    tracked.add(socket);
    socket.once("close", () => tracked.delete(socket));
  };
  server.on("connection", trackSocket);
  server.on("upgrade", (_req, socket) => trackSocket(socket));
  answerStartingUpgrades(server, () => current() !== undefined);
  return server;
}

/** Closes a listener and destroys all keep-alive, mid-TLS-handshake, and upgraded connections. */
async function closeListener(server: HttpServer): Promise<void> {
  const tracked = openSockets.get(server);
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
  authorize?: SysAuthorizer,
  fastUi?: (request: Request) => Promise<Response | null>,
  waitForTarget?: (signal: AbortSignal) => Promise<PlatformFetchTarget | undefined>,
): Promise<HttpServer | null> {
  const companion = listenOnAddress(
    { host: "::1", port },
    current,
    tlsOptions,
    authorize,
    fastUi,
    waitForTarget,
  );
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
  options: ListenAddress & {
    root: string;
    tls?: HttpsServerOptions;
    authorize?: SysAuthorizer;
    fastUi?: (request: Request) => Promise<Response | null>;
    /**
     * Maximum milliseconds to queue non-static HTTP requests while the platform boots before
     * falling back to `503 penguin-server is starting`. Disabled (`0`) when omitted.
     */
    holdDuringBootMs?: number;
  },
): Promise<BoundServer> {
  const claim = await acquireRootOwner(options.root);
  if (!claim.ok) throw new RootInUse(claim.existing);
  const { owner } = claim;

  let target: PlatformFetchTarget | undefined;
  let closed = false;
  let settleWaiters: ((next: PlatformFetchTarget | undefined) => void) | undefined;
  const readyPromise = new Promise<PlatformFetchTarget | undefined>((resolve) => {
    settleWaiters = resolve;
  });
  const current = () => target;
  const holdMs = options.holdDuringBootMs ?? 0;
  const waitForTarget =
    holdMs > 0
      ? (signal: AbortSignal): Promise<PlatformFetchTarget | undefined> => {
          if (target !== undefined) return Promise.resolve(target);
          if (closed || signal.aborted) return Promise.resolve(undefined);
          return new Promise<PlatformFetchTarget | undefined>((resolve) => {
            let done = false;
            const finish = (value: PlatformFetchTarget | undefined) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              signal.removeEventListener("abort", onAbort);
              resolve(value);
            };
            const onAbort = () => finish(undefined);
            const timer = setTimeout(() => finish(undefined), holdMs);
            timer.unref?.();
            signal.addEventListener("abort", onAbort, { once: true });
            void readyPromise.then((next) => finish(next));
          });
        }
      : undefined;

  const listeners: HttpServer[] = [];
  let port: number;
  try {
    const primary = listenOnAddress(
      options,
      current,
      options.tls,
      options.authorize,
      options.fastUi,
      waitForTarget,
    );
    await once(primary, "listening");
    listeners.push(primary);
    port = (primary.address() as AddressInfo).port;
    owner.publish({ pid: process.pid, port, startedAt: new Date().toISOString() });
    if (options.host === "127.0.0.1" || options.host === "localhost") {
      const companion = await bindIpv6Companion(
        port,
        current,
        options.tls,
        options.authorize,
        options.fastUi,
        waitForTarget,
      );
      if (companion !== null) listeners.push(companion);
    }
  } catch (error) {
    closed = true;
    settleWaiters?.(undefined);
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
      settleWaiters?.(next);
    },
    close(teardown?: () => Promise<void>): Promise<void> {
      return (closing ??= (async () => {
        closed = true;
        settleWaiters?.(undefined);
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
