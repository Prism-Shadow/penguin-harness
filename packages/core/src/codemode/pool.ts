import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { loadCodemodeAssets, setCodemodeAssetsDir } from "./assets.js";
import type { DualClockBudget } from "./budget.js";
import {
  CODEMODE_PROTOCOL_VERSION,
  INT_FLAG_ABORTED,
  INT_FLAG_ACTIVE_JS_TIMEOUT,
  INT_FLAG_NONE,
  INT_FLAG_TERMINATE,
  INT_FLAG_WALL_CLOCK_TIMEOUT,
  INTERRUPT_KILL_GRACE_MS,
  MAX_ACTIVE_WORKERS,
  MAX_PARKED_WORKERS,
  errorFromInterruptFlag,
  validateWorkerToHostMessage,
  type CodemodeCatalogEntry,
  type CodemodeErrorPayload,
  type CodemodeWorkerData,
  type InterruptFlag,
  type ScriptResultMessage,
  type ToolCallMessage,
  type ToolResultMessage,
  type WorkerToHostMessage,
} from "./protocol.js";

export type WorkerLifecycleState =
  | "BOOTING"
  | "IDLE_WARM"
  | "ACTIVE_RUNNING"
  | "PARKED_WAITING_HOST"
  | "WAITING_ACTIVE_SLOT"
  | "TERMINATING"
  | "DEAD";

export interface CodemodeWorkerPoolOptions {
  maxActiveWorkers?: number;
  maxParkedWorkers?: number;
  maxWarmWorkers?: number;
  interruptKillGraceMs?: number;
  protocolVersionOverride?: number;
}

// The Server can load a second physical copy of core through pnpm's injected packages.
type PoolBudget = Pick<DualClockBudget, keyof DualClockBudget>;

export interface PoolExecutionRunRequest {
  runId: string;
  code: string;
  inputJson: string;
  catalog: readonly CodemodeCatalogEntry[];
  globalsJson?: string;
  maxToolCalls?: number;
  maxToolArgsBytes?: number;
  maxResultBytes?: number;
  budget: PoolBudget;
  signal?: AbortSignal;
  onToolCall: (
    call: ToolCallMessage,
    reply: (result: Omit<ToolResultMessage, "type" | "runId">) => void,
  ) => void;
  onConsoleChunk?: (chunk: string, truncated: boolean) => void;
}

export interface PoolExecutionRunOutcome {
  ok: boolean;
  status: "completed" | "aborted" | "fatal";
  resultJson?: string;
  error?: CodemodeErrorPayload & { stack?: string };
  detachedCallSeqs?: number[];
  activeJsMs: number;
  consoleTruncated: boolean;
  workerId: number;
}

interface ManagedWorker {
  readonly workerId: number;
  readonly assetGeneration: number;
  readonly worker: Worker;
  readonly interruptView: Int32Array;
  readonly exitPromise: Promise<number>;
  state: WorkerLifecycleState;
  tainted: boolean;
  onMessage: ((raw: unknown) => void) | null;
  onUnexpectedExit: ((code: number) => void) | null;
  onWorkerError: ((err: unknown) => void) | null;
  terminate(): Promise<number>;
}

interface SlotWaiter {
  runId: string;
  resolve: () => void;
  reject: (err: CodemodeErrorPayload) => void;
}

function resolveDefaultMaxActiveWorkers(): number {
  const envVal = process.env.PENGUIN_CODEMODE_MAX_ACTIVE_WORKERS;
  if (envVal) {
    const parsed = Number.parseInt(envVal, 10);
    if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 64) {
      return parsed;
    }
  }
  try {
    const totalMem = os.totalmem();
    if (totalMem > 0 && totalMem <= 2 * 1024 * 1024 * 1024) {
      return 2;
    }
  } catch {
    // ignore
  }
  return MAX_ACTIVE_WORKERS;
}

function resolveDefaultMaxParkedWorkers(): number {
  const envVal = process.env.PENGUIN_CODEMODE_MAX_PARKED_WORKERS;
  if (envVal) {
    const parsed = Number.parseInt(envVal, 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 256) {
      return parsed;
    }
  }
  try {
    const totalMem = os.totalmem();
    if (totalMem > 0 && totalMem <= 2 * 1024 * 1024 * 1024) {
      return 8;
    }
  } catch {
    // ignore
  }
  return MAX_PARKED_WORKERS;
}

