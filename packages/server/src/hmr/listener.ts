/**
 * L0 HTTP listener transport factory shared by every server socket this process binds.
 *
 * Keeps binding purely at the transport layer: forwards each request to whatever App is
 * current at request time (preserving Node's `HttpBindings` env), answers the starting 503
 * and 1013 WebSocket close before an App exists, tracks upgraded sockets so shutdown tears
 * them down cleanly, and applies the shared request timeout.
 */
import type { Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { serve, type HttpBindings, type ServerType } from "@hono/node-server";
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

/** Active upgraded sockets per listener (`server.closeAllConnections()` skips upgraded sockets). */
const upgradedSockets = new WeakMap<HttpServer, Set<Duplex>>();

export function listenForPlatform(
  address: ListenAddress,
  current: () => PlatformFetchTarget | undefined,
  onListening?: (port: number) => void,
): ServerType {
  const server = serve(
    {
      // `env` carries the Node request: app.ts sets an event stream's idle timeout on its socket.
      fetch: (request, env) => current()?.fetch(request, env as HttpBindings) ?? startingResponse(),
      hostname: address.host,
      port: address.port,
      serverOptions: { requestTimeout: REQUEST_TIMEOUT_MS },
    },
    onListening ? (info) => onListening(info.port) : undefined,
  );
  const httpServer = server as unknown as HttpServer;
  const tracked = new Set<Duplex>();
  upgradedSockets.set(httpServer, tracked);
  httpServer.on("upgrade", (_req, socket) => {
    tracked.add(socket);
    socket.once("close", () => tracked.delete(socket));
  });
  answerStartingUpgrades(httpServer, () => current() !== undefined);
  return server;
}

/** Closes a listener and destroys all HTTP keep-alive and upgraded WebSocket connections. */
export async function closePlatformServer(server: HttpServer): Promise<void> {
  const tracked = upgradedSockets.get(server);
  if (tracked !== undefined) {
    for (const socket of tracked) {
      socket.destroy();
    }
    tracked.clear();
  }
  if (!server.listening) return;
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
