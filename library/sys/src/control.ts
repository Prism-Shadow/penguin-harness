/**
 * `/api/v1/sys/*` HTTP and WebSocket control plane (PRFC-0012 Exec Protocol + loopback TCP
 * forward + health/promote), packaged as a standard kernel module contributed to
 * `HttpModule.routes` and `HttpModule.upgrades`.
 *
 * Trust model:
 * - Pre-auth boundary (`SysControl.authorize`): rejects any `Origin` (403), enforces the
 *   fail-closed `Host` allowlist (403), and checks the closure-scoped Bearer token with
 *   `timingSafeEqual` (401). When `SysControl.active` is false (standard non-bootstrap boots),
 *   no routes are mounted and upgrades under `/api/v1/sys` are refused 404.
 * - Post-auth boundary: the authenticated control-plane client holds host `spawn` authority, so
 *   `WS /api/v1/sys/spawn` implements strict Kubernetes `v5.channel.k8s.io` (`child_process.spawn`
 *   with `shell: false`, lossless backpressure, `[255, 0]` stdin half-close, `metav1.Status` on
 *   channel 3, stateless RFC 6455 NAT Ping), and `WS /api/v1/sys/forward` is a raw loopback TCP
 *   byte tunnel (`createWebSocketStream` + `pipeline`).
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { STATUS_CODES } from "node:http";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import os from "node:os";
import { pipeline } from "node:stream";
import type { Duplex, Readable } from "node:stream";
import { Bind, Interface, Module, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Hono } from "hono";
import { createWebSocketStream, WebSocketServer } from "ws";
import type { RawData, WebSocket } from "ws";
import type { SysAuthHeaders, SysAuthResult } from "./bootstrap.js";

export const SYS_PREFIX = "/api/v1/sys";
export const SYS_HEALTH_PATH = `${SYS_PREFIX}/health`;
export const SYS_SPAWN_PATH = `${SYS_PREFIX}/spawn`;
export const SYS_FORWARD_PATH = `${SYS_PREFIX}/forward`;
export const SYS_PROMOTE_PATH = `${SYS_PREFIX}/promote`;

/** Kubernetes remotecommand WebSocket subprotocol (KEP-4006 / PRFC-0012). */
export const K8S_CHANNEL_V5_PROTOCOL = "v5.channel.k8s.io";
export const K8S_CHANNEL = {
  STDIN: 0,
  STDOUT: 1,
  STDERR: 2,
  ERR: 3,
  RESIZE: 4,
  CLOSE: 255,
} as const;

const WS_HIGH_WATER = 256 * 1024;
const WS_PING_INTERVAL_MS = 20_000;
const DISPOSE_KILL_GRACE_MS = 500;
const STRIPPED_ENV_KEYS = new Set(["PENGUIN_DESKTOP_TOKEN", "PENGUIN_SEED_ADMIN_PASSWORD"]);

/**
 * Runtime-owned sys-control capability provided to the module tree.
 *
 * Inactive when the process started without `--bootstrap-stdin`, so normal servers expose no
 * `/api/v1/sys/*` endpoints while keeping the module graph static.
 */
@Interface()
export abstract class SysControl {
  abstract readonly active: boolean;
  abstract readonly canPromote: boolean;
  abstract authorize(headers: SysAuthHeaders): SysAuthResult;
  abstract mode(): "bare" | "full";
  abstract promote(): Promise<void>;
}

/** Inactive default capability for processes booted without `--bootstrap-stdin`. */
export const INACTIVE_SYS_CONTROL: SysControl = {
  active: false,
  canPromote: false,
  authorize: () => ({ ok: false, status: 401, code: "unauthorized" }),
  mode: () => "full",
  promote: async () => {
    throw new Error("promote_unavailable");
  },
};

export interface SysUpgradeHandler {
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void;
}