/**
 * Process-level QuickJS-NG WASM Worker pool implementing the state machine:
 * BOOTING -> IDLE_WARM -> ACTIVE_RUNNING <-> PARKED_WAITING_HOST
 *                              |
 *                     WAITING_ACTIVE_SLOT -> ACTIVE_RUNNING
 *                              |
 *                     TERMINATING -> DEAD
 */
export class CodemodeWorkerPool {
  readonly maxActiveWorkers: number;
  readonly maxParkedWorkers: number;
  readonly maxWarmWorkers: number;
  readonly interruptKillGraceMs: number;
  private readonly protocolVersionOverride?: number;

  private nextWorkerId = 1;
  private activeSlotCount = 0;
  private peakActiveWorkers = 0;
  private capacityRejectedCount = 0;

  private readonly allWorkers = new Set<ManagedWorker>();
  private readonly idleWarmWorkers: ManagedWorker[] = [];
  private readonly parkedExecutions = new Set<string>();
  private readonly inFlightExecutions = new Set<string>();
  private readonly activeAbortControllers = new Map<string, () => void>();

  // High-priority resume queue for parked executions whose tool_result is ready
  private readonly resumeSlotQueue: SlotWaiter[] = [];
  // Normal queue for newly submitted executions waiting for an initial active slot
  private readonly initialSlotQueue: SlotWaiter[] = [];

  private disposed = false;
  private assetsDir: string | null = null;
  private assetGeneration = 0;

  constructor(options: CodemodeWorkerPoolOptions = {}) {
    this.maxActiveWorkers = options.maxActiveWorkers ?? resolveDefaultMaxActiveWorkers();
    this.maxParkedWorkers = options.maxParkedWorkers ?? resolveDefaultMaxParkedWorkers();
    this.maxWarmWorkers = options.maxWarmWorkers ?? this.maxActiveWorkers;
    this.interruptKillGraceMs = options.interruptKillGraceMs ?? INTERRUPT_KILL_GRACE_MS;
    this.protocolVersionOverride = options.protocolVersionOverride;
  }

  setAssetsDir(dir: string | null | undefined): void {
    const resolved = dir ? path.resolve(dir) : null;
    setCodemodeAssetsDir(resolved);
    if (this.assetsDir === resolved) return;
    this.assetsDir = resolved;
    this.assetGeneration++;
    // Runs already using the old Worker can finish, but subsequent runs use the new assets.
    for (const worker of this.idleWarmWorkers.splice(0)) void worker.terminate();
  }

  getStats(): {
    activeSlotCount: number;
    parkedCount: number;
    idleWarmCount: number;
    totalLiveWorkers: number;
    resumeQueueLength: number;
    initialQueueLength: number;
    peakActiveWorkers: number;
    capacityRejectedCount: number;
  } {
    return {
      activeSlotCount: this.activeSlotCount,
      parkedCount: this.parkedExecutions.size,
      idleWarmCount: this.idleWarmWorkers.length,
      totalLiveWorkers: this.allWorkers.size,
      resumeQueueLength: this.resumeSlotQueue.length,
      initialQueueLength: this.initialSlotQueue.length,
      peakActiveWorkers: this.peakActiveWorkers,
      capacityRejectedCount: this.capacityRejectedCount,
    };
  }

