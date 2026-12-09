/**
 * Minimal L0 TLS 1.3 bootstrap and Sys-over-HTTP/WS control surface (`/api/v1/sys/*`),
 * wired directly into `packages/server/src/index.ts` (`PenguinServer`).
 *
 * Security invariants (`penguin-specs/specs/l0-kernel.vil`):
 * - Pure TCP HTTPS/WSS on the server's single listener (no UDS / Named Pipe / stdio protocol).
 * - TLS 1.3 only, PQ-hybrid KEX (`SecP384r1MLKEM1024`), `AES-256-GCM-SHA384`, positive leaf
 *   allowlist (`ECDSA P-384` or `ML-DSA-65`), and >= 256-bit Bearer token via one-shot `stdin`
 *   retained in closure only.
 * - Browser hard-reject: any `Origin` header -> 403, strict `Host` allowlist (defaults to
 *   loopback, never fails open) -> 403, `timingSafeEqual` Bearer -> 401.
 * - Bare L0 HMR push binds directly to `probeEndpoint` and `blobEndpoint` (never `upgradeEndpoint`).
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { STATUS_CODES } from "node:http";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import net from "node:net";
import type { Duplex } from "node:stream";
import tls from "node:tls";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HMR_BLOBS_PATH, HMR_PROBE_PATH } from "@prismshadow/penguin-hmr";
import { WebSocketServer } from "ws";
import type { RawData, WebSocket } from "ws";

export const L0_SYS_PREFIX = "/api/v1/sys";
export const L0_SYS_HEALTH_PATH = `${L0_SYS_PREFIX}/health`;
export const L0_SYS_SPAWN_PATH = `${L0_SYS_PREFIX}/spawn`;
export const L0_SYS_FORWARD_PATH = `${L0_SYS_PREFIX}/forward`;
export const L0_SYS_PROMOTE_PATH = `${L0_SYS_PREFIX}/promote`;

export const L0_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
export const L0_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";

const MAX_BOOTSTRAP_BYTES = 256 * 1024;
const MAX_CONCURRENT_SPAWNS = 32;
const MAX_WS_PAYLOAD_BYTES = 4 * 1024 * 1024;
const MAX_FORWARD_INGRESS_BYTES = 16 * 1024 * 1024;
const FORWARD_STALL_MS = 30_000;
const DISPOSE_KILL_GRACE_MS = 500;
const WS_HIGH_WATER = 256 * 1024;
const HMR_PROBE_MAX_BYTES = 1 * 1024 * 1024;
const HMR_BLOB_MAX_BYTES = 64 * 1024 * 1024;

const DEFAULT_ALLOWED_HOSTS = ["127.0.0.1", "localhost", "[::1]"] as const;
const HEX_TOKEN_RE = /^[0-9a-fA-F]{64,}$/;
const BASE64URL_TOKEN_RE = /^[A-Za-z0-9_-]{43,}$/;
const STRIPPED_ENV_PREFIXES = ["PENGUIN_BOOTSTRAP_", "PENGUIN_L0_"] as const;
const STRIPPED_ENV_KEYS = new Set(["PENGUIN_DESKTOP_TOKEN", "PENGUIN_SEED_ADMIN_PASSWORD"]);

function isCanonicalToken(token: string): boolean {
  if (HEX_TOKEN_RE.test(token) && token.length % 2 === 0) return true;
  if (!BASE64URL_TOKEN_RE.test(token)) return false;
  const decoded = Buffer.from(token, "base64url");
  return decoded.byteLength >= 32 && decoded.toString("base64url") === token;
}

export interface L0BootstrapConfig {
  keyPem: string;
  certPem: string;
  token: string;
  allowedHosts?: string[];
}

export interface L0SysSurfaceDeps {
  /** Direct bare-L0 HMR probe handler (`POST /api/hmr/assets/probe`). */
  hmrProbe?: (request: Request) => Promise<Response>;
  /** Direct bare-L0 HMR blob handler (`PUT /api/hmr/blobs/:sha`). */
  hmrBlob?: (request: Request) => Promise<Response>;
  /** Promotes the running single-port `PenguinServer` from bare L0 mode to Full Mode in-place. */
  promote?: () => Promise<void>;
  /** True once the full platform App is live on the same port. */
  isPromoted?: () => boolean;
}

