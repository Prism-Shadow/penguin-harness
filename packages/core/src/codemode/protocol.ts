import { Buffer } from "node:buffer";
import type { JsonValue } from "../security/redactor.js";

export type { JsonValue };

export const CODEMODE_PROTOCOL_VERSION = 1;
export const WRAPPER_LINE_OFFSET = 1;

export const INT_FLAG_NONE = 0;
export const INT_FLAG_SLICE_YIELD = 1;
export const INT_FLAG_ACTIVE_JS_TIMEOUT = 2;
export const INT_FLAG_WALL_CLOCK_TIMEOUT = 3;
export const INT_FLAG_ABORTED = 4;
export const INT_FLAG_TERMINATE = 5;

export type InterruptFlag =
  | typeof INT_FLAG_NONE
  | typeof INT_FLAG_SLICE_YIELD
  | typeof INT_FLAG_ACTIVE_JS_TIMEOUT
  | typeof INT_FLAG_WALL_CLOCK_TIMEOUT
  | typeof INT_FLAG_ABORTED
  | typeof INT_FLAG_TERMINATE;

export const MAX_HEAP_BYTES = 256 * 1024 * 1024;
export const MAX_STACK_BYTES = 1024 * 1024;
export const MAX_ACTIVE_JS_MS = 30_000;
export const MAX_WALL_CLOCK_MS = 300_000;
export const INTERRUPT_KILL_GRACE_MS = 100;

export const MAX_ACTIVE_WORKERS = 4;
export const MAX_PARKED_WORKERS = 32;

export const MAX_TOOL_CALLS = 200;
export const MAX_CONCURRENT_TOOL_CALLS = 8;
export const MAX_JSON_ARGUMENT_BYTES = 512 * 1024;
export const MAX_TOOL_ARGS_BYTES = MAX_JSON_ARGUMENT_BYTES;
export const MAX_TOOL_RESULT_BYTES = 2 * 1024 * 1024;

export const MAX_CODE_BYTES = 256 * 1024;
export const MAX_INPUT_BYTES = MAX_JSON_ARGUMENT_BYTES;
export const MAX_RESULT_BYTES = 16 * 1024 * 1024;
export const MAX_CLI_REQUEST_BYTES = 6 * MAX_CODE_BYTES + MAX_INPUT_BYTES + 128;
export const CODEMODE_LEASE_ENV = "PENGUIN_CODEMODE_LEASE";
export const CODEMODE_DATA_ROOT_ENV = "PENGUIN_CODEMODE_DATA_ROOT";
export const CODEMODE_DISABLED_MESSAGE = "此 Session 未启用 CodeMode。";
export const MAX_PREVIEW_TOKENS = 10_000;

export const MAX_CONSOLE_CHARS = 256 * 1024;
export const MAX_CONSOLE_LINES = 100_000;
export const CONSOLE_CHUNK_MAX_BYTES = 8 * 1024;

export const MAX_COMPLETED_CALLS = 64;
export const MAX_COMPLETED_CALLS_BYTES = 16 * 1024;

export type CodemodeStatus = "completed" | "aborted" | "fatal";

export type CodemodeCallStatus = "ok" | "error" | "denied" | "cancelled";

export type CodemodeErrorCode =
  | "codemode_disabled"
  | "invalid_arguments"
  | "codemode_lease_required"
  | "codemode_lease_invalid"
  | "codemode_recursion_denied"
  | "project_access_denied"
  | "session_not_active"
  | "compaction_in_progress"
  | "invalid_result"
  | "result_too_large"
  | "stalled_promise"
  | "approval_denied"
  | "approval_unavailable"
  | "sandbox_fault"
  | "worker_exited"
  | "sandbox_capacity_exhausted"
  | "mcp_tool_error"
  | "post_hook_structured_dropped"
  | "active_js_timeout"
  | "wall_clock_timeout"
  | "script_error"
  | "tool_limit_exceeded"
  | "tool_not_found"
  | "tool_execution_error"
  | "aborted"
  | "protocol_version_mismatch";

export interface CodemodeErrorPayload {
  code: string;
  message: string;
}

export interface CodemodeWarningPayload {
  code: string;
  message: string;
}

export interface CodemodeCallSummary {
  tool_call_id: string;
  tool: string;
  status: CodemodeCallStatus;
  duration_ms: number;
}

export interface CodemodeRequest {
  code: string;
  input?: { [key: string]: JsonValue };
}

