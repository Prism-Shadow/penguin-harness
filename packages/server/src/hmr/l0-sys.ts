/**
 * Minimal L0 TLS 1.3 bootstrap and Sys-over-HTTP/WS control surface (`/api/v1/sys/*`),
 * wired directly into the real `packages/server/src/index.ts` (`PenguinServer`) so L0 mode
 * reuses all production startup hardening (Node floor, single-instance lock, signal handling,
 * port announcement, real `HmrHost`, and single-port in-place promotion to Full Mode).
 *
 * Security invariants (see `penguin-specs/specs/l0-kernel.vil`):
 * - Pure TCP HTTPS/WSS on the server's single listener (no UDS / Named Pipe, no second stdio protocol).
 * - TLS 1.3 only, PQ-hybrid KEX (`SecP384r1MLKEM1024`), `AES-256-GCM-SHA384`, ephemeral
 *   non-P-256 server cert (`P-384` or `ML-DSA-65`) + 256-bit Bearer token injected via
 *   one-shot `stdin` into process closure only (never argv, `process.env`, URL, or child env).
 * - Browser hard-reject on `/api/v1/sys/*`: any `Origin` header (including `null`) -> 403,
 *   strict `Host` check -> 403, `timingSafeEqual` Bearer check -> 401, never reads Cookies.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { ServerOptions as HttpsServerOptions } from "node:https";
import net from "node:net";
import type { Duplex } from "node:stream";
import { HMR_BLOBS_PATH, HMR_PROBE_PATH, HMR_UPGRADE_PATH } from "@prismshadow/penguin-hmr";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";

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
const FORWARD_HIGH_WATER = 256 * 1024;

const SAFE_CHILD_ENV_KEYS = [
  "PATH",
  "HOME",
  "USER",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "TERM",
  "SYSTEMROOT",
  "COMSPEC",
  "PATHEXT",
] as const;

export interface L0BootstrapConfig {
  keyPem: string;
  certPem: string;
  token: string;
  allowedHosts?: string[];
}

export interface L0SysSurfaceDeps {
  /** Handles `/api/hmr/*` while in bare L0 mode. */
  hmrEndpoint?: (request: Request) => Promise<Response>;
  /** Promotes the running single-port `PenguinServer` from bare L0 mode to Full Mode in-place. */
  promote?: () => Promise<void>;
  /** True once the full platform App is live on the same port. */
  isPromoted?: () => boolean;
}