export interface L0SysSurface {
  readonly instanceId: string;
  fetch(request: Request): Promise<Response>;
  attachUpgrade(server: HttpServer): void;
  dispose(): Promise<void>;
}

export function isL0SysPath(pathname: string): boolean {
  return pathname === L0_SYS_PREFIX || pathname.startsWith(`${L0_SYS_PREFIX}/`);
}

export function isL0SysRequest(url: string): boolean {
  try {
    return isL0SysPath(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** Node `https.createServer` options enforcing TLS 1.3 + PQ-hybrid KEX + AES-256-GCM-SHA384. */
export function l0HttpsServerOptions(bootstrap: L0BootstrapConfig): HttpsServerOptions {
  return {
    key: bootstrap.keyPem,
    cert: bootstrap.certPem,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    ecdhCurve: L0_TLS_GROUPS,
    ciphers: L0_TLS_CIPHERS,
  };
}

function parseAuthority(raw: string): { host: string; hostname: string; hasPort: boolean } | null {
  const trimmed = raw.trim();
  if (trimmed === "" || /[\s/@\\?#]/.test(trimmed)) return null;
  const hasPort = trimmed.startsWith("[") ? trimmed.includes("]:") : trimmed.includes(":");
  try {
    const url = new URL(`https://${trimmed}`);
    if (
      url.username !== "" ||
      url.password !== "" ||
      url.pathname !== "/" ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      return null;
    }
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
    throw new Error("L0 bootstrap allowedHosts must be a non-empty array of valid authorities");
  }
  const normalized: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      throw new Error("L0 bootstrap allowedHosts entries must be strings");
    }
    const parsed = parseAuthority(entry);
    if (parsed === null) {
      throw new Error(`L0 bootstrap allowedHosts contains invalid authority: ${entry}`);
    }
    normalized.push(parsed.host);
  }
  return normalized;
}

/** Validates canonical 256-bit token, allowlists P-384 / ML-DSA-65 leaf, and checks OpenSSL ctx. */
export function validateL0Bootstrap(config: Partial<L0BootstrapConfig>): L0BootstrapConfig {
  if (typeof config.keyPem !== "string" || typeof config.certPem !== "string") {
    throw new Error("L0 bootstrap requires PEM keyPem and certPem");
  }
  if (typeof config.token !== "string" || !isCanonicalToken(config.token)) {
    throw new Error(
      "L0 bootstrap token must be a header-safe canonical base64url or hex string encoding at least 32 bytes",
    );
  }
  const x509 = new crypto.X509Certificate(config.certPem);
  const keyType = x509.publicKey.asymmetricKeyType;
  const curve = x509.publicKey.asymmetricKeyDetails?.namedCurve?.toLowerCase();
  const isP384 = keyType === "ec" && (curve === "secp384r1" || curve === "p-384");
  const isMlDsa65 = (keyType as string | undefined)?.toLowerCase() === "ml-dsa-65";
  if (!isP384 && !isMlDsa65) {
    throw new Error(
      `L0 bootstrap requires an ECDSA P-384 or ML-DSA-65 certificate (got ${keyType ?? "unknown"}${curve ? `/${curve}` : ""})`,
    );
  }
  const normalized: L0BootstrapConfig = {
    keyPem: config.keyPem,
    certPem: config.certPem,
    token: config.token,
    allowedHosts: normalizeAllowedHosts(config.allowedHosts),
  };
  tls.createSecureContext(l0HttpsServerOptions(normalized));
  return normalized;
}

/** Reads one-shot `{ keyPem, certPem, token, allowedHosts? }` JSON from `stdin`. */
export async function readL0BootstrapStdin(
  stream: NodeJS.ReadableStream = process.stdin,
): Promise<L0BootstrapConfig> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_BOOTSTRAP_BYTES) {
      throw new Error("L0 bootstrap stdin payload exceeds 256 KiB limit");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw === "") throw new Error("PENGUIN_BOOTSTRAP_STDIN=1 set but stdin was empty");
  return validateL0Bootstrap(JSON.parse(raw) as Partial<L0BootstrapConfig>);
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
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function buildChildEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || STRIPPED_ENV_KEYS.has(k)) continue;
    if (STRIPPED_ENV_PREFIXES.some((p) => k.startsWith(p))) continue;
    env[k] = v;
  }
  if (extra !== undefined) {
    for (const [k, v] of Object.entries(extra)) {
      if (typeof v === "string") env[k] = v;
    }
  }
  return env;
}

