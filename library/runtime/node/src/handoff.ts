import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const HANDOFF_ROLE_ENV = "PENGUIN_HANDOFF_ROLE";
export const RUNTIME_VERSION_ENV = "PENGUIN_RUNTIME_VERSION";
export const HMR_LAYER_VERSION_ENV = "PENGUIN_HMR_LAYER_VERSION";
export const HMR_LAYER_ENTRY_ENV = "PENGUIN_HMR_LAYER_ENTRY";
export const HMR_PROTOCOL_VERSION = 1;

const PARK_TTL_MS = 30_000;

/**
 * PRFC-0012 §4 Pointer-Only Handoff Record:
 * Strictly O(1) control-plane coordinates (~250 bytes), mode 0600, short TTL, unconditionally
 * deleted on consumption or expiry. Never serializes durable state (SQLite, traces, PTYs).
 */
export interface ParkPointer {
  version: 1;
  generation: number;
  host: string;
  port: number;
  root: string;
  fromPid: number;
  runtimeVersion: string;
  hmrLayerVersion: string;
  /** Managed runtime dir replaced by this handoff, cleaned up by P1 after P0 exits (PRFC-0012 §7). */
  replacedRuntimeDir?: string;
  createdAt: string;
  expiresAt: number;
}

export type HandoffIpcMessage =
  | {
      type: "prewarm_ready";
      pid: number;
      runtimeVersion: string;
      hmrLayerVersion: string;
    }
  | { type: "bind_now"; parkPath: string }
  | { type: "bound_ok"; pid: number; port: number }
  | { type: "bind_fail"; reason: string };

/**
 * PRFC-0012 §5 GUI Supervision Coordination:
 * When running under a GUI bootloader/runtime supervisor (e.g., `library/bootloader/electron`),
 * P0 notifies the supervisor of the verified successor before exiting so lifecycle tracking
 * transfers cleanly instead of triggering a false crash-recovery respawn.
 */
export interface GuiSupervisorTransferNotice {
  type: "handoff_transferred";
  fromPid: number;
  toPid: number;
  port: number;
  runtimeVersion: string;
  hmrLayerVersion: string;
}

export interface GuiSupervisorCoordinator {
  notifyTransferred(notice: GuiSupervisorTransferNotice): void | Promise<void>;
}

/** Parses a PRFC-0012 §5 GUI supervision transfer notice sent over IPC / utilityProcess port. */
export function parseGuiSupervisorTransferNotice(
  frame: unknown,
): GuiSupervisorTransferNotice | null {
  if (!frame || typeof frame !== "object") return null;
  const obj = frame as Record<string, unknown>;
  if (
    obj.type !== "handoff_transferred" ||
    typeof obj.fromPid !== "number" ||
    typeof obj.toPid !== "number" ||
    typeof obj.port !== "number" ||
    typeof obj.runtimeVersion !== "string" ||
    typeof obj.hmrLayerVersion !== "string"
  ) {
    return null;
  }
  return {
    type: "handoff_transferred",
    fromPid: obj.fromPid,
    toPid: obj.toPid,
    port: obj.port,
    runtimeVersion: obj.runtimeVersion,
    hmrLayerVersion: obj.hmrLayerVersion,
  };
}

export function writeParkPointer(
  root: string,
  info: Omit<ParkPointer, "version" | "createdAt" | "expiresAt">,
  ttlMs: number = PARK_TTL_MS,
): string {
  const dir = path.join(root, "hmr");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const payload: ParkPointer = {
    version: 1,
    ...info,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + ttlMs,
  };
  const filePath = path.join(dir, `park-${randomUUID()}.json`);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return filePath;
}

/** Reads, validates, and immediately unlinks `park.json` so zero stale files remain. */
export function consumeParkPointer(parkPath: string): ParkPointer {
  let raw: string;
  try {
    raw = fs.readFileSync(parkPath, "utf8");
  } finally {
    try {
      fs.unlinkSync(parkPath);
    } catch {
      // Best-effort cleanup even on malformed/missing files.
    }
  }
  const parsed = JSON.parse(raw) as Partial<ParkPointer>;
  if (
    parsed.version !== 1 ||
    typeof parsed.host !== "string" ||
    typeof parsed.port !== "number" ||
    typeof parsed.root !== "string" ||
    typeof parsed.expiresAt !== "number"
  ) {
    throw new Error("Invalid park.json pointer payload");
  }
  if (Date.now() > parsed.expiresAt) {
    throw new Error("park.json pointer expired before consumption");
  }
  return parsed as ParkPointer;
}