export interface CodemodeDiagnostics {
  consoleChunks: string[];
  consoleTruncated: boolean;
  activeJsMs: number;
  wallClockMs: number;
  peakInFlightTools: number;
  totalToolCalls: number;
}

export interface CodemodeResult {
  execution_id?: string;
  status: CodemodeStatus;
  output: JsonValue;
  output_truncated: boolean;
  files_applied?: number;
  completed_calls?: CodemodeCallSummary[];
  warnings?: CodemodeWarningPayload[];
  error?: CodemodeErrorPayload;
}

export function errorFromInterruptFlag(
  flag: number,
  fallbackCode: "sandbox_fault" | "script_error" = "sandbox_fault",
): CodemodeErrorPayload {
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
        code: fallbackCode,
        message: "Script execution was interrupted",
      };
  }
}

export interface CodemodeCatalogEntry {
  name: string;
  description: string;
  namespace: string;
  guidance?: string;
  declaration?: string;
  declarationTruncated?: boolean;
}

export interface CodemodeWorkerData {
  protocolVersion: number;
  workerId: number;
  wasmModule: WebAssembly.Module;
  interruptBuffer: SharedArrayBuffer;
}

export interface ExecuteScriptMessage {
  type: "execute_script";
  runId: string;
  code: string;
  inputJson: string;
  catalog: readonly CodemodeCatalogEntry[];
  globalsJson?: string;
  interruptBuffer?: SharedArrayBuffer;
}

export interface ToolResultMessage {
  type: "tool_result";
  runId: string;
  callSeq: number;
  ok: boolean;
  resultJson?: string;
  error?: CodemodeErrorPayload;
}

export interface ResumeSliceMessage {
  type: "resume_slice";
  runId: string;
}

export interface CancelExecutionMessage {
  type: "cancel_execution";
  runId: string;
  reason?: CodemodeErrorPayload;
}

export type HostToWorkerMessage =
  ExecuteScriptMessage | ToolResultMessage | ResumeSliceMessage | CancelExecutionMessage;

export interface WorkerReadyMessage {
  type: "worker_ready";
  workerId: number;
  protocolVersion: number;
}

export interface ToolCallMessage {
  type: "tool_call";
  runId: string;
  callSeq: number;
  toolName: string;
  argsJson: string;
}

export interface YieldSliceMessage {
  type: "yield_slice";
  runId: string;
  pendingCalls: number;
  activeJsMs: number;
}

export interface ConsoleChunkMessage {
  type: "console_chunk";
  runId: string;
  chunk: string;
  truncated: boolean;
}

export interface ScriptResultMessage {
  type: "script_result";
  runId: string;
  ok: boolean;
  resultJson?: string;
  error?: CodemodeErrorPayload & { stack?: string };
  detachedCallSeqs?: number[];
  activeJsMs: number;
  consoleTruncated?: boolean;
}

export interface ProtocolErrorMessage {
  type: "protocol_error";
  runId?: string;
  code: string;
  message: string;
}

export type WorkerToHostMessage =
  | WorkerReadyMessage
  | ToolCallMessage
  | YieldSliceMessage
  | ConsoleChunkMessage
  | ScriptResultMessage
  | ProtocolErrorMessage;

export type ValidationOutcome<T> = { ok: true; message: T } | { ok: false; reason: string };

const WORKER_MESSAGE_TYPES = new Set<string>([
  "worker_ready",
  "tool_call",
  "yield_slice",
  "console_chunk",
  "script_result",
  "protocol_error",
]);

