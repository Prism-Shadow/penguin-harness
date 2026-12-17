import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createRedactor, type JsonValue, type Redactor } from "../security/redactor.js";
import {
  boundCompletedCalls,
  DualClockBudget,
  sanitizeSandboxStack,
  truncateOutputPreview,
} from "./budget.js";
import { CodemodeWorkerPool, getDefaultCodemodeWorkerPool } from "./pool.js";
import {
  MAX_CODE_BYTES,
  MAX_CONCURRENT_TOOL_CALLS,
  MAX_INPUT_BYTES,
  MAX_PREVIEW_TOKENS,
  MAX_RESULT_BYTES,
  MAX_TOOL_ARGS_BYTES,
  MAX_TOOL_CALLS,
  MAX_TOOL_RESULT_BYTES,
  WRAPPER_LINE_OFFSET,
  type CodemodeCallSummary,
  type CodemodeCatalogEntry,
  type CodemodeDiagnostics,
  type CodemodeErrorPayload,
  type CodemodeRequest,
  type CodemodeResult,
  type CodemodeWarningPayload,
} from "./protocol.js";

export interface CodemodeNestedToolCallContext {
  readonly executionId: string;
  readonly callSeq: number;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly args: { [key: string]: JsonValue };
  readonly canonicalArgsJson: string;
  readonly signal: AbortSignal;
  readonly onPhaseChange: (
    phase: "queued_concurrency" | "awaiting_approval" | "executing_io",
  ) => void;
}

export type CodemodeToolDispatchOutcome =
  | {
      ok: true;
      structured: JsonValue;
    }
  | {
      ok: false;
      status?: "error" | "denied" | "cancelled";
      error: CodemodeErrorPayload;
    };

export type CodemodeToolDispatcher = (
  ctx: CodemodeNestedToolCallContext,
) => Promise<CodemodeToolDispatchOutcome>;

export type CodemodeExecutionPool = Pick<CodemodeWorkerPool, "runExecution">;

export interface CodemodeExecuteOptions {
  executionId?: string;
  pool?: CodemodeExecutionPool;
  catalog?: readonly CodemodeCatalogEntry[];
  globals?: { [key: string]: JsonValue };
  dispatchTool?: CodemodeToolDispatcher;
  signal?: AbortSignal;
  redactor?: Redactor;
  vault?: Record<string, string>;
  hostPaths?: string[];
  keepIds?: string[];
  maxActiveJsMs?: number;
  maxWallClockMs?: number;
  maxToolCalls?: number;
  maxConcurrentToolCalls?: number;
  maxToolArgsBytes?: number;
  maxToolResultBytes?: number;
  maxCodeBytes?: number;
  maxInputBytes?: number;
  maxResultBytes?: number;
  maxPreviewTokens?: number;
  onDiagnostics?: (diagnostics: CodemodeDiagnostics) => void;
}

export interface CodemodeExecutionEnvelope {
  result: CodemodeResult;
  diagnostics: CodemodeDiagnostics;
}

function isPlainJsonObject(value: unknown): value is { [key: string]: JsonValue } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  const seen = new WeakSet<object>();
  const checkNode = (node: unknown): boolean => {
    if (node === null || typeof node === "boolean" || typeof node === "string") {
      return true;
    }
    if (typeof node === "number") {
      return Number.isFinite(node);
    }
    if (typeof node !== "object") {
      return false;
    }
    if (seen.has(node)) {
      return false;
    }
    if (Object.getOwnPropertySymbols(node).length > 0) {
      return false;
    }
    seen.add(node);
    if (Array.isArray(node)) {
      if (Object.getPrototypeOf(node) !== Array.prototype) {
        seen.delete(node);
        return false;
      }
      for (let i = 0; i < node.length; i++) {
        if (!Object.hasOwn(node, i) || !checkNode(node[i])) {
          seen.delete(node);
          return false;
        }
      }
      seen.delete(node);
      return true;
    }
    const p = Object.getPrototypeOf(node);
    if (p !== Object.prototype && p !== null) {
      seen.delete(node);
      return false;
    }
    for (const val of Object.values(node)) {
      if (val === undefined || !checkNode(val)) {
        seen.delete(node);
        return false;
      }
    }
    seen.delete(node);
    return true;
  };
  return checkNode(value);
}

