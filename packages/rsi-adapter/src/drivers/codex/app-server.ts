/**
 * Bounded stdio JSON-RPC 2.0 client for `codex app-server`. Performs initialize/initialized
 * handshake (serialized via an in-flight promise lock), decodes lines from raw Buffers to avoid
 * split UTF-8 corruption, enforces per-RPC deadlines and 64 MiB line limits, caps stderr
 * capture, tears down the full process tree on close, and routes threads >= 4 MiB (or unknown
 * size) directly to paginated `thread/turns/list`.
 *
 * The process is spawned through `executable.ts`, so an npm `codex.cmd` shim works the same as a
 * native `codex.exe`.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  findCodexExecutable,
  resolveCodexCommand,
  spawnCodex,
  type CodexExecutablePlan,
} from "./executable.js";

export const DEFAULT_APP_SERVER_RPC_TIMEOUT_MS = 15_000;
export const DEFAULT_SOFT_READ_THRESHOLD_BYTES = 4 * 1024 * 1024;
export const MAX_RPC_LINE_BYTES = 64 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const MAX_TURN_PAGES = 10_000;

export interface CodexAppServerOptions {
  /** A ready spawn plan; wins over `command`. */
  executable?: CodexExecutablePlan;
  /** The CLI program or an explicit path. Resolved through `executable.ts` before spawning. */
  command?: string;
  args?: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  rpcTimeoutMs?: number;
  softThresholdBytes?: number;
}

export interface CodexThreadSummary {
  id: string;
  cwd?: string;
  cliVersion?: string;
  createdAt?: string | number;
  updatedAt?: string | number;
  source?: string;
  modelProvider?: string;
  model?: string;
}

export interface CodexTurn {
  id: string;
  timestamp?: string | number;
  startedAt?: string | number;
  completedAt?: string | number;
  items: readonly Record<string, unknown>[];
  tokenUsage?: Record<string, unknown>;
}

export interface CodexThreadData extends CodexThreadSummary {
  turns?: readonly CodexTurn[];
}

export interface AdaptiveThreadReadResult {
  thread: CodexThreadData;
  pathUsed: "thread_read" | "paginated_turns";
  rawBytes: number;
}

interface PendingRpc {
  resolve: (value: { result: unknown; rawBytes: number }) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

async function killProcessTree(child: ChildProcessWithoutNullStreams): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || child.killed) return;
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      try {
        const killer = spawn("taskkill", ["/T", "/F", "/PID", String(pid)], {
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("error", () => resolve());
        killer.on("close", () => resolve());
      } catch {
        resolve();
      }
    });
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Process group may already be gone; fall through to direct kill.
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Process already exited.
  }
}