const HOST_MESSAGE_TYPES = new Set<string>([
  "execute_script",
  "tool_result",
  "resume_slice",
  "cancel_execution",
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasValidRunId(record: Record<string, unknown>, expectedRunId?: string): boolean {
  if (!Object.hasOwn(record, "runId") || typeof record.runId !== "string") {
    return false;
  }
  if (record.runId.length === 0 || record.runId.length > 128) {
    return false;
  }
  if (expectedRunId !== undefined && record.runId !== expectedRunId) {
    return false;
  }
  return true;
}

function isErrorPayload(value: unknown): value is CodemodeErrorPayload & { stack?: string } {
  if (!isPlainRecord(value)) return false;
  if (
    !Object.hasOwn(value, "code") ||
    typeof value.code !== "string" ||
    value.code.length === 0 ||
    value.code.length > 128
  ) {
    return false;
  }
  if (!Object.hasOwn(value, "message") || typeof value.message !== "string") {
    return false;
  }
  if (
    Object.hasOwn(value, "stack") &&
    value.stack !== undefined &&
    typeof value.stack !== "string"
  ) {
    return false;
  }
  return true;
}

/**
 * Validates every Worker -> Host message with `Object.hasOwn`, allowed `type`
 * enumeration, `runId` matching, positive integer `callSeq`, and UTF-8 byte bounds.
 */
export function validateWorkerToHostMessage(
  raw: unknown,
  expectedRunId?: string,
): ValidationOutcome<WorkerToHostMessage> {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: "Frame is not a plain object" };
  }
  if (!Object.hasOwn(raw, "type") || typeof raw.type !== "string") {
    return { ok: false, reason: "Frame missing string 'type'" };
  }
  if (!WORKER_MESSAGE_TYPES.has(raw.type)) {
    return { ok: false, reason: `Disallowed worker message type: ${raw.type}` };
  }

  switch (raw.type) {
    case "worker_ready": {
      if (
        !Object.hasOwn(raw, "workerId") ||
        typeof raw.workerId !== "number" ||
        !Number.isSafeInteger(raw.workerId) ||
        raw.workerId < 0
      ) {
        return { ok: false, reason: "Invalid workerId in worker_ready" };
      }
      if (
        !Object.hasOwn(raw, "protocolVersion") ||
        typeof raw.protocolVersion !== "number" ||
        !Number.isSafeInteger(raw.protocolVersion)
      ) {
        return { ok: false, reason: "Invalid protocolVersion in worker_ready" };
      }
      return {
        ok: true,
        message: {
          type: "worker_ready",
          workerId: raw.workerId,
          protocolVersion: raw.protocolVersion,
        },
      };
    }

    case "tool_call": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return { ok: false, reason: "Invalid or mismatched runId in tool_call" };
      }
      if (
        !Object.hasOwn(raw, "callSeq") ||
        typeof raw.callSeq !== "number" ||
        !Number.isSafeInteger(raw.callSeq) ||
        raw.callSeq < 1
      ) {
        return { ok: false, reason: "Invalid callSeq in tool_call" };
      }
      if (
        !Object.hasOwn(raw, "toolName") ||
        typeof raw.toolName !== "string" ||
        raw.toolName.length === 0 ||
        raw.toolName.length > 256
      ) {
        return { ok: false, reason: "Invalid toolName in tool_call" };
      }
      if (!Object.hasOwn(raw, "argsJson") || typeof raw.argsJson !== "string") {
        return { ok: false, reason: "Invalid argsJson in tool_call" };
      }
      const argsBytes = Buffer.byteLength(raw.argsJson, "utf8");
      if (argsBytes > MAX_TOOL_ARGS_BYTES) {
        return {
          ok: false,
          reason: `tool_call argsJson exceeds MAX_TOOL_ARGS_BYTES (${argsBytes} > ${MAX_TOOL_ARGS_BYTES})`,
        };
      }
      return {
        ok: true,
        message: {
          type: "tool_call",
          runId: raw.runId as string,
          callSeq: raw.callSeq,
          toolName: raw.toolName,
          argsJson: raw.argsJson,
        },
      };
    }

    case "yield_slice": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in yield_slice",
        };
      }
      if (
        !Object.hasOwn(raw, "pendingCalls") ||
        typeof raw.pendingCalls !== "number" ||
        !Number.isSafeInteger(raw.pendingCalls) ||
        raw.pendingCalls < 0
      ) {
        return { ok: false, reason: "Invalid pendingCalls in yield_slice" };
      }
      if (
        !Object.hasOwn(raw, "activeJsMs") ||
        typeof raw.activeJsMs !== "number" ||
        !Number.isFinite(raw.activeJsMs) ||
        raw.activeJsMs < 0
      ) {
        return { ok: false, reason: "Invalid activeJsMs in yield_slice" };
      }
      return {
        ok: true,
        message: {
          type: "yield_slice",
          runId: raw.runId as string,
          pendingCalls: raw.pendingCalls,
          activeJsMs: raw.activeJsMs,
        },
      };
    }

    case "console_chunk": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in console_chunk",
        };
      }
      if (!Object.hasOwn(raw, "chunk") || typeof raw.chunk !== "string") {
        return { ok: false, reason: "Invalid chunk in console_chunk" };
      }
      const chunkBytes = Buffer.byteLength(raw.chunk, "utf8");
      if (chunkBytes > CONSOLE_CHUNK_MAX_BYTES) {
        return {
          ok: false,
          reason: `console_chunk exceeds CONSOLE_CHUNK_MAX_BYTES (${chunkBytes} > ${CONSOLE_CHUNK_MAX_BYTES})`,
        };
      }
      if (!Object.hasOwn(raw, "truncated") || typeof raw.truncated !== "boolean") {
        return { ok: false, reason: "Invalid truncated flag in console_chunk" };
      }
      return {
        ok: true,
        message: {
          type: "console_chunk",
          runId: raw.runId as string,
          chunk: raw.chunk,
          truncated: raw.truncated,
        },
      };
    }

    case "script_result": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in script_result",
        };
      }
      if (!Object.hasOwn(raw, "ok") || typeof raw.ok !== "boolean") {
        return { ok: false, reason: "Invalid ok boolean in script_result" };
      }
      if (
        !Object.hasOwn(raw, "activeJsMs") ||
        typeof raw.activeJsMs !== "number" ||
        !Number.isFinite(raw.activeJsMs) ||
        raw.activeJsMs < 0
      ) {
        return { ok: false, reason: "Invalid activeJsMs in script_result" };
      }
      let detachedCallSeqs: number[] | undefined;
      if (Object.hasOwn(raw, "detachedCallSeqs") && raw.detachedCallSeqs !== undefined) {
        if (!Array.isArray(raw.detachedCallSeqs)) {
          return {
            ok: false,
            reason: "detachedCallSeqs must be an array of positive integers",
          };
        }
        for (const seq of raw.detachedCallSeqs) {
          if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 1) {
            return {
              ok: false,
              reason: "Invalid callSeq in detachedCallSeqs",
            };
          }
        }
        detachedCallSeqs = raw.detachedCallSeqs as number[];
      }
      let consoleTruncated: boolean | undefined;
      if (Object.hasOwn(raw, "consoleTruncated") && raw.consoleTruncated !== undefined) {
        if (typeof raw.consoleTruncated !== "boolean") {
          return {
            ok: false,
            reason: "Invalid consoleTruncated in script_result",
          };
        }
        consoleTruncated = raw.consoleTruncated;
      }

      if (raw.ok) {
        if (!Object.hasOwn(raw, "resultJson") || typeof raw.resultJson !== "string") {
          return {
            ok: false,
            reason: "Missing string resultJson in successful script_result",
          };
        }
        const resultBytes = Buffer.byteLength(raw.resultJson, "utf8");
        if (resultBytes > MAX_RESULT_BYTES) {
          return {
            ok: false,
            reason: `resultJson exceeds MAX_RESULT_BYTES (${resultBytes} > ${MAX_RESULT_BYTES})`,
          };
        }
        return {
          ok: true,
          message: {
            type: "script_result",
            runId: raw.runId as string,
            ok: true,
            resultJson: raw.resultJson,
            detachedCallSeqs,
            activeJsMs: raw.activeJsMs,
            consoleTruncated,
          },
        };
      }

      if (!Object.hasOwn(raw, "error") || !isErrorPayload(raw.error)) {
        return {
          ok: false,
          reason: "Missing or invalid error payload in failed script_result",
        };
      }
      return {
        ok: true,
        message: {
          type: "script_result",
          runId: raw.runId as string,
          ok: false,
          error: raw.error,
          detachedCallSeqs,
          activeJsMs: raw.activeJsMs,
          consoleTruncated,
        },
      };
    }

    case "protocol_error": {
      if (Object.hasOwn(raw, "runId") && raw.runId !== undefined && typeof raw.runId !== "string") {
        return { ok: false, reason: "Invalid runId in protocol_error" };
      }
      if (!Object.hasOwn(raw, "code") || typeof raw.code !== "string") {
        return { ok: false, reason: "Invalid code in protocol_error" };
      }
      if (!Object.hasOwn(raw, "message") || typeof raw.message !== "string") {
        return { ok: false, reason: "Invalid message in protocol_error" };
      }
      return {
        ok: true,
        message: {
          type: "protocol_error",
          runId: raw.runId as string | undefined,
          code: raw.code,
          message: raw.message,
        },
      };
    }

    default:
      return { ok: false, reason: "Unhandled worker message type" };
  }
}