class AsyncSemaphore {
  private active = 0;
  private readonly waiters: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    cleanup: () => void;
  }> = [];

  constructor(private readonly maxConcurrency: number) {}

  acquire(signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.reject(new Error("Aborted while waiting for concurrency slot"));
    }
    if (this.active < this.maxConcurrency) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.waiters.indexOf(entry);
        if (idx >= 0) {
          this.waiters.splice(idx, 1);
        }
        entry.cleanup();
        reject(new Error("Aborted while waiting for concurrency slot"));
      };
      const entry = {
        resolve: () => {
          entry.cleanup();
          resolve();
        },
        reject: (err: Error) => {
          entry.cleanup();
          reject(err);
        },
        cleanup: () => {
          signal.removeEventListener("abort", onAbort);
        },
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(entry);
    });
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    while (this.active < this.maxConcurrency && this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      this.active += 1;
      next.resolve();
    }
  }
}

export function createCodemodeExecutionId(): string {
  return `cm_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function validateCodemodeRequest(
  request: { code: unknown; input?: unknown },
  options: Pick<CodemodeExecuteOptions, "maxCodeBytes" | "maxInputBytes"> = {},
): { request: CodemodeRequest; inputJson: string } | { error: CodemodeErrorPayload } {
  const invalid = (message: string) => ({ error: { code: "invalid_arguments", message } });
  if (typeof request?.code !== "string") {
    return invalid("CodeMode request 'code' must be a string");
  }
  const codeBytes = Buffer.byteLength(request.code, "utf8");
  const maxCodeBytes = options.maxCodeBytes ?? MAX_CODE_BYTES;
  if (codeBytes > maxCodeBytes) {
    return invalid(`Script source (${codeBytes} bytes) exceeds maximum of ${maxCodeBytes} bytes`);
  }
  if (request.input === undefined) return { request: { code: request.code }, inputJson: "{}" };
  if (!isPlainJsonObject(request.input)) {
    return invalid("CodeMode request 'input' must be a plain finite JSON object");
  }
  const inputJson = JSON.stringify(request.input);
  const inputBytes = Buffer.byteLength(inputJson, "utf8");
  const maxInputBytes = options.maxInputBytes ?? MAX_INPUT_BYTES;
  if (inputBytes > maxInputBytes) {
    return invalid(
      `Serialized 'input' (${inputBytes} bytes) exceeds maximum of ${maxInputBytes} bytes`,
    );
  }
  return { request: { code: request.code, input: request.input }, inputJson };
}

/**
 * Shared execution coordinator for both built-in `codemode` tool and `penguin codemode` CLI.
 */
export class CodemodeExecutor {
  private readonly defaultPool?: CodemodeExecutionPool;

  constructor(options?: { pool?: CodemodeExecutionPool }) {
    this.defaultPool = options?.pool;
  }

  async execute(
    request: CodemodeRequest,
    options: CodemodeExecuteOptions = {},
  ): Promise<CodemodeResult> {
    const envelope = await this.executeWithDiagnostics(request, options);
    return envelope.result;
  }

  async executeWithDiagnostics(
    request: CodemodeRequest,
    options: CodemodeExecuteOptions = {},
  ): Promise<CodemodeExecutionEnvelope> {
    const checked = validateCodemodeRequest(request, options);
    let globalsJson: string | undefined;
    let error = "error" in checked ? checked.error : undefined;
    if (!error && options.globals !== undefined) {
      if (isPlainJsonObject(options.globals)) {
        globalsJson = JSON.stringify(options.globals);
      } else {
        error = {
          code: "invalid_arguments",
          message: "CodeMode 'globals' must be a plain finite JSON object",
        };
      }
    }
    if (error) {
      const diagnostics: CodemodeDiagnostics = {
        consoleChunks: [],
        consoleTruncated: false,
        activeJsMs: 0,
        wallClockMs: 0,
        peakInFlightTools: 0,
        totalToolCalls: 0,
      };
      options.onDiagnostics?.(diagnostics);
      return {
        result: {
          status: "fatal",
          output: null,
          output_truncated: false,
          error,
        },
        diagnostics,
      };
    }
    const inputJson = "inputJson" in checked ? checked.inputJson : "{}";
    const executionId = options.executionId ?? createCodemodeExecutionId();
    const redactor =
      options.redactor ??
      createRedactor({
        vault: options.vault,
        hostPaths: options.hostPaths,
        keep: [executionId, ...(options.keepIds ?? [])],
      });

    const maxToolCalls = options.maxToolCalls ?? MAX_TOOL_CALLS;
    const maxConcurrentToolCalls = options.maxConcurrentToolCalls ?? MAX_CONCURRENT_TOOL_CALLS;
    const maxToolArgsBytes = options.maxToolArgsBytes ?? MAX_TOOL_ARGS_BYTES;
    const maxToolResultBytes = options.maxToolResultBytes ?? MAX_TOOL_RESULT_BYTES;
    const maxResultBytes = options.maxResultBytes ?? MAX_RESULT_BYTES;
    const maxPreviewTokens = options.maxPreviewTokens ?? MAX_PREVIEW_TOKENS;

    const pool = options.pool ?? this.defaultPool ?? getDefaultCodemodeWorkerPool();
    const catalog = options.catalog ?? [];
    const userLineCount = request.code.split("\n").length;

    const budget = new DualClockBudget({
      maxActiveJsMs: options.maxActiveJsMs,
      maxWallClockMs: options.maxWallClockMs,
    });

    const semaphore = new AsyncSemaphore(maxConcurrentToolCalls);
    const completedCalls: CodemodeCallSummary[] = [];
    const inFlightControllers = new Map<number, AbortController>();
    const consoleChunks: string[] = [];

    let totalToolCalls = 0;
    let currentInFlight = 0;
    let peakInFlightTools = 0;
    let executionSettled = false;
    let limitExceededTriggered = false;

    const executionAbortController = new AbortController();
    const onOuterAbort = () => {
      executionAbortController.abort();
    };
    if (options.signal) {
      if (options.signal.aborted) {
        executionAbortController.abort();
      } else {
        options.signal.addEventListener("abort", onOuterAbort, { once: true });
      }
    }

    try {
      const poolOutcome = await pool.runExecution({
        runId: executionId,
        code: request.code,
        inputJson,
        catalog,
        globalsJson,
        maxToolCalls,
        maxToolArgsBytes,
        maxResultBytes,
        budget,
        signal: executionAbortController.signal,
        onConsoleChunk: (chunk) => {
          const redacted = redactor.redactStringWithCap(chunk, 8 * 1024);
          consoleChunks.push(redacted.text);
        },
        onToolCall: (call, reply) => {
          totalToolCalls += 1;
          if (totalToolCalls > maxToolCalls) {
            limitExceededTriggered = true;
            reply({
              callSeq: call.callSeq,
              ok: false,
              error: {
                code: "tool_limit_exceeded",
                message: `Exceeded maximum of ${maxToolCalls} tool calls per execution`,
              },
            });
            return;
          }

          const argsBytes = Buffer.byteLength(call.argsJson, "utf8");
          if (argsBytes > maxToolArgsBytes) {
            reply({
              callSeq: call.callSeq,
              ok: false,
              error: {
                code: "invalid_arguments",
                message: `Tool arguments (${argsBytes} bytes) exceed limit of ${maxToolArgsBytes} bytes`,
              },
            });
            return;
          }

          let parsedArgs: { [key: string]: JsonValue };
          try {
            const rawParsed = JSON.parse(call.argsJson) as unknown;
            if (!isPlainJsonObject(rawParsed)) {
              reply({
                callSeq: call.callSeq,
                ok: false,
                error: {
                  code: "invalid_arguments",
                  message: "Tool arguments must be a plain JSON object",
                },
              });
              return;
            }
            parsedArgs = rawParsed;
          } catch {
            reply({
              callSeq: call.callSeq,
              ok: false,
              error: {
                code: "invalid_arguments",
                message: "Tool arguments must be valid JSON",
              },
            });
            return;
          }

          const toolCallId = `${executionId}_c${call.callSeq}`;
          const callController = new AbortController();
          const onExecAbort = () => callController.abort();
          if (executionAbortController.signal.aborted) {
            callController.abort();
          } else {
            executionAbortController.signal.addEventListener("abort", onExecAbort, { once: true });
          }
          inFlightControllers.set(call.callSeq, callController);
          budget.setCallPhase(call.callSeq, "queued_concurrency");

          void (async () => {
            const startedAt = performance.now();
            let acquiredSemaphore = false;
            try {
              await semaphore.acquire(callController.signal);
              acquiredSemaphore = true;
              if (callController.signal.aborted || executionSettled) {
                return;
              }

              currentInFlight += 1;
              if (currentInFlight > peakInFlightTools) {
                peakInFlightTools = currentInFlight;
              }

              budget.setCallPhase(call.callSeq, "executing_io");

              if (!options.dispatchTool) {
                const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
                if (!executionSettled && !callController.signal.aborted) {
                  completedCalls.push({
                    tool_call_id: toolCallId,
                    tool: call.toolName,
                    status: "error",
                    duration_ms: durationMs,
                  });
                  reply({
                    callSeq: call.callSeq,
                    ok: false,
                    error: {
                      code: "tool_not_found",
                      message: `Tool '${call.toolName}' is not bound in this execution context`,
                    },
                  });
                }
                return;
              }

              const dispatchOutcome = await options.dispatchTool({
                executionId,
                callSeq: call.callSeq,
                toolCallId,
                toolName: call.toolName,
                args: parsedArgs,
                canonicalArgsJson: call.argsJson,
                signal: callController.signal,
                onPhaseChange: (phase) => {
                  budget.setCallPhase(call.callSeq, phase);
                },
              });

              const durationMs = Math.max(0, Math.round(performance.now() - startedAt));

              if (executionSettled || callController.signal.aborted) {
                // Cancelled/detached calls never enter completed_calls
                return;
              }

              if (!dispatchOutcome.ok) {
                if (dispatchOutcome.status !== "cancelled") {
                  completedCalls.push({
                    tool_call_id: toolCallId,
                    tool: call.toolName,
                    status: dispatchOutcome.status === "denied" ? "denied" : "error",
                    duration_ms: durationMs,
                  });
                }
                reply({
                  callSeq: call.callSeq,
                  ok: false,
                  error: {
                    code: dispatchOutcome.error.code || "tool_execution_error",
                    message: redactor.redactText(dispatchOutcome.error.message),
                  },
                });
                return;
              }

              const resultValue =
                dispatchOutcome.structured === undefined ? null : dispatchOutcome.structured;
              const resultJson = JSON.stringify(resultValue);
              const resultBytes = Buffer.byteLength(resultJson, "utf8");

              if (resultBytes > maxToolResultBytes) {
                completedCalls.push({
                  tool_call_id: toolCallId,
                  tool: call.toolName,
                  status: "error",
                  duration_ms: durationMs,
                });
                reply({
                  callSeq: call.callSeq,
                  ok: false,
                  error: {
                    code: "result_too_large",
                    message: `Tool '${call.toolName}' result (${resultBytes} bytes) exceeds 2 MiB single-call limit (${maxToolResultBytes} bytes)`,
                  },
                });
                return;
              }

              completedCalls.push({
                tool_call_id: toolCallId,
                tool: call.toolName,
                status: "ok",
                duration_ms: durationMs,
              });
              reply({
                callSeq: call.callSeq,
                ok: true,
                resultJson,
              });
            } catch (err) {
              if (executionSettled || callController.signal.aborted) {
                return;
              }
              const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
              completedCalls.push({
                tool_call_id: toolCallId,
                tool: call.toolName,
                status: "error",
                duration_ms: durationMs,
              });
              reply({
                callSeq: call.callSeq,
                ok: false,
                error: {
                  code: "tool_execution_error",
                  message: redactor.redactText(err instanceof Error ? err.message : String(err)),
                },
              });
            } finally {
              executionAbortController.signal.removeEventListener("abort", onExecAbort);
              inFlightControllers.delete(call.callSeq);
              budget.removeCall(call.callSeq);
              if (acquiredSemaphore) {
                currentInFlight = Math.max(0, currentInFlight - 1);
                semaphore.release();
              }
            }
          })();
        },
      });

      executionSettled = true;

      // Cancel any detached/in-flight tool calls still running after script settled
      const hadInFlightWhenSettled = inFlightControllers.size > 0;
      for (const controller of inFlightControllers.values()) {
        controller.abort();
      }
      inFlightControllers.clear();

      const hasDetachedPromises =
        (poolOutcome.detachedCallSeqs !== undefined && poolOutcome.detachedCallSeqs.length > 0) ||
        hadInFlightWhenSettled;

      const diagnostics: CodemodeDiagnostics = {
        consoleChunks,
        consoleTruncated: poolOutcome.consoleTruncated,
        activeJsMs: poolOutcome.activeJsMs,
        wallClockMs: budget.getWallClockMs(),
        peakInFlightTools,
        totalToolCalls,
      };
      options.onDiagnostics?.(diagnostics);

      if (poolOutcome.ok && poolOutcome.resultJson !== undefined) {
        const rawValue = JSON.parse(poolOutcome.resultJson) as JsonValue;
        const preview = truncateOutputPreview(rawValue, {
          maxPreviewTokens,
          maxResultBytes,
          redactor,
        });

        if (!preview.ok) {
          const bounded = boundCompletedCalls(completedCalls, { redactor });
          return {
            result: {
              execution_id: executionId,
              status: "fatal",
              output: null,
              output_truncated: false,
              completed_calls: bounded,
              error: preview.error,
            },
            diagnostics,
          };
        }

        const warnings: CodemodeWarningPayload[] | undefined = hasDetachedPromises
          ? [
              {
                code: "detached_promises",
                message:
                  "Script returned while one or more tool calls were still pending; unawaited tool calls were cancelled",
              },
            ]
          : undefined;

        return {
          result: {
            execution_id: executionId,
            status: "completed",
            output: preview.output,
            output_truncated: preview.output_truncated,
            ...(warnings ? { warnings } : {}),
          },
          diagnostics,
        };
      }

      // Error convergence
      const rawError = poolOutcome.error ?? {
        code: limitExceededTriggered ? "tool_limit_exceeded" : "script_error",
        message: "Sandbox execution failed",
      };
      const errorCode =
        limitExceededTriggered && rawError.code === "script_error"
          ? "tool_limit_exceeded"
          : rawError.code;

      let formattedMessage: string;
      if (rawError.stack) {
        const colonIdx = rawError.message.indexOf(":");
        const errName = colonIdx > 0 ? rawError.message.slice(0, colonIdx).trim() : "Error";
        const errMsg =
          colonIdx > 0 ? rawError.message.slice(colonIdx + 1).trim() : rawError.message;
        formattedMessage = sanitizeSandboxStack(errName, errMsg, rawError.stack, {
          lineOffset: WRAPPER_LINE_OFFSET,
          userLineCount,
          redactor,
        });
      } else {
        formattedMessage = redactor.redactText(rawError.message);
      }

      const boundedCalls = boundCompletedCalls(completedCalls, { redactor });
      return {
        result: {
          execution_id: executionId,
          status: poolOutcome.status,
          output: null,
          output_truncated: false,
          completed_calls: boundedCalls,
          error: {
            code: errorCode,
            message: formattedMessage,
          },
        },
        diagnostics,
      };
    } finally {
      options.signal?.removeEventListener("abort", onOuterAbort);
    }
  }
}