export class CodexAppServerClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRpc>();
  private readonly rpcTimeoutMs: number;
  private readonly softThresholdBytes: number;
  private nextId = 1;
  private closed = false;
  private exited = false;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private fatalError: Error | null = null;
  private lineChunks: Buffer[] = [];
  private lineBytes = 0;
  private stderrChunks: Buffer[] = [];
  private stderrBytes = 0;

  constructor(private readonly options: CodexAppServerOptions = {}) {
    this.rpcTimeoutMs = options.rpcTimeoutMs ?? DEFAULT_APP_SERVER_RPC_TIMEOUT_MS;
    this.softThresholdBytes = options.softThresholdBytes ?? DEFAULT_SOFT_READ_THRESHOLD_BYTES;
    const plan = resolveAppServerPlan(options);
    const args = options.args ?? ["app-server"];
    this.child = spawnCodex(
      plan,
      {
        cwd: options.cwd,
        env: options.env,
        shell: false,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
      [...args],
    );

    this.child.stdout.on("data", (chunk: Buffer) => this.onStdoutChunk(chunk));
    this.child.stderr.on("data", (chunk: Buffer) => this.onStderrChunk(chunk));
    this.child.stdin.on("error", (err) => this.recordFatal(err));
    this.child.on("error", (err) => this.recordFatal(err));
    this.child.on("close", (code, signal) => {
      this.exited = true;
      if (!this.closed) {
        const stderrNote = this.stderrSummary();
        const err =
          this.fatalError ??
          new Error(
            `codex app-server exited unexpectedly (code=${String(code)}, signal=${String(signal)})${stderrNote ? `: ${stderrNote}` : ""}`,
          );
        this.recordFatal(err);
      }
      this.closed = true;
    });
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise !== null) return this.initPromise;
    this.initPromise = (async () => {
      await this.request("initialize", {
        clientInfo: {
          name: "penguin-rsi-adapter",
          title: "Penguin RSI Adapter",
          version: "0.2.20",
        },
        capabilities: { experimentalApi: true },
      });
      await this.notify("initialized", {});
      this.initialized = true;
    })().catch((err) => {
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  async listThreads(opts: { cursor?: string; limit?: number } = {}): Promise<{
    threads: CodexThreadSummary[];
    nextCursor: string | null;
  }> {
    await this.initialize();
    const { result } = await this.request("thread/list", {
      ...(opts.cursor !== undefined ? { cursor: opts.cursor } : {}),
      ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    });
    const res = isRecord(result) ? result : {};
    const rawThreads = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.threads)
        ? res.threads
        : [];
    const nextCursor =
      typeof res.nextCursor === "string" && res.nextCursor !== "" ? res.nextCursor : null;
    return {
      threads: rawThreads.filter(isRecord).map(toThreadSummary),
      nextCursor,
    };
  }

  async readThread(
    threadId: string,
    opts: { includeTurns?: boolean } = {},
  ): Promise<{ thread: CodexThreadData; rawBytes: number }> {
    await this.initialize();
    const { result, rawBytes } = await this.request("thread/read", {
      threadId,
      includeTurns: opts.includeTurns ?? true,
    });
    const res = isRecord(result) ? result : {};
    const rawThread = isRecord(res.thread) ? res.thread : res;
    return { thread: toThreadData(rawThread), rawBytes };
  }

  async listThreadTurns(
    threadId: string,
    opts: { cursor?: string; limit?: number } = {},
  ): Promise<{ turns: CodexTurn[]; nextCursor: string | null; rawBytes: number }> {
    await this.initialize();
    const { result, rawBytes } = await this.request("thread/turns/list", {
      threadId,
      itemsView: "full",
      sortDirection: "asc",
      ...(opts.cursor !== undefined ? { cursor: opts.cursor } : {}),
      ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    });
    const res = isRecord(result) ? result : {};
    const rawTurns = Array.isArray(res.turns) ? res.turns : Array.isArray(res.data) ? res.data : [];
    const nextCursor =
      typeof res.nextCursor === "string" && res.nextCursor !== "" ? res.nextCursor : null;
    return {
      turns: rawTurns.filter(isRecord).map(toTurn),
      nextCursor,
      rawBytes,
    };
  }

  async readThreadAdaptive(
    threadId: string,
    opts: { knownFileBytes?: number; softThresholdBytes?: number; turnPageSize?: number } = {},
  ): Promise<AdaptiveThreadReadResult> {
    const threshold = opts.softThresholdBytes ?? this.softThresholdBytes;
    if (opts.knownFileBytes === undefined || opts.knownFileBytes < threshold) {
      const full = await this.readThread(threadId, { includeTurns: true });
      if (full.rawBytes <= threshold) {
        return { thread: full.thread, pathUsed: "thread_read", rawBytes: full.rawBytes };
      }
    }

    // Known >= threshold or full thread/read exceeded threshold: read metadata + paginated turns.
    const meta = await this.readThread(threadId, { includeTurns: false });
    const turns: CodexTurn[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    let totalTurnBytes = meta.rawBytes;

    for (let page = 0; page < MAX_TURN_PAGES; page++) {
      const batch = await this.listThreadTurns(threadId, {
        ...(cursor !== undefined ? { cursor } : {}),
        limit: opts.turnPageSize ?? 50,
      });
      turns.push(...batch.turns);
      totalTurnBytes += batch.rawBytes;
      if (batch.nextCursor === null) {
        return {
          thread: { ...meta.thread, turns },
          pathUsed: "paginated_turns",
          rawBytes: totalTurnBytes,
        };
      }
      if (batch.turns.length === 0) {
        throw new Error(
          `thread/turns/list returned empty page with non-null nextCursor for ${threadId}`,
        );
      }
      if (seenCursors.has(batch.nextCursor)) {
        throw new Error(
          `thread/turns/list cursor cycle detected (${batch.nextCursor}) for ${threadId}`,
        );
      }
      seenCursors.add(batch.nextCursor);
      cursor = batch.nextCursor;
    }
    throw new Error(`thread/turns/list exceeded ${MAX_TURN_PAGES} pages for ${threadId}`);
  }

  async listHooks(): Promise<unknown> {
    await this.initialize();
    const { result } = await this.request("hooks/list", {});
    return result;
  }

  async close(): Promise<void> {
    if (this.closed && this.exited) return;
    this.closed = true;
    this.rejectAll(this.fatalError ?? new Error("codex app-server client closed"));
    try {
      this.child.stdin.end();
    } catch {
      // Ignore closed pipe.
    }
    if (this.exited || this.child.exitCode !== null || this.child.signalCode !== null) {
      this.exited = true;
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        clearTimeout(hardTimer);
        resolve();
      };
      this.child.once("close", () => {
        this.exited = true;
        done();
      });
      const killTimer = setTimeout(() => {
        void killProcessTree(this.child);
      }, 250);
      const hardTimer = setTimeout(done, 2_000);
    });
  }

  private recordFatal(err: Error): void {
    if (this.fatalError === null) this.fatalError = err;
    this.closed = true;
    this.rejectAll(this.fatalError);
  }

  private request(
    method: string,
    params: Record<string, unknown>,
  ): Promise<{ result: unknown; rawBytes: number }> {
    if (this.fatalError !== null) return Promise.reject(this.fatalError);
    if (this.closed) {
      return Promise.reject(new Error(`codex app-server closed before ${method}`));
    }
    const id = this.nextId++;
    const line = `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`codex app-server RPC ${method} timed out after ${this.rpcTimeoutMs}ms`));
      }, this.rpcTimeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.child.stdin.write(line, (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(this.fatalError ?? err);
        }
      });
    });
  }

  private notify(method: string, params: Record<string, unknown>): Promise<void> {
    if (this.fatalError !== null) return Promise.reject(this.fatalError);
    if (this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`, (err) => {
        if (err) reject(this.fatalError ?? err);
        else resolve();
      });
    });
  }

  private onStdoutChunk(chunk: Buffer): void {
    this.lineBytes += chunk.length;
    if (this.lineBytes > MAX_RPC_LINE_BYTES) {
      this.recordFatal(new Error(`codex app-server response exceeded ${MAX_RPC_LINE_BYTES} bytes`));
      void this.close();
      return;
    }

    let searchStart = 0;
    while (searchStart < chunk.length) {
      const nl = chunk.indexOf(0x0a, searchStart);
      if (nl === -1) {
        this.lineChunks.push(Buffer.from(chunk.subarray(searchStart)));
        return;
      }
      this.lineChunks.push(Buffer.from(chunk.subarray(searchStart, nl)));
      const fullLineBuf =
        this.lineChunks.length === 1 ? this.lineChunks[0]! : Buffer.concat(this.lineChunks);
      this.lineChunks = [];
      const rawBytes = fullLineBuf.length;
      const line = fullLineBuf.toString("utf8").replace(/\r$/, "").trim();
      searchStart = nl + 1;
      if (line !== "") {
        this.handleRpcLine(line, rawBytes);
      }
    }
    this.lineBytes = this.lineChunks.reduce((sum, b) => sum + b.length, 0);
  }

  private handleRpcLine(line: string, rawBytes: number): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(parsed) || typeof parsed.id !== "number") return;
    const entry = this.pending.get(parsed.id);
    if (entry === undefined) return;
    this.pending.delete(parsed.id);
    clearTimeout(entry.timer);
    if (isRecord(parsed.error)) {
      const msg =
        typeof parsed.error.message === "string"
          ? parsed.error.message
          : `RPC ${entry.method} failed`;
      entry.reject(new Error(msg));
      return;
    }
    entry.resolve({ result: parsed.result ?? {}, rawBytes });
  }

  private onStderrChunk(chunk: Buffer): void {
    if (this.stderrBytes >= MAX_STDERR_BYTES) return;
    const slice =
      this.stderrBytes + chunk.length <= MAX_STDERR_BYTES
        ? chunk
        : chunk.subarray(0, MAX_STDERR_BYTES - this.stderrBytes);
    this.stderrChunks.push(Buffer.from(slice));
    this.stderrBytes += slice.length;
  }

  private stderrSummary(): string {
    if (this.stderrChunks.length === 0) return "";
    return Buffer.concat(this.stderrChunks).toString("utf8").trim();
  }

  private rejectAll(reason: unknown): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(reason);
      this.pending.delete(id);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * An explicit plan wins; otherwise the PATH (or `CODEX_BIN`) is resolved once. `where codex` on
 * Windows may answer with the extensionless npm shell wrapper, so the resolved path always goes
 * through `resolveCodexCommand`'s launcher rules before a spawn plan is produced.
 */
