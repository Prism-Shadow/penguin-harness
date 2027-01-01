/**
 * Minimal client for the TLS 1.3 Sys-over-HTTP/WS control surface (`/api/v1/sys/*`),
 * implementing Kubernetes `v5.channel.k8s.io` process execution and loopback TCP / pinned
 * TLS 1.3 forwarding without any SSH dependency.
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { Duplex } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import tls from "node:tls";
import WebSocket, { createWebSocketStream } from "ws";
import type { RawData } from "ws";
import type { ExecResult } from "./exec.js";
import type { MachineEndpoint } from "./connection.js";

export const SYS_TLS_GROUPS = "SecP384r1MLKEM1024:MLKEM1024:MLKEM768";
export const SYS_TLS_CIPHERS = "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";
export const K8S_CHANNEL_V5_PROTOCOL = "v5.channel.k8s.io";

const CH_STDIN = 0;
const CH_STDOUT = 1;
const CH_STDERR = 2;
const CH_ERR = 3;
const CH_CLOSE = 255;
const STDIN_CHUNK_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_DIAL_TIMEOUT_MS = 30_000;

export interface SysEndpoint {
  /** Base HTTPS origin, e.g. `https://127.0.0.1:8443`. */
  url: string;
  /** PEM-encoded pinned server certificate (P-384 / ML-DSA-65). */
  certPem: string;
  /** Bearer token from bootstrap. */
  token: string;
  /** Optional `Host` header override for `/api/v1/sys/*` requests (defaults to the URL host). */
  hostHeader?: string;
  /** Optional logical machine address (defaults to `sys:<host>`). */
  address?: string;
  /**
   * How `dial()` / `agent()` reaches the remote PenguinHarness App:
   * - `"forward"` (default on standalone `SysClient`): tunnels raw TCP to `127.0.0.1:<remotePort>`
   *   via `WS /api/v1/sys/forward`.
   * - `"direct-tls"` (default on registered `sys:` machine endpoints): opens a direct pinned PQ
   *   TLS 1.3 socket to `url` when the Full Mode App shares the `/api/v1/sys/*` TLS listener.
   */
  appTransport?: "direct-tls" | "forward";
}

export interface SysHealth {
  ok: boolean;
  mode: "bare" | "full";
  node: string;
  openssl: string;
}