  async runExecution(request: PoolExecutionRunRequest): Promise<PoolExecutionRunOutcome> {
    const { runId, budget } = request;
    const failed = (error: CodemodeErrorPayload): PoolExecutionRunOutcome => ({
      ok: false,
      status: error.code === "aborted" ? "aborted" : "fatal",
      error,
      activeJsMs: budget.getActiveJsMs(),
      consoleTruncated: false,
      workerId: 0,
    });
    if (this.disposed) {
      return failed({ code: "sandbox_fault", message: "CodeMode worker pool has been disposed" });
    }
    if (request.signal?.aborted) return failed(errorFromInterruptFlag(INT_FLAG_ABORTED));

    const capacity = this.maxActiveWorkers + this.maxParkedWorkers;
    if (this.inFlightExecutions.size >= capacity) {
      this.capacityRejectedCount += 1;
      return failed({
        code: "sandbox_capacity_exhausted",
        message: `CodeMode sandbox capacity exhausted (${this.inFlightExecutions.size}/${capacity} concurrent executions)`,
      });
    }

    // The wall clock includes the initial queue and worker startup.
    const deadline = new AbortController();
    const signal = request.signal
      ? AbortSignal.any([request.signal, deadline.signal])
      : deadline.signal;
    budget.onTimeout(() => deadline.abort());
    this.inFlightExecutions.add(runId);
    try {
      budget.setJsState("queued_for_slot");
      let managed: ManagedWorker;
      let acquired = false;
      try {
        signal.throwIfAborted();
        await this.acquireInitialActiveSlot(runId, signal);
        acquired = true;
        signal.throwIfAborted();
        managed = await this.acquireOrBootWorker(signal);
        if (this.disposed) {
          await managed.terminate();
          throw { code: "aborted", message: "CodeMode worker pool disposed" };
        }
      } catch (err) {
        if (acquired) this.releaseActiveSlot();
        if (budget.hasWallClockTimedOut())
          return failed(errorFromInterruptFlag(INT_FLAG_WALL_CLOCK_TIMEOUT));
        if (signal.aborted) return failed(errorFromInterruptFlag(INT_FLAG_ABORTED));
        if (err && typeof err === "object" && "code" in err && "message" in err) {
          return failed(err as CodemodeErrorPayload);
        }
        return failed({
          code: "sandbox_fault",
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return await this.driveExecutionOnWorker(managed, { ...request, signal });
    } finally {
      this.inFlightExecutions.delete(request.runId);
      this.parkedExecutions.delete(request.runId);
      this.activeAbortControllers.delete(request.runId);
      request.budget.dispose();
    }
  }

  private async driveExecutionOnWorker(
    managed: ManagedWorker,
    request: PoolExecutionRunRequest,
  ): Promise<PoolExecutionRunOutcome> {
    const { runId, budget } = request;
    let interrupt: CodemodeErrorPayload | undefined;
    Atomics.store(managed.interruptView, 0, INT_FLAG_NONE);

    let holdingActiveSlot = true;
    let settled = false;
    let consoleTruncated = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let waitingResumeSlot = false;
    let hasUnresumedToolResult = false;
    let sliceYielded = false;

    return new Promise<PoolExecutionRunOutcome>((resolve) => {
      const finish = async (
        failure?: PoolExecutionRunOutcome["error"],
        msg?: ScriptResultMessage,
      ) => {
        if (settled) return;
        settled = true;
        if (killTimer !== null) clearTimeout(killTimer);
        request.signal?.removeEventListener("abort", onAbort);
        managed.onMessage = null;
        managed.onUnexpectedExit = null;
        managed.onWorkerError = null;
        this.removeWaiterFromQueue(this.resumeSlotQueue, runId);

        // Host cancellation and deadlines take precedence over any later script result.
        const error = interrupt ?? failure;
        const outcome: PoolExecutionRunOutcome = {
          ok: !error,
          status: !error ? "completed" : error.code === "aborted" ? "aborted" : "fatal",
          ...(error ? { error } : { resultJson: msg?.resultJson }),
          detachedCallSeqs: msg?.detachedCallSeqs,
          activeJsMs: Math.max(budget.getActiveJsMs(), Math.round(msg?.activeJsMs ?? 0)),
          consoleTruncated: consoleTruncated || Boolean(msg?.consoleTruncated),
          workerId: managed.workerId,
        };

        if (
          !error &&
          !this.disposed &&
          !managed.tainted &&
          managed.assetGeneration === this.assetGeneration &&
          managed.state === "ACTIVE_RUNNING" &&
          this.idleWarmWorkers.length < this.maxWarmWorkers
        ) {
          managed.state = "IDLE_WARM";
          managed.worker.unref();
          this.idleWarmWorkers.push(managed);
        } else {
          await managed.terminate();
        }
        if (holdingActiveSlot) this.releaseActiveSlot();
        this.parkedExecutions.delete(runId);
        resolve(outcome);
      };

      const triggerInterrupt = (flag: InterruptFlag) => {
        if (settled || interrupt) return;
        interrupt = errorFromInterruptFlag(flag);
        Atomics.store(managed.interruptView, 0, flag);
        if (sliceYielded) {
          void finish(interrupt);
          return;
        }
        // Give running QuickJS a short grace period to exit before terminating the worker.
        killTimer = setTimeout(() => void finish(interrupt), this.interruptKillGraceMs);
        killTimer.unref?.();
      };
      const onAbort = () => {
        if (budget.hasActiveJsTimedOut()) triggerInterrupt(INT_FLAG_ACTIVE_JS_TIMEOUT);
        else if (budget.hasWallClockTimedOut()) triggerInterrupt(INT_FLAG_WALL_CLOCK_TIMEOUT);
        else triggerInterrupt(INT_FLAG_ABORTED);
      };

      this.activeAbortControllers.set(runId, () => triggerInterrupt(INT_FLAG_TERMINATE));
      if (request.signal?.aborted) {
        sliceYielded = true;
        onAbort();
        return;
      }
      request.signal?.addEventListener("abort", onAbort, { once: true });

      const resumeSlice = () => {
        sliceYielded = false;
        hasUnresumedToolResult = false;
        managed.state = "ACTIVE_RUNNING";
        managed.worker.ref();
        budget.beginJsSlice();
        if (interrupt) {
          void finish(interrupt);
          return;
        }
        managed.worker.postMessage({ type: "resume_slice", runId });
      };

      const requestResumeSlice = () => {
        if (settled || !sliceYielded || waitingResumeSlot) {
          return;
        }
        if (holdingActiveSlot) {
          resumeSlice();
          return;
        }
        if (this.resumeSlotQueue.length >= this.maxParkedWorkers) {
          this.capacityRejectedCount += 1;
          void finish({
            code: "sandbox_capacity_exhausted",
            message: "CodeMode resume queue capacity exhausted",
          });
          return;
        }

        waitingResumeSlot = true;
        managed.state = "WAITING_ACTIVE_SLOT";
        budget.setJsState("queued_for_slot");
        if (settled) return;

        this.acquireResumeActiveSlot(runId)
          .then(() => {
            waitingResumeSlot = false;
            if (settled) {
              this.releaseActiveSlot();
              return;
            }
            this.parkedExecutions.delete(runId);
            holdingActiveSlot = true;
            resumeSlice();
          })
          .catch((err: CodemodeErrorPayload) => void finish(err));
      };

      managed.onUnexpectedExit = (exitCode) =>
        void finish({
          code: "worker_exited",
          message: `Sandbox worker exited unexpectedly with code ${exitCode} before script settled`,
        });

      managed.onWorkerError = (err) =>
        void finish({
          code: "sandbox_fault",
          message: `Sandbox worker error: ${err instanceof Error ? err.message : String(err)}`,
        });

      managed.onMessage = (raw: unknown) => {
        if (settled) return;
        const validated = validateWorkerToHostMessage(raw, runId);
        if (!validated.ok) {
          void finish({
            code: "sandbox_fault",
            message: `Invalid worker frame: ${validated.reason}`,
          });
          return;
        }

        const msg: WorkerToHostMessage = validated.message;
        switch (msg.type) {
          case "console_chunk": {
            consoleTruncated = consoleTruncated || msg.truncated;
            request.onConsoleChunk?.(msg.chunk, msg.truncated);
            break;
          }

          case "tool_call": {
            if (interrupt) return;
            request.onToolCall(msg, (replyPayload) => {
              if (settled) return;
              const toolResultMsg: ToolResultMessage = {
                type: "tool_result",
                runId,
                callSeq: replyPayload.callSeq,
                ok: replyPayload.ok,
                resultJson: replyPayload.resultJson,
                error: replyPayload.error,
              };
              hasUnresumedToolResult = true;
              managed.worker.postMessage(toolResultMsg);
              requestResumeSlice();
            });
            break;
          }

          case "yield_slice": {
            sliceYielded = true;
            budget.endJsSlice();
            if (interrupt) {
              void finish(interrupt);
              return;
            }

            // If parking is full, this admitted Worker keeps its active slot while waiting.
            if (this.parkedExecutions.size < this.maxParkedWorkers) {
              this.parkedExecutions.add(runId);
              managed.state = "PARKED_WAITING_HOST";
              managed.worker.unref();
              holdingActiveSlot = false;
              this.releaseActiveSlot();
            }
            if (hasUnresumedToolResult) {
              requestResumeSlice();
            }
            break;
          }

          case "script_result": {
            budget.endJsSlice();
            void finish(
              msg.ok
                ? undefined
                : (msg.error ?? { code: "script_error", message: "Sandbox script failed" }),
              msg,
            );
            break;
          }
          case "protocol_error": {
            void finish({
              code: msg.code || "sandbox_fault",
              message: msg.message || "Sandbox protocol error",
            });
            break;
          }
          case "worker_ready": {
            void finish({
              code: "sandbox_fault",
              message: "Unexpected duplicate worker_ready frame during execution",
            });
            break;
          }
        }
      };

      // Start initial active JS slice
      managed.state = "ACTIVE_RUNNING";
      managed.worker.ref();
      budget.beginJsSlice();
      if (interrupt) {
        void finish(interrupt);
        return;
      }
      managed.worker.postMessage({
        type: "execute_script",
        runId,
        code: request.code,
        inputJson: request.inputJson,
        catalog: request.catalog,
        globalsJson: request.globalsJson,
        ...(request.maxToolCalls !== undefined ? { maxToolCalls: request.maxToolCalls } : {}),
        ...(request.maxToolArgsBytes !== undefined
          ? { maxToolArgsBytes: request.maxToolArgsBytes }
          : {}),
        ...(request.maxResultBytes !== undefined ? { maxResultBytes: request.maxResultBytes } : {}),
      });
    });
  }

  private acquireInitialActiveSlot(runId: string, signal: AbortSignal): Promise<void> {
    if (this.activeSlotCount < this.maxActiveWorkers && this.resumeSlotQueue.length === 0) {
      this.incrementActiveSlot();
      return Promise.resolve();
    }

    if (this.maxParkedWorkers === 0) {
      this.capacityRejectedCount += 1;
      return Promise.reject({
        code: "sandbox_capacity_exhausted",
        message: `All ${this.maxActiveWorkers} active worker slots are busy and parked queue is 0`,
      } satisfies CodemodeErrorPayload);
    }

    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        this.removeWaiterFromQueue(this.initialSlotQueue, runId);
        reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.initialSlotQueue.push({
        runId,
        resolve: () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        },
        reject: (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
      });
    });
  }

  private acquireResumeActiveSlot(runId: string): Promise<void> {
    if (this.activeSlotCount < this.maxActiveWorkers) {
      this.incrementActiveSlot();
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      this.resumeSlotQueue.push({ runId, resolve, reject });
    });
  }