function resolveAppServerPlan(options: CodexAppServerOptions): CodexExecutablePlan {
  if (options.executable !== undefined) return options.executable;
  const executable = findCodexExecutable(options.command, options.env ?? process.env);
  return resolveCodexCommand(executable, { env: options.env });
}

function toThreadSummary(raw: Record<string, unknown>): CodexThreadSummary {
  const id =
    typeof raw.id === "string" && raw.id !== ""
      ? raw.id
      : typeof raw.threadId === "string"
        ? raw.threadId
        : "";
  return {
    id,
    ...(typeof raw.cwd === "string" ? { cwd: raw.cwd } : {}),
    ...(typeof raw.cliVersion === "string"
      ? { cliVersion: raw.cliVersion }
      : typeof raw.cli_version === "string"
        ? { cliVersion: raw.cli_version }
        : {}),
    ...(raw.createdAt !== undefined
      ? { createdAt: raw.createdAt as string | number }
      : raw.created_at !== undefined
        ? { createdAt: raw.created_at as string | number }
        : {}),
    ...(raw.updatedAt !== undefined
      ? { updatedAt: raw.updatedAt as string | number }
      : raw.updated_at !== undefined
        ? { updatedAt: raw.updated_at as string | number }
        : {}),
    ...(typeof raw.source === "string" ? { source: raw.source } : {}),
    ...(typeof raw.modelProvider === "string"
      ? { modelProvider: raw.modelProvider }
      : typeof raw.model_provider === "string"
        ? { modelProvider: raw.model_provider }
        : {}),
    ...(typeof raw.model === "string" ? { model: raw.model } : {}),
  };
}