/**
 * Validates every Host -> Worker message inside the Worker thread.
 */
export function validateHostToWorkerMessage(
  raw: unknown,
  expectedRunId?: string,
): ValidationOutcome<HostToWorkerMessage> {
  if (!isPlainRecord(raw)) {
    return { ok: false, reason: "Host frame is not a plain object" };
  }
  if (!Object.hasOwn(raw, "type") || typeof raw.type !== "string") {
    return { ok: false, reason: "Host frame missing string 'type'" };
  }
  if (!HOST_MESSAGE_TYPES.has(raw.type)) {
    return { ok: false, reason: `Disallowed host message type: ${raw.type}` };
  }

  switch (raw.type) {
    case "execute_script": {
      if (!hasValidRunId(raw)) {
        return { ok: false, reason: "Invalid runId in execute_script" };
      }
      if (!Object.hasOwn(raw, "code") || typeof raw.code !== "string") {
        return { ok: false, reason: "Invalid code in execute_script" };
      }
      if (Buffer.byteLength(raw.code, "utf8") > MAX_CODE_BYTES) {
        return { ok: false, reason: "code exceeds MAX_CODE_BYTES" };
      }
      if (!Object.hasOwn(raw, "inputJson") || typeof raw.inputJson !== "string") {
        return { ok: false, reason: "Invalid inputJson in execute_script" };
      }
      if (Buffer.byteLength(raw.inputJson, "utf8") > MAX_INPUT_BYTES) {
        return { ok: false, reason: "inputJson exceeds MAX_INPUT_BYTES" };
      }
      if (!Object.hasOwn(raw, "catalog") || !Array.isArray(raw.catalog)) {
        return { ok: false, reason: "Invalid catalog in execute_script" };
      }
      if (
        Object.hasOwn(raw, "globalsJson") &&
        raw.globalsJson !== undefined &&
        typeof raw.globalsJson !== "string"
      ) {
        return { ok: false, reason: "Invalid globalsJson in execute_script" };
      }
      return {
        ok: true,
        message: {
          type: "execute_script",
          runId: raw.runId as string,
          code: raw.code,
          inputJson: raw.inputJson,
          catalog: raw.catalog as CodemodeCatalogEntry[],
          globalsJson: raw.globalsJson as string | undefined,
          interruptBuffer:
            raw.interruptBuffer instanceof SharedArrayBuffer ? raw.interruptBuffer : undefined,
        },
      };
    }

    case "tool_result": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in tool_result",
        };
      }
      if (
        !Object.hasOwn(raw, "callSeq") ||
        typeof raw.callSeq !== "number" ||
        !Number.isSafeInteger(raw.callSeq) ||
        raw.callSeq < 1
      ) {
        return { ok: false, reason: "Invalid callSeq in tool_result" };
      }
      if (!Object.hasOwn(raw, "ok") || typeof raw.ok !== "boolean") {
        return { ok: false, reason: "Invalid ok flag in tool_result" };
      }
      if (raw.ok) {
        if (!Object.hasOwn(raw, "resultJson") || typeof raw.resultJson !== "string") {
          return {
            ok: false,
            reason: "Missing string resultJson in successful tool_result",
          };
        }
        if (Buffer.byteLength(raw.resultJson, "utf8") > MAX_TOOL_RESULT_BYTES) {
          return {
            ok: false,
            reason: "tool_result resultJson exceeds MAX_TOOL_RESULT_BYTES",
          };
        }
        return {
          ok: true,
          message: {
            type: "tool_result",
            runId: raw.runId as string,
            callSeq: raw.callSeq,
            ok: true,
            resultJson: raw.resultJson,
          },
        };
      }
      if (!Object.hasOwn(raw, "error") || !isErrorPayload(raw.error)) {
        return {
          ok: false,
          reason: "Missing or invalid error payload in failed tool_result",
        };
      }
      return {
        ok: true,
        message: {
          type: "tool_result",
          runId: raw.runId as string,
          callSeq: raw.callSeq,
          ok: false,
          error: raw.error,
        },
      };
    }

    case "resume_slice": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in resume_slice",
        };
      }
      return {
        ok: true,
        message: {
          type: "resume_slice",
          runId: raw.runId as string,
        },
      };
    }

    case "cancel_execution": {
      if (!hasValidRunId(raw, expectedRunId)) {
        return {
          ok: false,
          reason: "Invalid or mismatched runId in cancel_execution",
        };
      }
      let reason: CodemodeErrorPayload | undefined;
      if (Object.hasOwn(raw, "reason") && raw.reason !== undefined) {
        if (!isErrorPayload(raw.reason)) {
          return {
            ok: false,
            reason: "Invalid reason payload in cancel_execution",
          };
        }
        reason = raw.reason;
      }
      return {
        ok: true,
        message: {
          type: "cancel_execution",
          runId: raw.runId as string,
          reason,
        },
      };
    }

    default:
      return { ok: false, reason: "Unhandled host message type" };
  }
}