export function isHandoffSuccessor(): boolean {
  return process.env[HANDOFF_ROLE_ENV] === "successor" && typeof process.send === "function";
}

export function signalPrewarmReady(runtimeVersion: string, hmrLayerVersion: string): void {
  const msg: HandoffIpcMessage = {
    type: "prewarm_ready",
    pid: process.pid,
    runtimeVersion,
    hmrLayerVersion,
  };
  process.send?.(msg);
}

export function waitForBindNow(timeoutMs: number = 30_000): Promise<ParkPointer> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for bind_now (${timeoutMs}ms)`));
    }, timeoutMs);

    const onMessage = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const msg = raw as Partial<HandoffIpcMessage>;
      if (msg.type !== "bind_now" || typeof msg.parkPath !== "string") return;
      cleanup();
      try {
        resolve(consumeParkPointer(msg.parkPath));
      } catch (err) {
        reject(err);
      }
    };
    const onDisconnect = () => {
      cleanup();
      reject(new Error("Predecessor disconnected before sending bind_now"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      process.off("message", onMessage);
      process.off("disconnect", onDisconnect);
    };
    process.on("message", onMessage);
    process.on("disconnect", onDisconnect);
  });
}

export function signalBoundOk(port: number): void {
  const msg: HandoffIpcMessage = { type: "bound_ok", pid: process.pid, port };
  process.send?.(msg);
  process.disconnect?.();
}

export function signalBindFail(reason: string): void {
  const msg: HandoffIpcMessage = { type: "bind_fail", reason };
  process.send?.(msg);
  process.disconnect?.();
}

export interface PrewarmOptions {
  runtimeBin: string;
  hmrLayerEntry: string;
  runtimeVersion: string;
  hmrLayerVersion: string;
  env: NodeJS.ProcessEnv;
  cwd?: string;
  logFile?: string;
  prewarmTimeoutMs?: number;
}

export interface PrewarmedSuccessor {
  child: ChildProcess;
  pid: number;
  runtimeVersion: string;
  hmrLayerVersion: string;
  prewarmMs: number;
  stderrTail: () => string;
  abort: () => void;
}

export interface TransferResult {
  ok: boolean;
  pid?: number;
  port?: number;
  portGapMs: number;
  reason?: string;
}

/**
 * PRFC-0012 Scheme A Stage 1 (Prewarm): spawns P1 on the target runtime + HMR layer WITHOUT
 * releasing P0's TCP port. Redirects P1's stdout/stderr to a file fd so P0 exiting never
 * causes EPIPE/SIGPIPE in P1.
 */
export function prewarmSuccessor(opts: PrewarmOptions): Promise<PrewarmedSuccessor> {
  const timeoutMs = opts.prewarmTimeoutMs ?? 30_000;
  const t0 = performance.now();

  return new Promise((resolve, reject) => {
    const childEnv: NodeJS.ProcessEnv = {
      ...opts.env,
      [HANDOFF_ROLE_ENV]: "successor",
      [RUNTIME_VERSION_ENV]: opts.runtimeVersion,
      [HMR_LAYER_VERSION_ENV]: opts.hmrLayerVersion,
      [HMR_LAYER_ENTRY_ENV]: opts.hmrLayerEntry,
    };

    const logPath =
      opts.logFile ??
      path.join(opts.env.PENGUIN_HOME ?? process.cwd(), "hmr", "runtime-handoff.log");
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    const logStartOffset = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
    const logFd = fs.openSync(logPath, "a");

    let child: ChildProcess;
    try {
      child = spawn(opts.runtimeBin, [opts.hmrLayerEntry], {
        cwd: opts.cwd ?? process.cwd(),
        env: childEnv,
        detached: true,
        stdio: ["ignore", logFd, logFd, "ipc"],
      });
    } finally {
      fs.closeSync(logFd);
    }

    const stderrTail = () => {
      try {
        const size = fs.statSync(logPath).size;
        if (size <= logStartOffset) return "";
        const len = Math.min(2000, size - logStartOffset);
        const buf = Buffer.alloc(len);
        const fd = fs.openSync(logPath, "r");
        try {
          fs.readSync(fd, buf, 0, len, size - len);
        } finally {
          fs.closeSync(fd);
        }
        return buf.toString("utf8");
      } catch {
        return "";
      }
    };

    const killChild = () => {
      try {
        if (child.pid && !child.killed) child.kill("SIGKILL");
      } catch {
        // Ignore already-exited child.
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      killChild();
      reject(new Error(`Successor prewarm timed out after ${timeoutMs}ms: ${stderrTail()}`));
    }, timeoutMs);

    const onError = (err: Error) => {
      cleanup();
      killChild();
      reject(new Error(`Failed to spawn successor: ${err.message}`));
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      reject(
        new Error(
          `Successor exited during prewarm (code=${code}, signal=${signal}): ${stderrTail()}`,
        ),
      );
    };
    const onMessage = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const msg = raw as Partial<HandoffIpcMessage>;
      if (msg.type !== "prewarm_ready" || typeof msg.pid !== "number") return;
      cleanup();
      resolve({
        child,
        pid: msg.pid,
        runtimeVersion: msg.runtimeVersion ?? opts.runtimeVersion,
        hmrLayerVersion: msg.hmrLayerVersion ?? opts.hmrLayerVersion,
        prewarmMs: Math.round((performance.now() - t0) * 10) / 10,
        stderrTail,
        abort: killChild,
      });
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("error", onError);
      child.off("exit", onExit);
      child.off("message", onMessage);
    };

    child.on("error", onError);
    child.on("exit", onExit);
    child.on("message", onMessage);
  });
}

export interface CompleteTransferOptions {
  successor: PrewarmedSuccessor;
  root: string;
  host: string;
  port: number;
  generation: number;
  fromRuntimeVersion: string;
  fromHmrLayerVersion: string;
  replacedRuntimeDir?: string;
  drainAndReleasePort: () => Promise<void>;
  rebindPort: () => Promise<void>;
  supervisor?: GuiSupervisorCoordinator;
  bindTimeoutMs?: number;
}

/**
 * PRFC-0012 Scheme A Stage 2 (Atomic transfer): drains P0, releases the TCP port, writes
 * pointer-only `park.json`, and signals P1 to bind. Notifies GUI supervisor when present.
 */
export async function completePrewarmedTransfer(
  opts: CompleteTransferOptions,
): Promise<TransferResult> {
  const timeoutMs = opts.bindTimeoutMs ?? 10_000;
  const { child } = opts.successor;
  const tGapStart = performance.now();

  await opts.drainAndReleasePort();

  const parkPath = writeParkPointer(opts.root, {
    generation: opts.generation,
    host: opts.host,
    port: opts.port,
    root: opts.root,
    fromPid: process.pid,
    runtimeVersion: opts.fromRuntimeVersion,
    hmrLayerVersion: opts.fromHmrLayerVersion,
    ...(opts.replacedRuntimeDir !== undefined
      ? { replacedRuntimeDir: opts.replacedRuntimeDir }
      : {}),
  });

  const outcome = await new Promise<
    { ok: true; pid: number; port: number } | { ok: false; reason: string }
  >((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve({ ok: false, reason: `Successor bind timed out after ${timeoutMs}ms` });
    }, timeoutMs);

    const onMessage = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const msg = raw as Partial<HandoffIpcMessage>;
      if (msg.type === "bound_ok" && typeof msg.pid === "number" && typeof msg.port === "number") {
        cleanup();
        resolve({ ok: true, pid: msg.pid, port: msg.port });
      } else if (msg.type === "bind_fail") {
        cleanup();
        resolve({ ok: false, reason: msg.reason ?? "bind_fail" });
      }
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      resolve({
        ok: false,
        reason: `Successor exited during bind (code=${code}, signal=${signal}): ${opts.successor.stderrTail()}`,
      });
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };
    child.on("message", onMessage);
    child.on("exit", onExit);

    try {
      child.send({ type: "bind_now", parkPath } satisfies HandoffIpcMessage);
    } catch (err) {
      cleanup();
      resolve({
        ok: false,
        reason: `Failed to send bind_now: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  const portGapMs = Math.round((performance.now() - tGapStart) * 10) / 10;

  if (outcome.ok) {
    if (opts.supervisor) {
      await opts.supervisor.notifyTransferred({
        type: "handoff_transferred",
        fromPid: process.pid,
        toPid: outcome.pid,
        port: outcome.port,
        runtimeVersion: opts.successor.runtimeVersion,
        hmrLayerVersion: opts.successor.hmrLayerVersion,
      });
    }
    if (child.connected) child.disconnect();
    child.unref();
    return { ok: true, pid: outcome.pid, port: outcome.port, portGapMs };
  }

  try {
    fs.unlinkSync(parkPath);
  } catch {
    // Already consumed or removed.
  }
  opts.successor.abort();
  await opts.rebindPort();
  return { ok: false, portGapMs, reason: outcome.reason };
}