function toTurn(raw: Record<string, unknown>, idx: number): CodexTurn {
  const id = typeof raw.id === "string" && raw.id !== "" ? raw.id : `turn-${idx}`;
  const rawItems = Array.isArray(raw.items) ? raw.items.filter(isRecord) : [];
  return {
    id,
    ...(raw.timestamp !== undefined ? { timestamp: raw.timestamp as string | number } : {}),
    ...(raw.startedAt !== undefined
      ? { startedAt: raw.startedAt as string | number }
      : raw.started_at !== undefined
        ? { startedAt: raw.started_at as string | number }
        : {}),
    ...(raw.completedAt !== undefined
      ? { completedAt: raw.completedAt as string | number }
      : raw.completed_at !== undefined
        ? { completedAt: raw.completed_at as string | number }
        : {}),
    items: rawItems,
    ...(isRecord(raw.tokenUsage)
      ? { tokenUsage: raw.tokenUsage }
      : isRecord(raw.token_usage)
        ? { tokenUsage: raw.token_usage }
        : {}),
  };
}

function toThreadData(raw: Record<string, unknown>): CodexThreadData {
  const summary = toThreadSummary(raw);
  const rawTurns = Array.isArray(raw.turns) ? raw.turns.filter(isRecord) : undefined;
  return {
    ...summary,
    ...(rawTurns !== undefined ? { turns: rawTurns.map(toTurn) } : {}),
  };
}
