/**
 * Minimal client for the TLS 1.3 Sys-over-HTTP/WS control surface (`/api/v1/sys/*`),
 * implementing Kubernetes `v5.channel.k8s.io` process execution and raw TCP forwarding
 * without any SSH dependency.
 */
import http from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import { StringDecoder } from "node:string_decoder";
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

export interface SysEndpoint {
  /** Base HTTPS origin, e.g. `https://127.0.0.1:8443`. */
  url: string;
  /** PEM-encoded pinned server certificate (P-384 / ML-DSA-65). */
  certPem: string;
  /** Bearer token from bootstrap. */
  token: string;
  /** Optional `Host` header override (defaults to the URL host). */
  hostHeader?: string;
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

interface K8sStatus {
  status?: string;
  reason?: string;
  message?: string;
  details?: { causes?: Array<{ reason?: string; message?: string }> };
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function parseK8sStatus(raw: string): { code: number; error?: string } {
  if (raw === "") return { code: 1, error: "remote exec closed without status" };
  let status: K8sStatus;
  try {
    status = JSON.parse(raw) as K8sStatus;
  } catch {
    return { code: 1, error: `malformed remote status: ${raw}` };
  }
  if (status.status === "Success") return { code: 0 };
  if (status.status === "Failure" && status.reason === "NonZeroExitCode") {
    const cause = status.details?.causes?.find((c) => c.reason === "ExitCode");
    const parsed = cause?.message !== undefined ? Number.parseInt(cause.message, 10) : Number.NaN;
    if (Number.isInteger(parsed)) return { code: parsed };
  }
  return { code: 1, error: status.message ?? "remote exec failed" };
}

function execStderr(res: SysSpawnResult): string {
  const text = res.stderr.toString("utf8");
  if (res.error === undefined) return text;
  return text === "" ? res.error : `${text}\n${res.error}`;
}

export class SysClient implements MachineEndpoint {
  readonly address: string;
  private readonly baseUrl: URL;
  private readonly hostHeader: string;
  private readonly token: string;
  private readonly tlsOpts: {
    ca: string;
    minVersion: "TLSv1.3";
    maxVersion: "TLSv1.3";
    ecdhCurve: string;
    ciphers: string;
    rejectUnauthorized: true;
  };
  private readonly httpAgent: https.Agent;

  constructor(endpoint: SysEndpoint) {
    const parsed = new URL(endpoint.url);
    if (parsed.protocol !== "https:") {
      throw new Error(`SysClient requires an https:// URL (got ${parsed.protocol})`);
    }
    this.baseUrl = parsed;
    this.hostHeader = endpoint.hostHeader ?? parsed.host;
    this.token = endpoint.token;
    this.address = `sys:${parsed.host}`;
    this.tlsOpts = {
      ca: endpoint.certPem,
      minVersion: "TLSv1.3",
      maxVersion: "TLSv1.3",
      ecdhCurve: SYS_TLS_GROUPS,
      ciphers: SYS_TLS_CIPHERS,
      rejectUnauthorized: true,
    };
    this.httpAgent = new https.Agent({ ...this.tlsOpts, keepAlive: true });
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

  /** Sends an authenticated HTTPS request over the pinned PQ TLS 1.3 keep-alive agent. */
  request(
    method: string,
    pathname: string,
    opts: { body?: Buffer | string; headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<{ status: number; body: Buffer }> {
    const target = new URL(pathname, this.baseUrl);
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
          hostname: target.hostname,
          port: target.port || 443,
          path: `${target.pathname}${target.search}`,
          method,
          agent: this.httpAgent,
          headers,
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
      if (opts.signal?.aborted === true) {
        resolve({
          code: 1,
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          timedOut: false,
          error: "aborted",
        });
        return;
      }

      const ws = new WebSocket(this.wsUrl("/api/v1/sys/spawn", params), [K8S_CHANNEL_V5_PROTOCOL], {
        ...this.tlsOpts,
        headers: this.authHeaders(),
      });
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
  async exec(command: string): Promise<ExecResult> {
    const res = await this.spawn("/bin/sh", { args: ["-c", command] });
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
    opts: { input: Buffer; onLine?: (line: string) => void; timeoutMs?: number },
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

  /** Opens a raw loopback TCP tunnel to `127.0.0.1:<remotePort>` via `/api/v1/sys/forward`. */
  dial(remotePort: number): Promise<Duplex> {
    const params = new URLSearchParams({ port: String(remotePort) });
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl("/api/v1/sys/forward", params), {
        ...this.tlsOpts,
        headers: this.authHeaders(),
      });
      const onError = (err: Error) => {
        ws.off("open", onOpen);
        ws.off("close", onEarlyClose);
        reject(err);
      };
      const onEarlyClose = (code: number) => {
        ws.off("open", onOpen);
        ws.off("error", onError);
        reject(new Error(`Sys forward closed before open (${code})`));
      };
      const onOpen = () => {
        ws.off("error", onError);
        ws.off("close", onEarlyClose);
        resolve(createWebSocketStream(ws));
      };
      ws.once("open", onOpen);
      ws.once("error", onError);
      ws.once("close", onEarlyClose);
    });
  }

  /** Returns an `http.Agent` whose connections dial `127.0.0.1:<remotePort>` via `/forward`. */
  agent(remotePort: number, signal?: AbortSignal): http.Agent {
    const agent = new http.Agent({ keepAlive: false });
    if (signal !== undefined) {
      signal.addEventListener("abort", () => agent.destroy(), { once: true });
    }
    (agent as unknown as { createConnection: unknown }).createConnection = (
      _options: unknown,
      callback: (err: Error | null, socket?: Duplex) => void,
    ) => {
      if (signal?.aborted === true) {
        callback(new Error("aborted"));
        return;
      }
      this.dial(remotePort).then(
        (stream) => {
          if (signal?.aborted === true) {
            stream.destroy();
            callback(new Error("aborted"));
            return;
          }
          callback(null, stream);
        },
        (err: unknown) => callback(err instanceof Error ? err : new Error(String(err))),
      );
    };
    return agent;
  }

  /** Releases idle keep-alive sockets held by this client. */
  close(): void {
    this.httpAgent.destroy();
  }
}