export interface SysController {
  readonly routes: Hono;
  readonly upgrades: SysUpgradeHandler;
  dispose(opts?: { immediate?: boolean }): Promise<void>;
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

export function refuseSysUpgrade(socket: Duplex, status: number): void {
  const reason = STATUS_CODES[status] ?? "Error";
  socket.on("error", () => {});
  socket.once("finish", () => socket.destroy());
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
}

function buildChildEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !STRIPPED_ENV_KEYS.has(k)) env[k] = v;
  }
  return extra ? Object.assign(env, extra) : env;
}

function parseQueryBool(raw: string | null): boolean | null {
  if (raw === null) return false;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return null;
}

interface ParsedSpawnQuery {
  file: string;
  args: string[];
  stdin: boolean;
  stdout: boolean;
  stderr: boolean;
  cwd?: string;
  env?: Record<string, string>;
}

function parseSpawnQuery(url: URL): ParsedSpawnQuery | null {
  const command = url.searchParams.getAll("command");
  if (command.length === 0 || command[0] === "") return null;
  const stdin = parseQueryBool(url.searchParams.get("stdin"));
  const stdout = parseQueryBool(url.searchParams.get("stdout"));
  const stderr = parseQueryBool(url.searchParams.get("stderr"));
  const tty = parseQueryBool(url.searchParams.get("tty"));
  if (stdin === null || stdout === null || stderr === null || tty === null) return null;
  if (tty || (!stdin && !stdout && !stderr)) return null;
  const cwd = url.searchParams.get("cwd") || undefined;
  const envEntries = url.searchParams.getAll("env");
  let env: Record<string, string> | undefined;
  if (envEntries.length > 0) {
    env = {};
    for (const entry of envEntries) {
      const idx = entry.indexOf("=");
      if (idx <= 0) return null;
      env[entry.slice(0, idx)] = entry.slice(idx + 1);
    }
  }
  return { file: command[0]!, args: command.slice(1), stdin, stdout, stderr, cwd, env };
}

function sendK8sStatus(ws: WebSocket, status: Record<string, unknown>): void {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(Buffer.concat([Buffer.from([K8S_CHANNEL.ERR]), Buffer.from(JSON.stringify(status))]), {
    binary: true,
  });
}

function signalExitCode(signal: NodeJS.Signals | null): number {
  if (signal !== null) {
    const signum = (os.constants.signals as Record<string, number>)[signal];
    if (typeof signum === "number") return 128 + signum;
  }
  return 1;
}