export interface SysSpawnOptions {
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  input?: Buffer;
  onStdout?: (chunk: Buffer) => void;
  onStderr?: (chunk: Buffer) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SysSpawnResult {
  code: number;
  stdout: Buffer;
  stderr: Buffer;
  timedOut: boolean;
  error?: string;
}

const agentsOf = new WeakMap<AbortSignal, Set<http.Agent>>();

function destroyAgentOnAbort(signal: AbortSignal, agent: http.Agent): void {
  let agents = agentsOf.get(signal);
  if (agents === undefined) {
    const made = new Set<http.Agent>();
    signal.addEventListener("abort", () => made.forEach((each) => each.destroy()), { once: true });
    agentsOf.set(signal, made);
    agents = made;
  }
  agents.add(agent);
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function parseK8sStatus(raw: string): { code: number; error?: string } {
  if (raw === "") return { code: 1, error: "remote exec closed without status" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { code: 1, error: `malformed remote status: ${raw}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { code: 1, error: `malformed remote status: ${raw}` };
  }
  const status = parsed as Record<string, unknown>;
  if (status.status === "Success") return { code: 0 };
  if (status.status === "Failure" && status.reason === "NonZeroExitCode") {
    const details =
      status.details !== null && typeof status.details === "object"
        ? (status.details as { causes?: unknown })
        : undefined;
    const causes = Array.isArray(details?.causes) ? details.causes : [];
    const cause = causes.find(
      (c): c is { reason?: unknown; message?: unknown } =>
        c !== null && typeof c === "object" && (c as { reason?: unknown }).reason === "ExitCode",
    );
    const code =
      typeof cause?.message === "string" ? Number.parseInt(cause.message, 10) : Number.NaN;
    if (Number.isInteger(code)) return { code };
  }
  return {
    code: 1,
    error: typeof status.message === "string" ? status.message : "remote exec failed",
  };
}

function execStderr(res: SysSpawnResult): string {
  const text = res.stderr.toString("utf8");
  if (res.error === undefined) return text;
  return text === "" ? res.error : `${text}\n${res.error}`;
}

/**
 * Adds the minimal `net.Socket` methods (`setTimeout`, `setNoDelay`, `setKeepAlive`, `ref`,
 * `unref`) that `node:_http_agent` and `ws` invoke on streams returned from `createConnection`.
 */
function adaptDuplexForHttpAgent(ws: WebSocket, stream: Duplex): Duplex {
  const target = stream as Duplex & {
    setTimeout?: (ms: number, cb?: () => void) => Duplex;
    setNoDelay?: (noDelay?: boolean) => Duplex;
    setKeepAlive?: (enable?: boolean, initialDelay?: number) => Duplex;
    ref?: () => Duplex;
    unref?: () => Duplex;
  };
  let idleMs = 0;
  let idleTimer: NodeJS.Timeout | null = null;
  const clearIdle = () => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  };
  const resetIdle = () => {
    clearIdle();
    if (idleMs > 0 && !stream.destroyed) {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        stream.emit("timeout");
      }, idleMs);
      idleTimer.unref?.();
    }
  };
  ws.on("message", resetIdle);
  ws.on("close", clearIdle);
  stream.on("close", clearIdle);
  target.setTimeout ??= (ms: number, cb?: () => void) => {
    idleMs = ms > 0 ? ms : 0;
    if (cb !== undefined) stream.once("timeout", cb);
    resetIdle();
    return stream;
  };
  target.setNoDelay ??= () => stream;
  target.setKeepAlive ??= () => stream;
  target.ref ??= () => stream;
  target.unref ??= () => stream;
  return stream;
}

export class SysClient implements MachineEndpoint {
  readonly address: string;
  private readonly baseUrl: URL;
  private readonly hostname: string;
  private readonly servername: string | undefined;
  private readonly hostHeader: string;
  private readonly token: string;
  private readonly appTransport: "direct-tls" | "forward";
  private readonly tlsOpts: {
    ca: string;
    minVersion: "TLSv1.3";
    maxVersion: "TLSv1.3";
    ecdhCurve: string;
    ciphers: string;
    rejectUnauthorized: true;
    servername?: string;
  };
  private readonly httpAgent: https.Agent;
  private readonly activeWs = new Set<WebSocket>();
  private readonly activeStreams = new Set<Duplex>();
  private closed = false;

  constructor(endpoint: SysEndpoint) {
    const parsed = new URL(endpoint.url);
    if (parsed.protocol !== "https:") {
      throw new Error(`SysClient requires an https:// URL (got ${parsed.protocol})`);
    }
    this.baseUrl = parsed;
    this.hostname = parsed.hostname.replace(/^\[|\]$/g, "");
    this.servername = net.isIP(this.hostname) === 0 ? this.hostname : undefined;
    this.hostHeader = endpoint.hostHeader ?? parsed.host;
    this.token = endpoint.token;
    this.address = endpoint.address ?? `sys:${parsed.host}`;
    this.appTransport = endpoint.appTransport ?? "forward";
    this.tlsOpts = {
      ca: endpoint.certPem,
      minVersion: "TLSv1.3",
      maxVersion: "TLSv1.3",
      ecdhCurve: SYS_TLS_GROUPS,
      ciphers: SYS_TLS_CIPHERS,
      rejectUnauthorized: true,
      ...(this.servername !== undefined ? { servername: this.servername } : {}),
    };
    this.httpAgent = new https.Agent({ ...this.tlsOpts, keepAlive: true });
  }

  /** The HTTPS origin port this client connects to. */
  get port(): number {
    return this.baseUrl.port === "" ? 443 : Number(this.baseUrl.port);
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Host: this.hostHeader,
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  private wsUrl(pathname: string, params?: URLSearchParams): string {
    const url = new URL(pathname, this.baseUrl);
    url.protocol = "wss:";
    if (params !== undefined) url.search = params.toString();
    return url.toString();
  }

  private trackWs(ws: WebSocket): void {
    this.activeWs.add(ws);
    ws.once("close", () => this.activeWs.delete(ws));
  }

  private trackStream(stream: Duplex): Duplex {
    this.activeStreams.add(stream);
    stream.once("close", () => this.activeStreams.delete(stream));
    return stream;
  }

  /** Sends an authenticated HTTPS request to `/api/v1/sys/*` over the pinned PQ TLS 1.3 agent. */
  request(
    method: string,
    pathname: string,
    opts: { body?: Buffer | string; headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<{ status: number; body: Buffer }> {
    if (this.closed) return Promise.reject(new Error("SysClient is closed"));
    if (!pathname.startsWith("/") || pathname.startsWith("//")) {
      return Promise.reject(
        new Error(`SysClient.request only permits /api/v1/sys paths (got ${pathname})`),
      );
    }
    const target = new URL(pathname, this.baseUrl);
    if (
      target.origin !== this.baseUrl.origin ||
      (!target.pathname.startsWith("/api/v1/sys/") && target.pathname !== "/api/v1/sys")
    ) {
      return Promise.reject(
        new Error(`SysClient.request only permits /api/v1/sys paths (got ${pathname})`),
      );
    }
    const body =
      opts.body === undefined
        ? undefined
        : Buffer.isBuffer(opts.body)
          ? opts.body
          : Buffer.from(opts.body, "utf8");
    const headers = this.authHeaders({
      ...(body !== undefined ? { "Content-Length": String(body.byteLength) } : {}),
      ...opts.headers,
    });
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: this.hostname,
          port: this.port,
          path: `${target.pathname}${target.search}`,
          method,
          agent: this.httpAgent,
          headers,
          ...(this.servername !== undefined ? { servername: this.servername } : {}),
          ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () =>
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }),
          );
          res.on("error", reject);
          res.on("close", () => {
            if (!res.complete) reject(new Error("Sys response closed mid-body"));
          });
        },
      );
      req.on("error", reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }

  async health(opts?: { signal?: AbortSignal }): Promise<SysHealth> {
    const res = await this.request("GET", "/api/v1/sys/health", opts);
    if (res.status !== 200) throw new Error(`Sys health failed: HTTP ${res.status}`);
    return JSON.parse(res.body.toString("utf8")) as SysHealth;
  }

  async promote(opts?: { signal?: AbortSignal }): Promise<{ ok: true; mode: "full" }> {
    const res = await this.request("POST", "/api/v1/sys/promote", opts);
    if (res.status !== 200) {
      throw new Error(`Sys promote failed: HTTP ${res.status} ${res.body.toString("utf8")}`);
    }
    return JSON.parse(res.body.toString("utf8")) as { ok: true; mode: "full" };
  }

  /** Runs an executable directly (no shell) over Kubernetes `v5.channel.k8s.io`. */
  spawn(file: string, opts: SysSpawnOptions = {}): Promise<SysSpawnResult> {
    const params = new URLSearchParams({ stdout: "true", stderr: "true" });
    params.append("command", file);
    for (const arg of opts.args ?? []) params.append("command", arg);
    if (opts.input !== undefined) params.set("stdin", "true");
    if (opts.cwd !== undefined) params.set("cwd", opts.cwd);
    if (opts.env !== undefined) {
      for (const [k, v] of Object.entries(opts.env)) params.append("env", `${k}=${v}`);
    }

    return new Promise((resolve) => {
      if (this.closed || opts.signal?.aborted === true) {
        resolve({
          code: 1,
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          timedOut: false,
          error: this.closed ? "closed" : "aborted",
        });
        return;
      }

      const ws = new WebSocket(this.wsUrl("/api/v1/sys/spawn", params), [K8S_CHANNEL_V5_PROTOCOL], {
        ...this.tlsOpts,
        headers: this.authHeaders(),
      });
      this.trackWs(ws);
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      let settled = false;
      let timedOut = false;
      let transportError: string | undefined;

      const finish = (code: number, error?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
        resolve({
          code,
          stdout: Buffer.concat(stdoutChunks),
          stderr: Buffer.concat(stderrChunks),
          timedOut,
          ...(error !== undefined ? { error } : {}),
        });
      };

      const onAbort = () => {
        transportError = "aborted";
        ws.terminate();
      };
      opts.signal?.addEventListener("abort", onAbort, { once: true });

      const timer = setTimeout(() => {
        timedOut = true;
        transportError = "timed out";
        ws.terminate();
      }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      timer.unref();

      ws.on("open", () => {
        if (ws.protocol !== K8S_CHANNEL_V5_PROTOCOL) {
          transportError = `unexpected subprotocol: ${ws.protocol || "none"}`;
          ws.close(1002);
          return;
        }
        if (opts.input !== undefined) {
          for (let off = 0; off < opts.input.byteLength; off += STDIN_CHUNK_BYTES) {
            const slice = opts.input.subarray(off, off + STDIN_CHUNK_BYTES);
            ws.send(Buffer.concat([Buffer.from([CH_STDIN]), slice]), { binary: true });
          }
          ws.send(Buffer.from([CH_CLOSE, CH_STDIN]), { binary: true });
        }
      });

      ws.on("message", (raw: RawData, isBinary: boolean) => {
        if (!isBinary) return;
        const buf = rawToBuffer(raw);
        if (buf.byteLength <= 1) return;
        const ch = buf[0];
        const payload = buf.subarray(1);
        if (ch === CH_STDOUT) {
          stdoutChunks.push(payload);
          opts.onStdout?.(payload);
        } else if (ch === CH_STDERR) {
          stderrChunks.push(payload);
          opts.onStderr?.(payload);
        } else if (ch === CH_ERR) {
          errChunks.push(payload);
        }
      });

      ws.on("error", (err) => {
        transportError ??= err.message;
      });

      ws.on("close", (closeCode) => {
        if (timedOut || transportError !== undefined) {
          finish(1, transportError);
          return;
        }
        if (this.closed) {
          finish(1, "closed");
          return;
        }
        const statusRaw = Buffer.concat(errChunks).toString("utf8");
        if (statusRaw !== "") {
          const parsed = parseK8sStatus(statusRaw);
          finish(parsed.code, parsed.error);
          return;
        }
        finish(1, `remote exec closed unexpectedly (${closeCode})`);
      });
    });
  }

  /** MachineEndpoint: runs a POSIX shell command with separated stdout/stderr. */
  async exec(
    command: string,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<ExecResult> {
    const res = await this.spawn("/bin/sh", {
      args: ["-c", command],
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
    });
    return {
      code: res.code,
      stdout: res.stdout.toString("utf8"),
      stderr: execStderr(res),
      timedOut: res.timedOut,
    };
  }

  /** MachineEndpoint: runs a POSIX shell command with stdin payload and streaming stdout lines. */
  async stream(
    command: string,
    opts: {
      input: Buffer;
      onLine?: (line: string) => void;
      timeoutMs?: number;
      signal?: AbortSignal;
    },
  ): Promise<ExecResult> {
    const decoder = new StringDecoder("utf8");
    let pending = "";
    const onStdout =
      opts.onLine === undefined
        ? undefined
        : (chunk: Buffer) => {
            pending += decoder.write(chunk);
            const lines = pending.split("\n");
            pending = lines.pop() ?? "";
            for (const line of lines) {
              const trimmed = line.trimEnd();
              if (trimmed !== "") opts.onLine!(trimmed);
            }
          };
    const res = await this.spawn("/bin/sh", {
      args: ["-c", command],
      input: opts.input,
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(onStdout !== undefined ? { onStdout } : {}),
    });
    const tail = `${pending}${decoder.end()}`.trim();
    if (tail !== "") opts.onLine?.(tail);
    return {
      code: res.code,
      stdout: res.stdout.toString("utf8"),
      stderr: execStderr(res),
      timedOut: res.timedOut,
    };
  }

  /**
   * Opens a duplex stream to the remote App listener:
   * - `"direct-tls"`: dials pinned PQ TLS 1.3 directly to `url` (co-hosted single-port App).
   * - `"forward"`: opens a raw loopback TCP tunnel to `127.0.0.1:<remotePort>` via `/api/v1/sys/forward`.
   */
  dial(
    remotePort: number,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<Duplex> {
    if (this.closed) return Promise.reject(new Error("SysClient is closed"));
    if (opts.signal?.aborted === true) return Promise.reject(new Error("aborted"));
    const timeoutMs = opts.timeoutMs ?? DEFAULT_DIAL_TIMEOUT_MS;

    if (this.appTransport === "direct-tls") {
      return new Promise((resolve, reject) => {
        const socket = tls.connect({
          host: this.hostname,
          port: this.port,
          ...this.tlsOpts,
        });
        this.trackStream(socket);
        let settled = false;
        const cleanup = () => {
          clearTimeout(timer);
          opts.signal?.removeEventListener("abort", onAbort);
          socket.off("secureConnect", onConnect);
          socket.off("error", onError);
          socket.off("close", onEarlyClose);
        };
        const fail = (err: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          socket.on("error", () => {});
          socket.destroy();
          reject(err);
        };
        const onConnect = () => {
          if (settled) return;
          if (this.closed || opts.signal?.aborted === true) {
            fail(new Error(this.closed ? "SysClient is closed" : "aborted"));
            return;
          }
          settled = true;
          cleanup();
          resolve(socket);
        };
        const onError = (err: Error) => fail(err);
        const onEarlyClose = () => fail(new Error("Sys TLS socket closed before handshake"));
        const onAbort = () => fail(new Error("aborted"));
        const timer = setTimeout(() => fail(new Error("Sys TLS dial timed out")), timeoutMs);
        timer.unref();
        opts.signal?.addEventListener("abort", onAbort, { once: true });
        socket.once("secureConnect", onConnect);
        socket.once("error", onError);
        socket.once("close", onEarlyClose);
      });
    }

    const params = new URLSearchParams({ port: String(remotePort) });
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl("/api/v1/sys/forward", params), {
        ...this.tlsOpts,
        headers: this.authHeaders(),
      });
      this.trackWs(ws);
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
        ws.off("open", onOpen);
        ws.off("error", onError);
        ws.off("close", onEarlyClose);
      };
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        ws.on("error", () => {});
        ws.terminate();
        reject(err);
      };
      const onError = (err: Error) => fail(err);
      const onEarlyClose = (code: number) =>
        fail(new Error(`Sys forward closed before open (${code})`));
      const onAbort = () => fail(new Error("aborted"));
      const onOpen = () => {
        if (settled) return;
        if (this.closed || opts.signal?.aborted === true) {
          fail(new Error(this.closed ? "SysClient is closed" : "aborted"));
          return;
        }
        settled = true;
        cleanup();
        const duplex = this.trackStream(adaptDuplexForHttpAgent(ws, createWebSocketStream(ws)));
        resolve(duplex);
      };
      const timer = setTimeout(() => fail(new Error("Sys forward dial timed out")), timeoutMs);
      timer.unref();
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      ws.once("open", onOpen);
      ws.once("error", onError);
      ws.once("close", onEarlyClose);
    });
  }

  /** Returns an `http.Agent` whose connections dial `127.0.0.1:<remotePort>`. */
  agent(remotePort: number, signal?: AbortSignal): http.Agent {
    const agent = new http.Agent({ keepAlive: false });
    if (signal !== undefined) destroyAgentOnAbort(signal, agent);
    (agent as unknown as { createConnection: unknown }).createConnection = (
      _options: unknown,
      callback: (err: Error | null, socket?: Duplex) => void,
    ) => {
      this.dial(remotePort, signal !== undefined ? { signal } : undefined).then(
        (stream) => callback(null, stream),
        (err: unknown) => callback(err instanceof Error ? err : new Error(String(err))),
      );
    };
    return agent;
  }

  /** Closes the HTTPS agent and terminates all active control WebSockets and dialed streams. */
  close(): void {
    this.closed = true;
    this.httpAgent.destroy();
    for (const ws of [...this.activeWs]) ws.terminate();
    this.activeWs.clear();
    for (const stream of [...this.activeStreams]) stream.destroy();
    this.activeStreams.clear();
  }
}
