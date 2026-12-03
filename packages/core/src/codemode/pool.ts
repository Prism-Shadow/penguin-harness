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
  validateWorkerToHostMessage,
  type CodemodeCatalogEntry,
  type CodemodeErrorPayload,
  type CodemodeWorkerData,
  type InterruptFlag,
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
  readonly interruptBuffer: SharedArrayBuffer;
  readonly interruptView: Int32Array;
  readonly exitPromise: Promise<number>;
  state: WorkerLifecycleState;
  tainted: boolean;
  hostInterruptFlag: InterruptFlag;
  currentRunId: string | null;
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
    if (this.disposed) {
      return {
        ok: false,
        status: "fatal",
        error: {
          code: "sandbox_fault",
          message: "CodeMode worker pool has been disposed",
        },
        activeJsMs: 0,
        consoleTruncated: false,
        workerId: 0,
      };
    }

    if (request.signal?.aborted) {
      return {
        ok: false,
        status: "aborted",
        error: {
          code: "aborted",
          message: "Execution was aborted before starting",
        },
        activeJsMs: 0,
        consoleTruncated: false,
        workerId: 0,
      };
    }

    const maxTotalConcurrent = this.maxActiveWorkers + this.maxParkedWorkers;
    if (this.inFlightExecutions.size >= maxTotalConcurrent) {
      this.capacityRejectedCount += 1;
      return {
        ok: false,
        status: "fatal",
        error: {
          code: "sandbox_capacity_exhausted",
          message: `CodeMode sandbox capacity exhausted (${this.inFlightExecutions.size}/${maxTotalConcurrent} concurrent executions)`,
        },
        activeJsMs: 0,
        consoleTruncated: false,
        workerId: 0,
      };
    }

    this.inFlightExecutions.add(request.runId);
    request.budget.start();

    try {
      // Acquire initial active worker slot
      try {
        request.budget.setJsState("queued_for_slot");
        await this.acquireInitialActiveSlot(request.runId, request.signal);
      } catch (slotErr) {
        const payload = slotErr as CodemodeErrorPayload;
        return {
          ok: false,
          status: payload.code === "aborted" ? "aborted" : "fatal",
          error: payload,
          activeJsMs: request.budget.getActiveJsMs(),
          consoleTruncated: false,
          workerId: 0,
        };
      }

      // Obtain an idle warm worker or boot a fresh one while holding the active slot
      let managed: ManagedWorker;
      try {
        managed = await this.acquireOrBootWorker();
        if (this.disposed) {
          await managed.terminate();
          throw { code: "aborted", message: "CodeMode worker pool disposed" };
        }
      } catch (bootErr) {
        this.releaseActiveSlot();
        const errPayload =
          bootErr && typeof bootErr === "object" && "code" in bootErr && "message" in bootErr
            ? (bootErr as CodemodeErrorPayload)
            : {
                code: "sandbox_fault",
                message: bootErr instanceof Error ? bootErr.message : String(bootErr),
              };
        return {
          ok: false,
          status: errPayload.code === "aborted" ? "aborted" : "fatal",
          error: errPayload,
          activeJsMs: request.budget.getActiveJsMs(),
          consoleTruncated: false,
          workerId: 0,
        };
      }

      return await this.driveExecutionOnWorker(managed, request);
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
    managed.currentRunId = runId;
    managed.hostInterruptFlag = INT_FLAG_NONE;
    Atomics.store(managed.interruptView, 0, INT_FLAG_NONE);

    let holdingActiveSlot = true;
    let settled = false;
    let consoleTruncated = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let waitingResumeSlot = false;
    let hasUnresumedToolResult = false;
    let sliceYielded = false;

    const clearKillTimer = () => {
      if (killTimer !== null) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };

    return new Promise<PoolExecutionRunOutcome>((resolve) => {
      const finalize = async (outcome: PoolExecutionRunOutcome) => {
        if (settled) return;
        settled = true;
        clearKillTimer();
        cleanupAbortListener();
        managed.onMessage = null;
        managed.onUnexpectedExit = null;
        managed.onWorkerError = null;
        managed.currentRunId = null;

        this.removeWaiterFromQueue(this.resumeSlotQueue, runId);

        const shouldDestroy =
          this.disposed ||
          managed.assetGeneration !== this.assetGeneration ||
          managed.tainted ||
          !outcome.ok ||
          managed.hostInterruptFlag !== INT_FLAG_NONE ||
          managed.state === "TERMINATING" ||
          managed.state === "DEAD";

        if (shouldDestroy) {
          managed.tainted = true;
          await managed.terminate();
          if (holdingActiveSlot) {
            holdingActiveSlot = false;
            this.releaseActiveSlot();
          }
        } else {
          Atomics.store(managed.interruptView, 0, INT_FLAG_NONE);
          if (holdingActiveSlot) {
            holdingActiveSlot = false;
            this.releaseActiveSlot();
          }
          if (!this.disposed && this.idleWarmWorkers.length < this.maxWarmWorkers) {
            managed.state = "IDLE_WARM";
            managed.worker.unref();
            this.idleWarmWorkers.push(managed);
          } else {
            managed.tainted = true;
            await managed.terminate();
          }
        }

        this.parkedExecutions.delete(runId);
        resolve(outcome);
      };

      const triggerInterrupt = (flag: InterruptFlag, errorPayload: CodemodeErrorPayload) => {
        if (settled) return;
        managed.tainted = true;
        if (managed.hostInterruptFlag === INT_FLAG_NONE) {
          managed.hostInterruptFlag = flag;
        }
        Atomics.store(managed.interruptView, 0, flag);

        if (sliceYielded) {
          // Worker is parked or waiting for a resume slot; terminate and finalize immediately
          void finalize({
            ok: false,
            status: flag === INT_FLAG_ABORTED ? "aborted" : "fatal",
            error: errorPayload,
            activeJsMs: budget.getActiveJsMs(),
            consoleTruncated,
            workerId: managed.workerId,
          });
          return;
        }

        // Worker is in ACTIVE_RUNNING: give QuickJS 100ms to exit cleanly, then force terminate
        if (killTimer === null) {
          killTimer = setTimeout(() => {
            killTimer = null;
            void finalize({
              ok: false,
              status: flag === INT_FLAG_ABORTED ? "aborted" : "fatal",
              error: errorPayload,
              activeJsMs: budget.getActiveJsMs(),
              consoleTruncated,
              workerId: managed.workerId,
            });
          }, this.interruptKillGraceMs);
          killTimer.unref?.();
        }
      };

      const onAbort = () => {
        triggerInterrupt(INT_FLAG_ABORTED, {
          code: "aborted",
          message: "Script execution was aborted",
        });
      };

      this.activeAbortControllers.set(runId, () => {
        triggerInterrupt(INT_FLAG_TERMINATE, {
          code: "aborted",
          message: "Script execution was terminated by pool shutdown",
        });
      });

      const cleanupAbortListener = () => {
        if (request.signal) {
          request.signal.removeEventListener("abort", onAbort);
        }
      };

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
          managed.tainted = true;
          cleanupAbortListener();
          void finalize({
            ok: false,
            status: "fatal",
            error: {
              code: "sandbox_capacity_exhausted",
              message: "CodeMode resume queue capacity exhausted",
            },
            activeJsMs: budget.getActiveJsMs(),
            consoleTruncated,
            workerId: managed.workerId,
          });
          return;
        }

        waitingResumeSlot = true;
        managed.state = "WAITING_ACTIVE_SLOT";
        budget.setJsState("queued_for_slot");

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
          .catch((err: CodemodeErrorPayload) => {
            waitingResumeSlot = false;
            managed.tainted = true;
            cleanupAbortListener();
            void finalize({
              ok: false,
              status: err.code === "aborted" ? "aborted" : "fatal",
              error: err,
              activeJsMs: budget.getActiveJsMs(),
              consoleTruncated,
              workerId: managed.workerId,
            });
          });
      };

      managed.onUnexpectedExit = (exitCode: number) => {
        if (settled) return;
        managed.tainted = true;
        cleanupAbortListener();
        const hostFlag = managed.hostInterruptFlag;
        if (hostFlag !== INT_FLAG_NONE) {
          void finalize({
            ok: false,
            status:
              hostFlag === INT_FLAG_ABORTED || hostFlag === INT_FLAG_TERMINATE
                ? "aborted"
                : "fatal",
            error: this.errorFromInterruptFlag(hostFlag),
            activeJsMs: budget.getActiveJsMs(),
            consoleTruncated,
            workerId: managed.workerId,
          });
          return;
        }
        void finalize({
          ok: false,
          status: "fatal",
          error: {
            code: "worker_exited",
            message: `Sandbox worker exited unexpectedly with code ${exitCode} before script settled`,
          },
          activeJsMs: budget.getActiveJsMs(),
          consoleTruncated,
          workerId: managed.workerId,
        });
      };

      managed.onWorkerError = (err: unknown) => {
        if (settled) return;
        managed.tainted = true;
        cleanupAbortListener();
        void finalize({
          ok: false,
          status: "fatal",
          error: {
            code: "sandbox_fault",
            message: `Sandbox worker error: ${err instanceof Error ? err.message : String(err)}`,
          },
          activeJsMs: budget.getActiveJsMs(),
          consoleTruncated,
          workerId: managed.workerId,
        });
      };

      managed.onMessage = (raw: unknown) => {
        if (settled) return;
        const validated = validateWorkerToHostMessage(raw, runId);
        if (!validated.ok) {
          managed.tainted = true;
          cleanupAbortListener();
          void finalize({
            ok: false,
            status: "fatal",
            error: {
              code: "sandbox_fault",
              message: `Invalid worker frame: ${validated.reason}`,
            },
            activeJsMs: budget.getActiveJsMs(),
            consoleTruncated,
            workerId: managed.workerId,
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
            if (managed.hostInterruptFlag !== INT_FLAG_NONE) {
              cleanupAbortListener();
              const flag = managed.hostInterruptFlag;
              void finalize({
                ok: false,
                status:
                  flag === INT_FLAG_ABORTED || flag === INT_FLAG_TERMINATE ? "aborted" : "fatal",
                error: this.errorFromInterruptFlag(flag),
                activeJsMs: budget.getActiveJsMs(),
                consoleTruncated,
                workerId: managed.workerId,
              });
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
            consoleTruncated = consoleTruncated || Boolean(msg.consoleTruncated);
            cleanupAbortListener();

            // Host interrupt flag always takes precedence over worker-reported script_error
            if (managed.hostInterruptFlag !== INT_FLAG_NONE) {
              managed.tainted = true;
              const flag = managed.hostInterruptFlag;
              void finalize({
                ok: false,
                status:
                  flag === INT_FLAG_ABORTED || flag === INT_FLAG_TERMINATE ? "aborted" : "fatal",
                error: this.errorFromInterruptFlag(flag),
                detachedCallSeqs: msg.detachedCallSeqs,
                activeJsMs: Math.max(budget.getActiveJsMs(), Math.round(msg.activeJsMs)),
                consoleTruncated,
                workerId: managed.workerId,
              });
              return;
            }

            if (msg.ok) {
              void finalize({
                ok: true,
                status: "completed",
                resultJson: msg.resultJson,
                detachedCallSeqs: msg.detachedCallSeqs,
                activeJsMs: Math.max(budget.getActiveJsMs(), Math.round(msg.activeJsMs)),
                consoleTruncated,
                workerId: managed.workerId,
              });
            } else {
              managed.tainted = true;
              const errCode = msg.error?.code ?? "script_error";
              void finalize({
                ok: false,
                status: errCode === "aborted" ? "aborted" : "fatal",
                error: msg.error ?? {
                  code: "script_error",
                  message: "Sandbox script failed",
                },
                detachedCallSeqs: msg.detachedCallSeqs,
                activeJsMs: Math.max(budget.getActiveJsMs(), Math.round(msg.activeJsMs)),
                consoleTruncated,
                workerId: managed.workerId,
              });
            }
            break;
          }

          case "protocol_error": {
            managed.tainted = true;
            cleanupAbortListener();
            void finalize({
              ok: false,
              status: "fatal",
              error: {
                code: msg.code || "sandbox_fault",
                message: msg.message || "Sandbox protocol error",
              },
              activeJsMs: budget.getActiveJsMs(),
              consoleTruncated,
              workerId: managed.workerId,
            });
            break;
          }

          case "worker_ready": {
            // Unexpected after boot
            managed.tainted = true;
            cleanupAbortListener();
            void finalize({
              ok: false,
              status: "fatal",
              error: {
                code: "sandbox_fault",
                message: "Unexpected duplicate worker_ready frame during execution",
              },
              activeJsMs: budget.getActiveJsMs(),
              consoleTruncated,
              workerId: managed.workerId,
            });
            break;
          }
        }
      };

      // Wire dual-clock timeout callbacks to interrupt word + 100ms kill timer
      // Note: Executor passes callbacks that delegate to triggerInterrupt or we check budget state
      const pollBudgetTimeout = () => {
        if (settled) return;
        if (budget.hasActiveJsTimedOut()) {
          triggerInterrupt(INT_FLAG_ACTIVE_JS_TIMEOUT, {
            code: "active_js_timeout",
            message: `Script exceeded active JavaScript execution limit of ${budget.maxActiveJsMs}ms`,
          });
        } else if (budget.hasWallClockTimedOut()) {
          triggerInterrupt(INT_FLAG_WALL_CLOCK_TIMEOUT, {
            code: "wall_clock_timeout",
            message: `Script exceeded total wall-clock execution limit of ${budget.maxWallClockMs}ms`,
          });
        }
      };

      // Attach budget timeout hooks on this execution
      this.attachBudgetInterruptHooks(budget, pollBudgetTimeout);

      // Start initial active JS slice
      managed.state = "ACTIVE_RUNNING";
      managed.worker.ref();
      budget.beginJsSlice();

      managed.worker.postMessage({
        type: "execute_script",
        runId,
        code: request.code,
        inputJson: request.inputJson,
        catalog: request.catalog,
        globalsJson: request.globalsJson,
        interruptBuffer: managed.interruptBuffer,
      });
    });
  }

  private attachBudgetInterruptHooks(budget: PoolBudget, onTimeout: () => void): void {
    const b = budget as unknown as {
      onActiveJsTimeout?: () => void;
      onWallClockTimeout?: () => void;
    };
    const prevActive = b.onActiveJsTimeout;
    const prevWall = b.onWallClockTimeout;
    b.onActiveJsTimeout = () => {
      prevActive?.();
      onTimeout();
    };
    b.onWallClockTimeout = () => {
      prevWall?.();
      onTimeout();
    };
  }

  private errorFromInterruptFlag(flag: InterruptFlag): CodemodeErrorPayload {
    switch (flag) {
      case INT_FLAG_ACTIVE_JS_TIMEOUT:
        return {
          code: "active_js_timeout",
          message: "Script exceeded 30s active JavaScript execution budget",
        };
      case INT_FLAG_WALL_CLOCK_TIMEOUT:
        return {
          code: "wall_clock_timeout",
          message: "Script exceeded 300s wall-clock execution budget",
        };
      case INT_FLAG_ABORTED:
      case INT_FLAG_TERMINATE:
        return {
          code: "aborted",
          message: "Script execution was aborted",
        };
      default:
        return {
          code: "sandbox_fault",
          message: "Script execution was interrupted",
        };
    }
  }

  private acquireInitialActiveSlot(runId: string, signal?: AbortSignal): Promise<void> {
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
      const waiter: SlotWaiter = {
        runId,
        resolve: () => {
          cleanup();
          resolve();
        },
        reject: (err) => {
          cleanup();
          reject(err);
        },
      };
      const onAbort = () => {
        this.removeWaiterFromQueue(this.initialSlotQueue, runId);
        reject({
          code: "aborted",
          message: "Aborted while waiting for an active worker slot",
        } satisfies CodemodeErrorPayload);
      };
      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.initialSlotQueue.push(waiter);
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
      const nextResume = this.resumeSlotQueue.shift();
      if (nextResume) {
        this.incrementActiveSlot();
        nextResume.resolve();
        continue;
      }
      const nextInitial = this.initialSlotQueue.shift();
      if (nextInitial) {
        this.incrementActiveSlot();
        nextInitial.resolve();
        continue;
      }
      break;
    }
  }

  private removeWaiterFromQueue(queue: SlotWaiter[], runId: string): void {
    const idx = queue.findIndex((w) => w.runId === runId);
    if (idx >= 0) {
      queue.splice(idx, 1);
    }
  }

  private async acquireOrBootWorker(): Promise<ManagedWorker> {
    while (this.idleWarmWorkers.length > 0) {
      const candidate = this.idleWarmWorkers.pop()!;
      if (!candidate.tainted && candidate.state === "IDLE_WARM") {
        return candidate;
      }
      await candidate.terminate();
    }
    return this.bootNewWorker();
  }

  private async bootNewWorker(): Promise<ManagedWorker> {
    const assetGeneration = this.assetGeneration;
    const assets = await loadCodemodeAssets();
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
      interruptBuffer,
      interruptView,
      exitPromise,
      state: "BOOTING",
      tainted: false,
      hostInterruptFlag: INT_FLAG_NONE,
      currentRunId: null,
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

    // Wait for worker_ready handshake
    await new Promise<void>((resolve, reject) => {
      let handshakeDone = false;
      managed.onMessage = (raw: unknown) => {
        if (handshakeDone) return;
        const validated = validateWorkerToHostMessage(raw);
        if (!validated.ok) {
          handshakeDone = true;
          void managed.terminate().then(() => {
            reject({
              code: "sandbox_fault",
              message: `Worker boot handshake failed: ${validated.reason}`,
            } satisfies CodemodeErrorPayload);
          });
          return;
        }
        const msg = validated.message;
        if (msg.type === "protocol_error") {
          handshakeDone = true;
          void managed.terminate().then(() => {
            reject({
              code: msg.code || "protocol_version_mismatch",
              message: msg.message,
            } satisfies CodemodeErrorPayload);
          });
          return;
        }
        if (
          msg.type === "worker_ready" &&
          msg.protocolVersion === CODEMODE_PROTOCOL_VERSION &&
          msg.workerId === workerId
        ) {
          handshakeDone = true;
          managed.onMessage = null;
          managed.onUnexpectedExit = null;
          managed.onWorkerError = null;
          resolve();
          return;
        }
        handshakeDone = true;
        void managed.terminate().then(() => {
          reject({
            code: "sandbox_fault",
            message: `Unexpected worker handshake message: ${msg.type}`,
          } satisfies CodemodeErrorPayload);
        });
      };

      managed.onUnexpectedExit = (code: number) => {
        if (handshakeDone) return;
        handshakeDone = true;
        reject({
          code: "worker_exited",
          message: `Worker exited with code ${code} during boot handshake`,
        } satisfies CodemodeErrorPayload);
      };

      managed.onWorkerError = (err: unknown) => {
        if (handshakeDone) return;
        handshakeDone = true;
        void managed.terminate().then(() => {
          reject({
            code: "sandbox_fault",
            message: `Worker boot error: ${err instanceof Error ? err.message : String(err)}`,
          } satisfies CodemodeErrorPayload);
        });
      };
    });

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

    while (this.resumeSlotQueue.length > 0) {
      const waiter = this.resumeSlotQueue.shift()!;
      waiter.reject({
        code: "aborted",
        message: "CodeMode worker pool disposed",
      });
    }

    while (this.initialSlotQueue.length > 0) {
      const waiter = this.initialSlotQueue.shift()!;
      waiter.reject({
        code: "aborted",
        message: "CodeMode worker pool disposed",
      });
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
