/**
 * Minimal TLS 1.3 bootstrap and Sys-over-HTTP/WS control surface (`/api/v1/sys/*`),
 * wired directly into `packages/server/src/index.ts` (`PenguinServer`).
 *
 * Trust model:
 * - Pre-auth boundary (strict): pure TCP TLS 1.3 with PQ KEX (`SecP384r1MLKEM1024:MLKEM1024:MLKEM768`)
 *   and `TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256`, positive leaf allowlist
 *   (`ECDSA P-384` or `ML-DSA-65`), >= 256-bit Bearer token from one-shot `stdin` retained in
 *   closure only, hard-reject any `Origin` header (403), fail-closed `Host` allowlist (defaults
 *   to loopback, 403), `timingSafeEqual` Bearer check (401).
 * - Post-auth boundary: the sole authenticated control-plane client already holds host `spawn`
 *   authority, so post-auth endpoints avoid arbitrary rate/size caps and rely on standard Node/ws
 *   streams (`createWebSocketStream` + `pipeline`) and `child_process` lifecycle events.
 *   `WS /api/v1/sys/forward` is a pure raw TCP byte tunnel (no in-band text control frames).
 * - Bare HMR push binds directly to `probeEndpoint` and `blobEndpoint` (never `upgradeEndpoint`).
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { STATUS_CODES } from "node:http";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import net from "node:net";
import os from "node:os";
import { pipeline } from "node:stream";
import type { Duplex } from "node:stream";
import tls from "node:tls";
import { Hono } from "hono";
import { HMR_BLOBS_PATH, HMR_PROBE_PATH } from "@prismshadow/penguin-hmr";
import { createWebSocketStream, WebSocketServer } from "ws";
import type { RawData, WebSocket } from "ws";

export const SYS_PREFIX = "/api/v1/sys";
export const SYS_HEALTH_PATH = `${SYS_PREFIX}/health`;
export const SYS_SPAWN_PATH = `${SYS_PREFIX}/spawn`;
export const SYS_FORWARD_PATH = `${SYS_PREFIX}/forward`;
export const SYS_PROMOTE_PATH = `${SYS_PREFIX}/promote`;

export const SYS_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
export const SYS_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";

/** Kubernetes remotecommand WebSocket subprotocol (KEP-4006). */
export const K8S_CHANNEL_V5_PROTOCOL = "v5.channel.k8s.io";
export const K8S_CHANNEL = {
  STDIN: 0,
  STDOUT: 1,
  STDERR: 2,
  ERR: 3,
  RESIZE: 4,
  CLOSE: 255,
} as const;

const MAX_BOOTSTRAP_BYTES = 256 * 1024;
const WS_HIGH_WATER = 256 * 1024;
const WS_PING_INTERVAL_MS = 20_000;
const WS_MAX_STALLED_TICKS = 3;
const DISPOSE_KILL_GRACE_MS = 500;
const DEFAULT_ALLOWED_HOSTS = ["127.0.0.1", "localhost", "[::1]"] as const;
const STRIPPED_ENV_KEYS = new Set(["PENGUIN_DESKTOP_TOKEN", "PENGUIN_SEED_ADMIN_PASSWORD"]);

export interface SysBootstrapConfig {
  keyPem: string;
  certPem: string;
  token: string;
  allowedHosts?: string[];
}

export interface SysSurfaceDeps {
  /** Direct bare-mode HMR probe handler (`POST /api/hmr/assets/probe`). */
  hmrProbe?: (request: Request) => Promise<Response>;
  /** Direct bare-mode HMR blob handler (`PUT /api/hmr/blobs/:sha`). */
  hmrBlob?: (request: Request) => Promise<Response>;
  /** Promotes the running single-port `PenguinServer` from bare mode to Full Mode in-place. */
  promote?: () => Promise<void>;
  /** True once the full platform App is live on the same port. */
  isPromoted?: () => boolean;
}

export interface SysSurface {
  fetch(request: Request): Promise<Response>;
  attachUpgrade(server: HttpServer): void;
  dispose(): Promise<void>;
}