function pipeReadableToWs(
  stream: NodeJS.ReadableStream & { pause(): unknown; resume(): unknown; isPaused(): boolean },
  ws: WebSocket,
  prefixByte?: number,
): void {
  const prefix = prefixByte === undefined ? null : Buffer.from([prefixByte]);
  stream.on("data", (chunk: Buffer | string) => {
    if (ws.readyState !== ws.OPEN) return;
    const raw = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const payload = prefix === null ? raw : Buffer.concat([prefix, raw]);
    ws.send(payload, { binary: true }, () => {
      if (stream.isPaused() && ws.bufferedAmount < WS_HIGH_WATER / 2) stream.resume();
    });
    if (ws.bufferedAmount > WS_HIGH_WATER) stream.pause();
  });
}

function createForwardIngressWriter(ws: WebSocket, dest: net.Socket): (chunk: Buffer) => void {
  let paused = false;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  const clearStall = () => {
    if (stallTimer !== null) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };
  const resume = () => {
    clearStall();
    if (!paused) return;
    paused = false;
    if (ws.readyState === ws.OPEN || ws.readyState === ws.CLOSING) ws.resume();
  };
  dest.on("drain", resume);
  dest.once("finish", resume);
  dest.once("close", resume);
  dest.once("error", resume);
  ws.once("close", clearStall);
  ws.once("error", clearStall);
  return (chunk: Buffer) => {
    if (dest.destroyed || chunk.byteLength === 0) return;
    if (dest.writableLength + chunk.byteLength > MAX_FORWARD_INGRESS_BYTES) {
      clearStall();
      ws.close(1009, "ingress_backpressure_exceeded");
      dest.destroy();
      return;
    }
    if (!dest.write(chunk) && !paused) {
      paused = true;
      ws.pause();
      stallTimer = setTimeout(() => {
        stallTimer = null;
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CLOSING) {
          ws.resume();
          ws.close(1011, "forward_backpressure_timeout");
        }
        dest.destroy();
      }, FORWARD_STALL_MS);
      stallTimer.unref();
    }
  };
}