export interface L0SysSurface {
  readonly instanceId: string;
  fetch(request: Request): Promise<Response>;
  attachUpgrade(server: HttpServer): void;
  dispose(): void;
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
  const parsed = JSON.parse(raw) as Partial<L0BootstrapConfig>;
  if (typeof parsed.keyPem !== "string" || !parsed.keyPem.includes("PRIVATE KEY")) {
    throw new Error("L0 bootstrap missing valid keyPem");
  }
  if (typeof parsed.certPem !== "string" || !parsed.certPem.includes("CERTIFICATE")) {
    throw new Error("L0 bootstrap missing valid certPem");
  }
  if (typeof parsed.token !== "string" || parsed.token.length < 32) {
    throw new Error("L0 bootstrap token must be a string of at least 32 characters");
  }
  return {
    keyPem: parsed.keyPem,
    certPem: parsed.certPem,
    token: parsed.token,
    ...(Array.isArray(parsed.allowedHosts)
      ? { allowedHosts: parsed.allowedHosts.filter((h): h is string => typeof h === "string") }
      : {}),
  };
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

function timingEqualStrings(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Extracts the lowercase hostname from a Host header (handles `[::1]:port` and `host:port`). */
function hostWithoutPort(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    return close > 0 ? trimmed.slice(0, close + 1) : trimmed;
  }
  const colon = trimmed.indexOf(":");
  return colon >= 0 ? trimmed.slice(0, colon) : trimmed;
}

function isHmrPath(pathname: string): boolean {
  return (
    pathname === HMR_PROBE_PATH ||
    pathname === HMR_UPGRADE_PATH ||
    pathname.startsWith(`${HMR_BLOBS_PATH}/`)
  );
}

/**
 * Creates the minimal L0 HTTP + WebSocket surface under `/api/v1/sys/*`
 * (`GET /api/v1/sys/health`, `POST /api/v1/sys/promote`, `WS /api/v1/sys/spawn`,
 * `WS /api/v1/sys/forward`, plus `/api/hmr/*` while in bare L0 mode).
 */
export function createL0SysSurface(
  bootstrap: L0BootstrapConfig,
  deps: L0SysSurfaceDeps = {},
): L0SysSurface {
  const token = bootstrap.token;
  const instanceId = crypto.randomBytes(8).toString("hex");
  const allowedHosts = new Set((bootstrap.allowedHosts ?? []).map((h) => h.trim().toLowerCase()));
  const activeChildren = new Set<ChildProcess>();
  const activeSockets = new Set<net.Socket>();
  const activeWs = new Set<WebSocket>();
  const isPromoted = deps.isPromoted ?? (() => false);

  function authorize(headers: {
    origin: string | null | undefined;
    host: string | null | undefined;
    authorization: string | null | undefined;
  }): { ok: true } | { ok: false; status: number; code: string } {
    if (headers.origin !== null && headers.origin !== undefined) {
      return { ok: false, status: 403, code: "origin_forbidden" };
    }
    const hostHeader = (headers.host ?? "").trim().toLowerCase();
    if (allowedHosts.size > 0) {
      if (!allowedHosts.has(hostHeader) && !allowedHosts.has(hostWithoutPort(hostHeader))) {
        return { ok: false, status: 403, code: "host_forbidden" };
      }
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

    const cleanupChild = () => {
      if (child !== null) {
        activeChildren.delete(child);
        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGTERM");
        }
      }
    };

    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
      const buf = Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.isBuffer(data)
          ? data
          : Buffer.from(data);
      if (!started) {
        if (isBinary) {
          ws.close(1003, "expected_json_init");
          return;
        }
        started = true;
        if (activeChildren.size >= MAX_CONCURRENT_SPAWNS) {
          ws.close(1013, "too_many_spawns");
          return;
        }
        let spec: { file: string; args?: string[]; cwd?: string; env?: Record<string, string> };
        try {
          spec = JSON.parse(buf.toString("utf8"));
          if (typeof spec.file !== "string" || spec.file === "") throw new Error("bad file");
        } catch {
          ws.close(1003, "invalid_init");
          return;
        }
        const baseEnv: Record<string, string> = {};
        for (const k of SAFE_CHILD_ENV_KEYS) {
          if (process.env[k] !== undefined) baseEnv[k] = process.env[k]!;
        }
        const proc = spawn(spec.file, spec.args ?? [], {
          cwd: spec.cwd,
          env: { ...baseEnv, ...(spec.env ?? {}) },
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
        });
        child = proc;
        activeChildren.add(proc);

        let stdoutDone = false;
        let stderrDone = false;
        let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
        const maybeFinish = () => {
          if (finished || !stdoutDone || !stderrDone || exitInfo === null) return;
          finished = true;
          activeChildren.delete(proc);
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "exit", code: exitInfo.code, signal: exitInfo.signal }));
            ws.close(1000, "exited");
          }
        };

        proc.stdout?.on("data", (chunk: Buffer) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(Buffer.concat([Buffer.from([0x01]), chunk]), { binary: true });
          }
        });
        proc.stderr?.on("data", (chunk: Buffer) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(Buffer.concat([Buffer.from([0x02]), chunk]), { binary: true });
          }
        });
        proc.stdout?.on("end", () => {
          stdoutDone = true;
          maybeFinish();
        });
        proc.stderr?.on("end", () => {
          stderrDone = true;
          maybeFinish();
        });
        proc.on("error", (err) => {
          if (finished) return;
          finished = true;
          activeChildren.delete(proc);
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "error", message: err.message }));
            ws.close(1011, "spawn_error");
          }
        });
        proc.on("exit", (code, signal) => {
          exitInfo = { code, signal };
          maybeFinish();
        });
        return;
      }

      if (child === null) return;
      if (isBinary) {
        if (buf.length >= 1 && buf[0] === 0x00 && child.stdin && !child.stdin.destroyed) {
          child.stdin.write(buf.subarray(1));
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

    ws.on("close", () => {
      activeWs.delete(ws);
      cleanupChild();
    });
  }

  function handleForward(ws: WebSocket, url: URL): void {
    const port = Number(url.searchParams.get("port"));
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      ws.close(1008, "invalid_port");
      return;
    }
    activeWs.add(ws);
    const sock = net.connect({ host: "127.0.0.1", port });
    activeSockets.add(sock);
    sock.on("data", (chunk: Buffer) => {
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > FORWARD_HIGH_WATER) sock.pause();
      ws.send(chunk, { binary: true }, () => {
        if (sock.isPaused() && ws.bufferedAmount < FORWARD_HIGH_WATER / 2) sock.resume();
      });
    });
    sock.on("end", () => {
      if (ws.readyState === ws.OPEN) ws.close(1000, "remote_eof");
    });
    sock.on("error", () => {
      if (ws.readyState === ws.OPEN) ws.close(1011, "connect_failed");
    });
    sock.on("close", () => activeSockets.delete(sock));

    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
      const buf = Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.isBuffer(data)
          ? data
          : Buffer.from(data);
      if (isBinary) {
        sock.write(buf);
      } else {
        try {
          const ctrl = JSON.parse(buf.toString("utf8")) as { type: string };
          if (ctrl.type === "eof") sock.end();
        } catch {
          // Ignore malformed control frames.
        }
      }
    });
    ws.on("close", () => {
      activeWs.delete(ws);
      activeSockets.delete(sock);
      sock.destroy();
    });
  }

  return {
    instanceId,
    async fetch(request: Request): Promise<Response> {
      const check = authorize({
        origin: request.headers.get("origin"),
        host: request.headers.get("host"),
        authorization: request.headers.get("authorization"),
      });
      if (!check.ok) {
        return new Response(JSON.stringify({ error: check.code }), {
          status: check.status,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === L0_SYS_HEALTH_PATH) {
        return new Response(
          JSON.stringify({
            ok: true,
            mode: isPromoted() ? "full" : "l0",
            instanceId,
            node: process.version,
            openssl: process.versions.openssl,
            activeSpawns: activeChildren.size,
          }),
          {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          },
        );
      }
      if (request.method === "POST" && url.pathname === L0_SYS_PROMOTE_PATH) {
        if (deps.promote === undefined) {
          return new Response(JSON.stringify({ error: "promote_unavailable" }), {
            status: 501,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }
        try {
          await deps.promote();
          return new Response(JSON.stringify({ ok: true, mode: "full", instanceId }), {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        } catch (err) {
          return new Response(
            JSON.stringify({
              error: "promote_failed",
              message: err instanceof Error ? err.message : String(err),
            }),
            {
              status: 500,
              headers: { "content-type": "application/json", "cache-control": "no-store" },
            },
          );
        }
      }
      if (!isPromoted() && deps.hmrEndpoint !== undefined && isHmrPath(url.pathname)) {
        if (url.pathname === HMR_UPGRADE_PATH && deps.promote !== undefined) {
          await deps.promote();
        }
        return deps.hmrEndpoint(request);
      }
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    },
    attachUpgrade(server: HttpServer): void {
      server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        let url: URL;
        try {
          url = new URL(req.url ?? "/", "https://localhost");
        } catch {
          if (!isPromoted()) {
            socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            socket.destroy();
          }
          return;
        }
        if (!isL0SysPath(url.pathname)) {
          // Once promoted to Full Mode, leave non-/api/v1/sys/* upgrades to the platform listeners.
          if (!isPromoted()) {
            socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
            socket.destroy();
          }
          return;
        }
        const check = authorize({
          origin: req.headers.origin,
          host: req.headers.host,
          authorization: req.headers.authorization,
        });
        if (!check.ok) {
          socket.write(`HTTP/1.1 ${check.status} Forbidden\r\nConnection: close\r\n\r\n`);
          socket.destroy();
          return;
        }
        if (url.pathname !== L0_SYS_SPAWN_PATH && url.pathname !== L0_SYS_FORWARD_PATH) {
          socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          if (url.pathname === L0_SYS_SPAWN_PATH) handleSpawn(ws);
          else handleForward(ws, url);
        });
      });
    },
    dispose(): void {
      for (const proc of activeChildren) {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGTERM");
      }
      activeChildren.clear();
      for (const sock of activeSockets) sock.destroy();
      activeSockets.clear();
      for (const ws of activeWs) ws.close(1001, "server_shutdown");
      activeWs.clear();
      wss.close();
    },
  };
}