export function isSysPath(pathname: string): boolean {
  return pathname === SYS_PREFIX || pathname.startsWith(`${SYS_PREFIX}/`);
}

export function isSysRequest(url: string): boolean {
  try {
    return isSysPath(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** Node `https.createServer` options enforcing TLS 1.3 + PQ KEX (`SYS_TLS_GROUPS`) + `SYS_TLS_CIPHERS`. */
export function sysHttpsServerOptions(bootstrap: SysBootstrapConfig): HttpsServerOptions {
  return {
    key: bootstrap.keyPem,
    cert: bootstrap.certPem,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    ecdhCurve: SYS_TLS_GROUPS,
    ciphers: SYS_TLS_CIPHERS,
  };
}

function parseAuthority(raw: string): { host: string; hostname: string; hasPort: boolean } | null {
  const trimmed = raw.trim();
  if (trimmed === "" || /[\s/@\\?#]/.test(trimmed)) return null;
  const hasPort = trimmed.startsWith("[") ? trimmed.includes("]:") : trimmed.includes(":");
  try {
    const url = new URL(`https://${trimmed}`);
    if (url.username !== "" || url.password !== "" || url.pathname !== "/") return null;
    const hostname = url.hostname.toLowerCase();
    const port = url.port || (hasPort ? "443" : "");
    return { host: port ? `${hostname}:${port}` : hostname, hostname, hasPort };
  } catch {
    return null;
  }
}

function normalizeAllowedHosts(raw: unknown): string[] {
  if (raw === undefined) return [...DEFAULT_ALLOWED_HOSTS];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Bootstrap allowedHosts must be a non-empty array of valid authorities");
  }
  return raw.map((entry) => {
    const parsed = typeof entry === "string" ? parseAuthority(entry) : null;
    if (parsed === null) throw new Error("Bootstrap allowedHosts contains invalid authority");
    return parsed.host;
  });
}

/** Validates token, allowlists P-384 / ML-DSA-65 leaf cert, and checks OpenSSL secure context. */
export function validateSysBootstrap(config: Partial<SysBootstrapConfig>): SysBootstrapConfig {
  if (typeof config.keyPem !== "string" || typeof config.certPem !== "string") {
    throw new Error("Bootstrap requires PEM keyPem and certPem");
  }
  if (typeof config.token !== "string" || !/^[\x21-\x7e]{32,}$/.test(config.token)) {
    throw new Error("Bootstrap token must be printable ASCII (no whitespace), at least 32 chars");
  }
  const x509 = new crypto.X509Certificate(config.certPem);
  const keyType = x509.publicKey.asymmetricKeyType;
  const curve = x509.publicKey.asymmetricKeyDetails?.namedCurve?.toLowerCase();
  const isP384 = keyType === "ec" && (curve === "secp384r1" || curve === "p-384");
  const isMlDsa65 = (keyType as string | undefined)?.toLowerCase() === "ml-dsa-65";
  if (!isP384 && !isMlDsa65) {
    throw new Error(
      `Bootstrap requires an ECDSA P-384 or ML-DSA-65 certificate (got ${keyType ?? "unknown"}${curve ? `/${curve}` : ""})`,
    );
  }
  const normalized: SysBootstrapConfig = {
    keyPem: config.keyPem,
    certPem: config.certPem,
    token: config.token,
    allowedHosts: normalizeAllowedHosts(config.allowedHosts),
  };
  tls.createSecureContext(sysHttpsServerOptions(normalized));
  return normalized;
}

/** Reads one-shot `{ keyPem, certPem, token, allowedHosts? }` JSON from `stdin`. */
export async function readSysBootstrapStdin(
  stream: NodeJS.ReadableStream = process.stdin,
): Promise<SysBootstrapConfig> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_BOOTSTRAP_BYTES) {
      throw new Error("Bootstrap stdin payload exceeds 256 KiB limit");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw === "") throw new Error("--bootstrap-stdin set but stdin was empty");
  return validateSysBootstrap(JSON.parse(raw) as Partial<SysBootstrapConfig>);
}

function timingEqualStrings(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function refuseUpgrade(socket: Duplex, status: number): void {
  const reason = STATUS_CODES[status] ?? "Error";
  socket.on("error", () => {});
  socket.once("finish", () => socket.destroy());
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
}

function buildChildEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || STRIPPED_ENV_KEYS.has(k)) continue;
    env[k] = v;
  }
  if (extra !== undefined && typeof extra === "object" && !Array.isArray(extra)) {
    for (const [k, v] of Object.entries(extra)) {
      if (typeof v === "string") env[k] = v;
    }
  }
  return env;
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

function offersSubprotocol(req: IncomingMessage, expected: string): boolean {
  const raw = req.headers["sec-websocket-protocol"];
  if (typeof raw !== "string") return false;
  return raw
    .split(",")
    .map((part) => part.trim())
    .includes(expected);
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

function attachWsKeepalive(ws: WebSocket): { stop: () => void; noteProgress: () => void } {
  let awaitingPong = false;
  let progress = 0;
  let lastProgress = -1;
  let stalledTicks = 0;
  const noteProgress = () => {
    progress += 1;
    awaitingPong = false;
    stalledTicks = 0;
  };
  ws.on("pong", noteProgress);
  ws.on("message", noteProgress);
  const timer = setInterval(() => {
    if (ws.readyState !== ws.OPEN) return;
    // While backpressured (paused reads or queued outbound frames), allow active transfers to
    // proceed, but terminate sockets that make zero progress for WS_MAX_STALLED_TICKS intervals.
    if (ws.isPaused || ws.bufferedAmount > 0) {
      awaitingPong = false;
      if (progress !== lastProgress) {
        lastProgress = progress;
        stalledTicks = 0;
        return;
      }
      stalledTicks += 1;
      if (stalledTicks > WS_MAX_STALLED_TICKS) ws.terminate();
      return;
    }
    stalledTicks = 0;
    lastProgress = progress;
    if (awaitingPong) {
      ws.terminate();
      return;
    }
    awaitingPong = true;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }, WS_PING_INTERVAL_MS);
  timer.unref();
  return { stop: () => clearInterval(timer), noteProgress };
}

type ChildOutputStream = NodeJS.ReadableStream & {
  pause(): unknown;
  resume(): unknown;
  isPaused(): boolean;
  destroy(): unknown;
};

function pipeChildOutput(
  stream: ChildOutputStream,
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

/** Creates the minimal Sys HTTP + WebSocket surface under `/api/v1/sys/*`. */
export function createSysSurface(
  bootstrap: SysBootstrapConfig,
  deps: SysSurfaceDeps = {},
): SysSurface {
  const token = bootstrap.token;
  const allowedHosts = new Set(normalizeAllowedHosts(bootstrap.allowedHosts));
  const activeChildren = new Set<ChildProcess>();
  const signaledChildren = new WeakSet<ChildProcess>();
  const activeSockets = new Set<net.Socket>();
  const isPromoted = deps.isPromoted ?? (() => false);
  let disposed = false;

  const terminateChild = (proc: ChildProcess): void => {
    proc.stdin?.destroy();
    const destroyOutputs = () => {
      proc.stdout?.destroy();
      proc.stderr?.destroy();
    };
    if (proc.exitCode !== null || proc.signalCode !== null) {
      destroyOutputs();
      return;
    }
    if (signaledChildren.has(proc)) return;
    signaledChildren.add(proc);
    // Drain and discard outputs during the SIGTERM grace window to avoid premature SIGPIPE.
    proc.stdout?.removeAllListeners("data");
    proc.stderr?.removeAllListeners("data");
    proc.stdout?.resume();
    proc.stderr?.resume();
    proc.kill("SIGTERM");
    const killer = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
      destroyOutputs();
    }, DISPOSE_KILL_GRACE_MS);
    killer.unref();
    const onDone = () => {
      clearTimeout(killer);
      destroyOutputs();
    };
    proc.once("exit", onDone);
    proc.once("error", onDone);
  };

  function authorize(headers: {
    origin: string | null | undefined;
    host: string | null | undefined;
    authorization: string | null | undefined;
  }): { ok: true } | { ok: false; status: 401 | 403; code: string } {
    if (headers.origin !== null && headers.origin !== undefined) {
      return { ok: false, status: 403, code: "origin_forbidden" };
    }
    const authority = parseAuthority(headers.host ?? "");
    const allowed =
      authority !== null &&
      (allowedHosts.has(authority.host) ||
        allowedHosts.has(authority.hostname) ||
        (!authority.hasPort && allowedHosts.has(`${authority.hostname}:443`)));
    if (!allowed) {
      return { ok: false, status: 403, code: "host_forbidden" };
    }
    const auth = headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !timingEqualStrings(auth.slice(7), token)) {
      return { ok: false, status: 401, code: "unauthorized" };
    }
    return { ok: true };
  }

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
    let keepalive: { stop: () => void; noteProgress: () => void } | null = null;
    let detachSocketDrain: (() => void) | null = null;

    const cleanup = () => {
      keepalive?.stop();
      keepalive = null;
      detachSocketDrain?.();
      detachSocketDrain = null;
      if (closed) return;
      closed = true;
      if (proc !== null) terminateChild(proc);
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);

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

    keepalive = attachWsKeepalive(ws);
    activeChildren.add(proc);
    proc.once("exit", () => activeChildren.delete(proc!));

    let stdinPausedWs = false;
    const resumeWs = () => {
      if (!stdinPausedWs) return;
      stdinPausedWs = false;
      keepalive?.noteProgress();
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CLOSING) ws.resume();
    };
    proc.stdin?.on("drain", resumeWs);
    proc.stdin?.on("close", resumeWs);
    proc.stdin?.on("error", resumeWs);

    const outputs: ChildOutputStream[] = [];
    const resumeOutputs = () => {
      keepalive?.noteProgress();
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
      if (proc!.pid === undefined) activeChildren.delete(proc!);
      if (closed || ws.readyState !== ws.OPEN) return;
      closed = true;
      sendK8sStatus(ws, { metadata: {}, status: "Failure", message: err.message });
      resumeWs();
      ws.close(1000);
    });

    // Node's `close` fires only after stdout/stderr have ended and the process exited.
    proc.once("close", (code, signal) => {
      activeChildren.delete(proc!);
      if (closed || ws.readyState !== ws.OPEN) return;
      closed = true;
      if (code === 0) {
        sendK8sStatus(ws, { metadata: {}, status: "Success" });
      } else {
        const exitCode = typeof code === "number" ? code : signalExitCode(signal);
        if (Number.isInteger(exitCode) && exitCode >= 1 && exitCode <= 255) {
          sendK8sStatus(ws, {
            metadata: {},
            status: "Failure",
            message: `command terminated with non-zero exit code: ${exitCode}`,
            reason: "NonZeroExitCode",
            details: { causes: [{ reason: "ExitCode", message: String(exitCode) }] },
          });
        } else {
          sendK8sStatus(ws, {
            metadata: {},
            status: "Failure",
            message: `command terminated with exit code: ${exitCode}`,
          });
        }
      }
      resumeWs();
      ws.close(1000);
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
          if (!proc!.stdin.write(buf.subarray(1))) {
            stdinPausedWs = true;
            ws.pause();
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

  function handleForward(ws: WebSocket, socket: Duplex, url: URL): void {
    const keepalive = attachWsKeepalive(ws);
    socket.on("drain", keepalive.noteProgress);
    ws.on("error", () => {});
    ws.once("close", () => {
      keepalive.stop();
      socket.off("drain", keepalive.noteProgress);
    });
    if (disposed) return void ws.close(1001, "server_shutdown");
    const port = Number(url.searchParams.get("port"));
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return void ws.close(1008, "invalid_port");
    }
    const sock = net.connect({ host: "127.0.0.1", port });
    activeSockets.add(sock);
    sock.once("close", () => activeSockets.delete(sock));
    sock.on("drain", keepalive.noteProgress);
    ws.once("close", () => sock.destroy());
    const stream = createWebSocketStream(ws);
    pipeline(stream, sock, () => {});
    pipeline(sock, stream, () => {});
  }

  const app = new Hono();
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (disposed) return c.json({ error: "server_shutting_down" }, 503);
    const check = authorize({
      origin: c.req.header("origin"),
      host: c.req.header("host"),
      authorization: c.req.header("authorization"),
    });
    if (!check.ok) return c.json({ error: check.code }, check.status);
    await next();
  });
  app.get(SYS_HEALTH_PATH, (c) =>
    c.json({
      ok: true,
      mode: isPromoted() ? "full" : "bare",
      node: process.version,
      openssl: process.versions.openssl,
    }),
  );
  app.post(SYS_PROMOTE_PATH, async (c) => {
    if (deps.promote === undefined) return c.json({ error: "promote_unavailable" }, 501);
    try {
      await deps.promote();
      return c.json({ ok: true, mode: "full" });
    } catch (err) {
      return c.json(
        { error: "promote_failed", message: err instanceof Error ? err.message : String(err) },
        500,
      );
    }
  });
  app.post(HMR_PROBE_PATH, (c) =>
    isPromoted() || deps.hmrProbe === undefined
      ? c.json({ error: "not_found" }, 404)
      : deps.hmrProbe(c.req.raw),
  );
  app.put(`${HMR_BLOBS_PATH}/:sha`, (c) =>
    isPromoted() || deps.hmrBlob === undefined
      ? c.json({ error: "not_found" }, 404)
      : deps.hmrBlob(c.req.raw),
  );
  app.notFound((c) => c.json({ error: "not_found" }, 404));

  return {
    fetch: (request: Request) => Promise.resolve(app.fetch(request)),
    attachUpgrade(server: HttpServer): void {
      server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        let url: URL;
        try {
          url = new URL(req.url ?? "/", "https://localhost");
        } catch {
          if (!isPromoted()) refuseUpgrade(socket, 400);
          return;
        }
        if (!isSysPath(url.pathname)) {
          if (!isPromoted()) refuseUpgrade(socket, 404);
          return;
        }
        if (disposed) return void refuseUpgrade(socket, 503);
        const check = authorize({
          origin: req.headers.origin,
          host: req.headers.host,
          authorization: req.headers.authorization,
        });
        if (!check.ok) return void refuseUpgrade(socket, check.status);
        if (url.pathname === SYS_SPAWN_PATH) {
          if (!offersSubprotocol(req, K8S_CHANNEL_V5_PROTOCOL)) {
            return void refuseUpgrade(socket, 400);
          }
          const spec = parseSpawnQuery(url);
          if (spec === null) return void refuseUpgrade(socket, 400);
          spawnWss.handleUpgrade(req, socket, head, (ws) => handleSpawn(ws, socket, spec));
          return;
        }
        if (url.pathname === SYS_FORWARD_PATH) {
          forwardWss.handleUpgrade(req, socket, head, (ws) => handleForward(ws, socket, url));
          return;
        }
        refuseUpgrade(socket, 404);
      });
    },
    async dispose(): Promise<void> {
      disposed = true;
      for (const sock of activeSockets) sock.destroy();
      activeSockets.clear();
      for (const ws of [...spawnWss.clients, ...forwardWss.clients]) {
        ws.close(1001, "server_shutdown");
      }
      spawnWss.close();
      forwardWss.close();

      const live = [...activeChildren].filter(
        (proc) => proc.exitCode === null && proc.signalCode === null,
      );
      if (live.length === 0) return;
      const exited = Promise.all(
        live.map(
          (proc) =>
            new Promise<void>((resolve) => {
              if (proc.exitCode !== null || proc.signalCode !== null) return void resolve();
              const done = () => {
                proc.off("exit", done);
                proc.off("error", done);
                resolve();
              };
              proc.once("exit", done);
              proc.once("error", done);
            }),
        ),
      );
      for (const proc of live) terminateChild(proc);
      await Promise.race([
        exited,
        new Promise<void>((resolve) => setTimeout(resolve, DISPOSE_KILL_GRACE_MS).unref()),
      ]);
      for (const proc of live) {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
      }
    },
  };
}