  private incrementActiveSlot(): void {
    this.activeSlotCount += 1;
    if (this.activeSlotCount > this.peakActiveWorkers) {
      this.peakActiveWorkers = this.activeSlotCount;
    }
  }

  private releaseActiveSlot(): void {
    this.activeSlotCount = Math.max(0, this.activeSlotCount - 1);
    while (this.activeSlotCount < this.maxActiveWorkers) {
      // High-priority resume queue always goes before new execution queue
      const waiter = this.resumeSlotQueue.shift() ?? this.initialSlotQueue.shift();
      if (!waiter) break;
      this.incrementActiveSlot();
      waiter.resolve();
    }
  }

  private removeWaiterFromQueue(queue: SlotWaiter[], runId: string): void {
    const idx = queue.findIndex((w) => w.runId === runId);
    if (idx >= 0) {
      queue.splice(idx, 1);
    }
  }

  private async acquireOrBootWorker(signal: AbortSignal): Promise<ManagedWorker> {
    while (this.idleWarmWorkers.length > 0) {
      const candidate = this.idleWarmWorkers.pop()!;
      if (!candidate.tainted && candidate.state === "IDLE_WARM") {
        return candidate;
      }
      await candidate.terminate();
    }
    return this.bootNewWorker(signal);
  }

  private async bootNewWorker(signal: AbortSignal): Promise<ManagedWorker> {
    const assetGeneration = this.assetGeneration;
    const assets = await loadCodemodeAssets();
    signal.throwIfAborted();
    if (this.disposed) throw { code: "aborted", message: "CodeMode worker pool disposed" };
    const workerId = this.nextWorkerId++;
    const interruptBuffer = new SharedArrayBuffer(4);
    const interruptView = new Int32Array(interruptBuffer);
    Atomics.store(interruptView, 0, INT_FLAG_NONE);

    const protocolVersion = this.protocolVersionOverride ?? CODEMODE_PROTOCOL_VERSION;

    const workerDataPayload: CodemodeWorkerData = {
      protocolVersion,
      workerId,
      wasmModule: assets.wasmModule,
      interruptBuffer,
    };

    // Spawn Worker from in-memory data: URL with empty env and piped stdio
    const worker = new Worker(assets.workerDataUrl, {
      workerData: workerDataPayload,
      env: {},
      stdin: false,
      stdout: true,
      stderr: true,
    });

    // Immediately resume and discard any stdout/stderr written to inherited/emscripten fds
    worker.stdout?.resume();
    worker.stderr?.resume();

    let resolveExit!: (code: number) => void;
    const exitPromise = new Promise<number>((res) => {
      resolveExit = res;
    });

    const managed: ManagedWorker = {
      workerId,
      assetGeneration,
      worker,
      interruptView,
      exitPromise,
      state: "BOOTING",
      tainted: false,
      onMessage: null,
      onUnexpectedExit: null,
      onWorkerError: null,
      async terminate(): Promise<number> {
        if (managed.state === "DEAD") {
          return exitPromise;
        }
        managed.state = "TERMINATING";
        managed.tainted = true;
        Atomics.store(interruptView, 0, INT_FLAG_TERMINATE);
        try {
          await worker.terminate();
        } catch {
          // ignore
        }
        return exitPromise;
      },
    };

    this.allWorkers.add(managed);

    worker.on("exit", (code) => {
      managed.state = "DEAD";
      this.allWorkers.delete(managed);
      const warmIdx = this.idleWarmWorkers.indexOf(managed);
      if (warmIdx >= 0) {
        this.idleWarmWorkers.splice(warmIdx, 1);
      }
      resolveExit(code);
      managed.onUnexpectedExit?.(code);
    });

    worker.on("error", (err) => {
      managed.tainted = true;
      managed.onWorkerError?.(err);
    });

    worker.on("message", (raw: unknown) => {
      managed.onMessage?.(raw);
    });

    // Reject an interrupted handshake even if the worker never sends worker_ready.
    const interruptBoot = () => void managed.terminate();
    signal.addEventListener("abort", interruptBoot, { once: true });
    try {
      await new Promise<void>((resolve, reject) => {
        managed.onMessage = (raw: unknown) => {
          const validated = validateWorkerToHostMessage(raw);
          if (!validated.ok) {
            reject({
              code: "sandbox_fault",
              message: `Worker boot handshake failed: ${validated.reason}`,
            });
            return;
          }
          const msg = validated.message;
          if (msg.type === "protocol_error") {
            reject({ code: msg.code || "protocol_version_mismatch", message: msg.message });
          } else if (
            msg.type === "worker_ready" &&
            msg.protocolVersion === CODEMODE_PROTOCOL_VERSION &&
            msg.workerId === workerId
          ) {
            resolve();
          } else {
            reject({
              code: "sandbox_fault",
              message: `Unexpected worker handshake message: ${msg.type}`,
            });
          }
        };
        managed.onUnexpectedExit = (code) =>
          reject({
            code: "worker_exited",
            message: `Worker exited with code ${code} during boot handshake`,
          });
        managed.onWorkerError = (err) =>
          reject({
            code: "sandbox_fault",
            message: `Worker boot error: ${err instanceof Error ? err.message : String(err)}`,
          });
      });
      signal.throwIfAborted();
    } catch (error) {
      await managed.terminate();
      throw error;
    } finally {
      signal.removeEventListener("abort", interruptBoot);
      managed.onMessage = null;
      managed.onUnexpectedExit = null;
      managed.onWorkerError = null;
    }

    return managed;
  }