/** Creates the minimal L0 HTTP + WebSocket surface under `/api/v1/sys/*`. */
export function createL0SysSurface(
  bootstrap: L0BootstrapConfig,
  deps: L0SysSurfaceDeps = {},
): L0SysSurface {
  const token = bootstrap.token;
  const instanceId = crypto.randomBytes(8).toString("hex");
  const allowedHosts = new Set(normalizeAllowedHosts(bootstrap.allowedHosts));
  const activeChildren = new Set<ChildProcess>();
  const activeSockets = new Set<net.Socket>();
  const activeWs = new Set<WebSocket>();
  const isPromoted = deps.isPromoted ?? (() => false);
  let disposed = false;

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

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
    perMessageDeflate: false,
  });

  function handleSpawn(ws: WebSocket): void {
    activeWs.add(ws);
    let child: ChildProcess | null = null;
    let started = false;
    let finished = false;
    let cleaned = false;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      finished = true;
      activeWs.delete(ws);
      // Keep `child` in `activeChildren` until it actually exits so a process that ignores
      // SIGTERM still counts against MAX_CONCURRENT_SPAWNS and is reached by dispose().
      if (child !== null) {
        child.stdin?.destroy();
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      }
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);

    ws.on("message", (data: RawData, isBinary: boolean) => {
      const buf = rawToBuffer(data);
      if (!started) {
        if (disposed) return void ws.close(1001, "server_shutdown");
        if (isBinary) return void ws.close(1003, "expected_json_init");
        started = true;
        if (activeChildren.size >= MAX_CONCURRENT_SPAWNS) {
          return void ws.close(1013, "too_many_spawns");
        }
        let spec: { file: string; args?: string[]; cwd?: string; env?: Record<string, string> };
        try {
          spec = JSON.parse(buf.toString("utf8"));
          if (typeof spec.file !== "string" || spec.file === "") throw new Error("bad file");
          if (
            spec.args !== undefined &&
            (!Array.isArray(spec.args) || !spec.args.every((a) => typeof a === "string"))
          ) {
            throw new Error("bad args");
          }
          if (spec.cwd !== undefined && typeof spec.cwd !== "string") throw new Error("bad cwd");
          if (
            spec.env !== undefined &&
            (typeof spec.env !== "object" || spec.env === null || Array.isArray(spec.env))
          ) {
            throw new Error("bad env");
          }
        } catch {
          return void ws.close(1003, "invalid_init");
        }

        let proc: ChildProcess;
        try {
          proc = spawn(spec.file, spec.args ?? [], {
            cwd: spec.cwd,
            env: buildChildEnv(spec.env),
            shell: false,
            stdio: ["pipe", "pipe", "pipe"],
          });
        } catch (err) {
          if (ws.readyState === ws.OPEN) {
            ws.send(
              JSON.stringify({
                type: "error",
                message: err instanceof Error ? err.message : String(err),
              }),
            );
            ws.close(1011, "spawn_error");
          }
          return;
        }

        child = proc;
        activeChildren.add(proc);
        proc.stdin?.on("error", () => {});

        let stdoutDone = false;
        let stderrDone = false;
        let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
        const maybeFinish = () => {
          if (finished || !stdoutDone || !stderrDone || exitInfo === null) return;
          finished = true;
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "exit", code: exitInfo.code, signal: exitInfo.signal }));
            ws.close(1000, "exited");
          }
        };

        if (proc.stdout) {
          pipeReadableToWs(proc.stdout, ws, 0x01);
          proc.stdout.on("end", () => {
            stdoutDone = true;
            maybeFinish();
          });
        } else {
          stdoutDone = true;
        }
        if (proc.stderr) {
          pipeReadableToWs(proc.stderr, ws, 0x02);
          proc.stderr.on("end", () => {
            stderrDone = true;
            maybeFinish();
          });
        } else {
          stderrDone = true;
        }
        proc.on("error", (err) => {
          // Only drop from activeChildren if spawn itself failed (no OS pid); a failed kill()
          // leaves the OS child running, so exit will clear it and this persistent listener keeps
          // any follow-up signal errors from becoming uncaughtException.
          if (proc.pid === undefined) activeChildren.delete(proc);
          if (finished) return;
          finished = true;
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "error", message: err.message }));
            ws.close(1011, "spawn_error");
          }
        });
        proc.once("exit", (code, signal) => {
          activeChildren.delete(proc);
          exitInfo = { code, signal };
          maybeFinish();
        });
        return;
      }

      if (child === null) return;
      if (isBinary) {
        if (buf.length > 1 && buf[0] === 0x00 && child.stdin && !child.stdin.destroyed) {
          const payload = buf.subarray(1);
          // Bound queued stdin bytes without pausing WS so kill/stdinEOF/close frames stay live.
          if (child.stdin.writableLength + payload.byteLength > MAX_WS_PAYLOAD_BYTES) {
            ws.close(1009, "stdin_backpressure_exceeded");
            return;
          }
          child.stdin.write(payload);
        }
        return;
      }
      try {
        const ctrl = JSON.parse(buf.toString("utf8")) as { type: string; signal?: NodeJS.Signals };
        if (ctrl.type === "stdinEOF") child.stdin?.end();
        else if (ctrl.type === "kill") child.kill(ctrl.signal ?? "SIGTERM");
      } catch {
        // Ignore malformed control frames.
      }
    });
  }

  function handleForward(ws: WebSocket, url: URL): void {
    activeWs.add(ws);
    let sock: net.Socket | null = null;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activeWs.delete(ws);
      if (sock !== null) {
        activeSockets.delete(sock);
        sock.destroy();
      }
    };
    ws.on("close", cleanup);
    ws.on("error", cleanup);

    if (disposed) {
      ws.close(1001, "server_shutdown");
      return;
    }
    const port = Number(url.searchParams.get("port"));
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      ws.close(1008, "invalid_port");
      return;
    }

    sock = net.connect({ host: "127.0.0.1", port });
    const target = sock;
    activeSockets.add(target);
    const writeSock = createForwardIngressWriter(ws, target);

    pipeReadableToWs(target, ws);
    target.on("end", () => {
      if (ws.readyState === ws.OPEN) ws.close(1000, "remote_eof");
    });
    target.on("error", () => {
      if (ws.readyState === ws.OPEN) ws.close(1011, "connect_failed");
    });
    target.on("close", () => activeSockets.delete(target));

    ws.on("message", (data: RawData, isBinary: boolean) => {
      const buf = rawToBuffer(data);
      if (isBinary) {
        writeSock(buf);
      } else {
        try {
          const ctrl = JSON.parse(buf.toString("utf8")) as { type: string };
          if (ctrl.type === "eof") target.end();
        } catch {
          // Ignore malformed control frames.
        }
      }
    });
  }

  const app = new Hono();
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const check = authorize({
      origin: c.req.header("origin"),
      host: c.req.header("host"),
      authorization: c.req.header("authorization"),
    });
    if (!check.ok) return c.json({ error: check.code }, check.status);
    await next();
  });
  app.get(L0_SYS_HEALTH_PATH, (c) =>
    c.json({
      ok: true,
      mode: isPromoted() ? "full" : "l0",
      instanceId,
      node: process.version,
      openssl: process.versions.openssl,
      activeSpawns: activeChildren.size,
    }),
  );
  app.post(L0_SYS_PROMOTE_PATH, async (c) => {
    if (deps.promote === undefined) return c.json({ error: "promote_unavailable" }, 501);
    try {
      await deps.promote();
      return c.json({ ok: true, mode: "full", instanceId });
    } catch (err) {
      return c.json(
        { error: "promote_failed", message: err instanceof Error ? err.message : String(err) },
        500,
      );
    }
  });

  const payloadTooLarge = (c: Context) => c.json({ error: "payload_too_large" }, 413);
  app.post(
    HMR_PROBE_PATH,
    bodyLimit({ maxSize: HMR_PROBE_MAX_BYTES, onError: payloadTooLarge }),
    (c) =>
      isPromoted() || deps.hmrProbe === undefined
        ? c.json({ error: "not_found" }, 404)
        : deps.hmrProbe(c.req.raw),
  );
  app.put(
    `${HMR_BLOBS_PATH}/:sha`,
    bodyLimit({ maxSize: HMR_BLOB_MAX_BYTES, onError: payloadTooLarge }),
    (c) =>
      isPromoted() || deps.hmrBlob === undefined
        ? c.json({ error: "not_found" }, 404)
        : deps.hmrBlob(c.req.raw),
  );
  app.notFound((c) => c.json({ error: "not_found" }, 404));

  return {
    instanceId,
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
        if (!isL0SysPath(url.pathname)) {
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
        if (url.pathname !== L0_SYS_SPAWN_PATH && url.pathname !== L0_SYS_FORWARD_PATH) {
          return void refuseUpgrade(socket, 404);
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          if (url.pathname === L0_SYS_SPAWN_PATH) handleSpawn(ws);
          else handleForward(ws, url);
        });
      });
    },
    async dispose(): Promise<void> {
      disposed = true;
      for (const sock of activeSockets) sock.destroy();
      activeSockets.clear();
      for (const ws of activeWs) ws.close(1001, "server_shutdown");
      activeWs.clear();
      wss.close();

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
      for (const proc of live) {
        proc.stdin?.destroy();
        proc.kill("SIGTERM");
      }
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