/** Stateless RFC 6455 Ping for NAT traversal; Node `ws` auto-replies to peer Pings. */
function startNatPing(ws: WebSocket): () => void {
  const timer = setInterval(() => {
    if (ws.readyState === ws.OPEN && ws.bufferedAmount === 0)
      ws.ping(undefined, undefined, () => {});
  }, WS_PING_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

function pipeChildOutput(
  stream: Readable,
  ws: WebSocket,
  channel: number,
  resumeOutputs: () => void,
): void {
  const prefix = Buffer.from([channel]);
  stream.on("data", (chunk: Buffer | string) => {
    if (ws.readyState !== ws.OPEN) return;
    const raw = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (raw.byteLength === 0) return;
    ws.send(Buffer.concat([prefix, raw]), { binary: true }, resumeOutputs);
    if (ws.bufferedAmount > WS_HIGH_WATER) stream.pause();
  });
}

/** Builds the Hono route group (mounted at `/api/v1/sys`) and WebSocket upgrade handler. */
export function createSysController(control: SysControl): SysController {
  const activeChildren = new Set<ChildProcess>();
  const terminating = new WeakMap<ChildProcess, Promise<void>>();
  const activeSockets = new Set<net.Socket>();
  let disposed = false;

  const isProcessGroupAlive = (pgid: number): boolean => {
    try {
      process.kill(-pgid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === "EPERM";
    }
  };

  const terminateChild = (proc: ChildProcess, immediate = false): Promise<void> => {
    const pgid = process.platform !== "win32" && proc.pid !== undefined ? proc.pid : undefined;
    const childAlive = () => proc.exitCode === null && proc.signalCode === null;
    const anyAlive = () => childAlive() || (pgid !== undefined && isProcessGroupAlive(pgid));
    const signalTree = (sig: NodeJS.Signals): void => {
      if (pgid !== undefined) {
        try {
          process.kill(-pgid, sig);
          return;
        } catch {
          // Fall back to signaling the direct child if the group is already gone.
        }
      }
      if (childAlive()) proc.kill(sig);
    };
    if (immediate) {
      proc.stdin?.destroy();
      proc.stdout?.destroy();
      proc.stderr?.destroy();
      if (anyAlive()) {
        signalTree("SIGTERM");
        if (anyAlive()) signalTree("SIGKILL");
      }
      return Promise.resolve();
    }
    const existing = terminating.get(proc);
    if (existing !== undefined) return existing;
    proc.stdin?.destroy();
    const destroyOutputs = () => {
      proc.stdout?.destroy();
      proc.stderr?.destroy();
    };
    if (!anyAlive()) {
      destroyOutputs();
      return Promise.resolve();
    }
    // Drain outputs during SIGTERM grace so the child can exit cleanly without SIGPIPE.
    proc.stdout?.removeAllListeners("data");
    proc.stderr?.removeAllListeners("data");
    proc.stdout?.resume();
    proc.stderr?.resume();
    signalTree("SIGTERM");
    if (!anyAlive()) {
      destroyOutputs();
      return Promise.resolve();
    }
    const done = new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killer);
        clearInterval(poller);
        proc.off("exit", checkDone);
        proc.off("error", checkDone);
        destroyOutputs();
        resolve();
      };
      const checkDone = () => {
        if (!anyAlive()) finish();
      };
      const poller = setInterval(checkDone, 50);
      poller.unref();
      const killer = setTimeout(() => {
        if (anyAlive()) signalTree("SIGKILL");
        finish();
      }, DISPOSE_KILL_GRACE_MS);
      killer.unref();
      proc.on("exit", checkDone);
      proc.on("error", checkDone);
    });
    terminating.set(proc, done);
    return done;
  };

  const spawnWss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(K8S_CHANNEL_V5_PROTOCOL) ? K8S_CHANNEL_V5_PROTOCOL : false,
  });
  const forwardWss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

  function handleSpawn(ws: WebSocket, socket: Duplex, spec: ParsedSpawnQuery): void {
    let proc: ChildProcess | null = null;
    let closed = false;
    let stopPing: (() => void) | null = null;
    let detachSocketDrain: (() => void) | null = null;
    let clearStdinBackpressure: (() => void) | null = null;

    const reapChild = () => {
      if (proc === null) return;
      const target = proc;
      void terminateChild(target).finally(() => activeChildren.delete(target));
    };
    const cleanup = () => {
      stopPing?.();
      stopPing = null;
      detachSocketDrain?.();
      detachSocketDrain = null;
      clearStdinBackpressure?.();
      clearStdinBackpressure = null;
      socket.off("close", cleanup);
      socket.off("end", cleanup);
      if (closed) return;
      closed = true;
      reapChild();
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);
    socket.once("close", cleanup);
    socket.once("end", cleanup);

    if (disposed) {
      closed = true;
      ws.close(1001, "server_shutdown");
      return;
    }

    try {
      proc = spawn(spec.file, spec.args, {
        cwd: spec.cwd,
        env: buildChildEnv(spec.env),
        shell: false,
        detached: process.platform !== "win32",
        stdio: [
          spec.stdin ? "pipe" : "ignore",
          spec.stdout ? "pipe" : "ignore",
          spec.stderr ? "pipe" : "ignore",
        ],
      });
    } catch (err) {
      closed = true;
      sendK8sStatus(ws, {
        metadata: {},
        status: "Failure",
        message: err instanceof Error ? err.message : String(err),
      });
      ws.close(1000);
      return;
    }

    stopPing = startNatPing(ws);
    activeChildren.add(proc);
    proc.stdin?.on("error", () => {});

    const outputs: Readable[] = [];
    const resumeOutputs = () => {
      if (ws.bufferedAmount < WS_HIGH_WATER / 2) {
        for (const stream of outputs) {
          if (stream.isPaused()) stream.resume();
        }
      }
    };
    socket.on("drain", resumeOutputs);
    detachSocketDrain = () => socket.off("drain", resumeOutputs);
    if (spec.stdout && proc.stdout) {
      outputs.push(proc.stdout);
      pipeChildOutput(proc.stdout, ws, K8S_CHANNEL.STDOUT, resumeOutputs);
    }
    if (spec.stderr && proc.stderr) {
      outputs.push(proc.stderr);
      pipeChildOutput(proc.stderr, ws, K8S_CHANNEL.STDERR, resumeOutputs);
    }

    proc.on("error", (err) => {
      reapChild();
      if (closed || ws.readyState !== ws.OPEN) return;
      closed = true;
      sendK8sStatus(ws, { metadata: {}, status: "Failure", message: err.message });
      ws.close(1000);
    });

    // Node's `close` fires only after stdout/stderr have ended and the process exited.
    proc.once("close", (code, signal) => {
      if (!closed && ws.readyState === ws.OPEN) {
        closed = true;
        if (code === 0) {
          sendK8sStatus(ws, { metadata: {}, status: "Success" });
        } else {
          const exitCode = typeof code === "number" ? code : signalExitCode(signal);
          sendK8sStatus(
            ws,
            Number.isInteger(exitCode) && exitCode >= 1 && exitCode <= 255
              ? {
                  metadata: {},
                  status: "Failure",
                  message: `command terminated with non-zero exit code: ${exitCode}`,
                  reason: "NonZeroExitCode",
                  details: { causes: [{ reason: "ExitCode", message: String(exitCode) }] },
                }
              : {
                  metadata: {},
                  status: "Failure",
                  message: `command terminated with exit code: ${exitCode}`,
                },
          );
        }
        ws.close(1000);
      }
      reapChild();
    });

    ws.on("message", (data: RawData, isBinary: boolean) => {
      if (closed || !isBinary) return;
      const buf = rawToBuffer(data);
      if (buf.length === 0) return;
      if (buf[0] === K8S_CHANNEL.STDIN) {
        if (
          spec.stdin &&
          buf.length > 1 &&
          proc!.stdin &&
          !proc!.stdin.destroyed &&
          !proc!.stdin.writableEnded
        ) {
          if (!proc!.stdin.write(buf.subarray(1)) && clearStdinBackpressure === null) {
            ws.pause();
            const stdin = proc!.stdin;
            const resumeWs = () => {
              clearTimeout(bpTimer);
              stdin.off("drain", resumeWs);
              stdin.off("close", resumeWs);
              stdin.off("error", resumeWs);
              clearStdinBackpressure = null;
              if (!closed && ws.readyState === ws.OPEN) ws.resume();
            };
            const bpTimer = setTimeout(() => {
              resumeWs();
              if (!closed) {
                ws.close(1011, "stdin_backpressure");
                cleanup();
              }
            }, 30_000);
            bpTimer.unref();
            clearStdinBackpressure = () => {
              clearTimeout(bpTimer);
              stdin.off("drain", resumeWs);
              stdin.off("close", resumeWs);
              stdin.off("error", resumeWs);
            };
            stdin.once("drain", resumeWs);
            stdin.once("close", resumeWs);
            stdin.once("error", resumeWs);
          }
        }
      } else if (buf[0] === K8S_CHANNEL.CLOSE) {
        if (buf.length !== 2) {
          ws.close(1002, "invalid_close_frame");
          return;
        }
        if (buf[1] === K8S_CHANNEL.STDIN && spec.stdin) proc!.stdin?.end();
      }
    });
  }

  function handleForward(ws: WebSocket, url: URL): void {
    const stopPing = startNatPing(ws);
    ws.on("error", () => {});
    ws.once("close", stopPing);
    if (disposed) return void ws.close(1001, "server_shutdown");
    const port = Number(url.searchParams.get("port"));
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return void ws.close(1008, "invalid_port");
    }
    const sock = net.connect({ host: "127.0.0.1", port });
    activeSockets.add(sock);
    sock.once("close", () => activeSockets.delete(sock));
    ws.once("close", () => sock.destroy());
    const stream = createWebSocketStream(ws);
    pipeline(stream, sock, () => {});
    pipeline(sock, stream, () => {});
  }

  const routes = new Hono();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (disposed) return c.json({ error: "server_shutting_down" }, 503);
    const check = control.authorize({
      origin: c.req.header("origin"),
      host: c.req.header("host"),
      authorization: c.req.header("authorization"),
    });
    if (!check.ok) return c.json({ error: check.code }, check.status);
    await next();
  });
  routes.get("/health", (c) =>
    c.json({
      ok: true,
      mode: control.mode(),
      node: process.version,
      openssl: process.versions.openssl,
    }),
  );
  routes.post("/promote", async (c) => {
    if (!control.canPromote) return c.json({ error: "promote_unavailable" }, 501);
    try {
      await control.promote();
      return c.json({ ok: true, mode: "full" });
    } catch (err) {
      return c.json(
        { error: "promote_failed", message: err instanceof Error ? err.message : String(err) },
        500,
      );
    }
  });
  routes.all("*", (c) => c.json({ error: "not_found" }, 404));

  const upgrades: SysUpgradeHandler = {
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
      let url: URL;
      try {
        url = new URL(req.url ?? "/", "https://localhost");
      } catch {
        refuseSysUpgrade(socket, 400);
        return;
      }
      if (disposed) return void refuseSysUpgrade(socket, 503);
      const check = control.authorize({
        origin: req.headers.origin,
        host: req.headers.host,
        authorization: req.headers.authorization,
      });
      if (!check.ok) return void refuseSysUpgrade(socket, check.status);
      if (url.pathname === SYS_SPAWN_PATH) {
        const offered = (req.headers["sec-websocket-protocol"] ?? "")
          .split(",")
          .some((p) => p.trim() === K8S_CHANNEL_V5_PROTOCOL);
        const spec = offered ? parseSpawnQuery(url) : null;
        if (spec === null) return void refuseSysUpgrade(socket, 400);
        spawnWss.handleUpgrade(req, socket, head, (ws) => handleSpawn(ws, socket, spec));
        return;
      }
      if (url.pathname === SYS_FORWARD_PATH) {
        forwardWss.handleUpgrade(req, socket, head, (ws) => handleForward(ws, url));
        return;
      }
      refuseSysUpgrade(socket, 404);
    },
  };

  return {
    routes,
    upgrades,
    async dispose(opts?: { immediate?: boolean }): Promise<void> {
      disposed = true;
      for (const sock of activeSockets) sock.destroy();
      activeSockets.clear();
      for (const ws of [...spawnWss.clients, ...forwardWss.clients]) {
        ws.close(1001, "server_shutdown");
      }
      spawnWss.close();
      forwardWss.close();
      const immediate = opts?.immediate === true;
      await Promise.all([...activeChildren].map((proc) => terminateChild(proc, immediate)));
    },
  };
}

/**
 * Kernel module contributing `/api/v1/sys/*` HTTP control routes and WebSocket upgrades
 * (`WS /api/v1/sys/spawn`, `WS /api/v1/sys/forward`) through `HttpModule.routes` and
 * `HttpModule.upgrades`.
 */
@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "SysControlModule.routes",
        prefix: "/api/v1/sys",
        auth: "none",
        order: 5,
        origin: "own",
      },
    ],
    "HttpModule.upgrades": [
      {
        id: "SysControlModule.upgrades",
        prefix: "/api/v1/sys",
        auth: "none",
      },
    ],
  },
})
export class SysControlModule {
  @Use() private readonly sys!: SysControl;
  @Bind("SysControlModule.routes") routes!: Hono;
  @Bind("SysControlModule.upgrades") upgrades!: SysUpgradeHandler;

  setup({ effect }: ClassCtx) {
    if (!this.sys.active) {
      this.routes = new Hono();
      this.upgrades = {
        upgrade(_req, socket) {
          refuseSysUpgrade(socket, 404);
        },
      };
      return;
    }
    const controller = createSysController(this.sys);
    this.routes = controller.routes;
    this.upgrades = controller.upgrades;
    effect(() => {
      void controller.dispose({ immediate: true });
    });
  }
}