  /**
   * Cancels all active/parked/queued executions, terminates all warm and active Workers,
   * and awaits every Worker's `exit` event.
   */
  async dispose(): Promise<void> {
    if (this.disposed && this.allWorkers.size === 0) {
      return;
    }
    this.disposed = true;

    for (const queue of [this.resumeSlotQueue, this.initialSlotQueue]) {
      for (const waiter of queue.splice(0)) {
        waiter.reject({ code: "aborted", message: "CodeMode worker pool disposed" });
      }
    }

    for (const abortFn of this.activeAbortControllers.values()) {
      try {
        abortFn();
      } catch {
        // ignore
      }
    }
    this.activeAbortControllers.clear();

    this.idleWarmWorkers.length = 0;
    const workers = Array.from(this.allWorkers);
    await Promise.all(workers.map((w) => w.terminate()));
  }
}

let defaultProcessPool: CodemodeWorkerPool | null = null;

export function getDefaultCodemodeWorkerPool(): CodemodeWorkerPool {
  if (!defaultProcessPool) {
    defaultProcessPool = new CodemodeWorkerPool();
  }
  return defaultProcessPool;
}

export async function disposeDefaultCodemodeWorkerPool(): Promise<void> {
  if (!defaultProcessPool) return;
  const pool = defaultProcessPool;
  defaultProcessPool = null;
  await pool.dispose();
}
