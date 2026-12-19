/**
 * Pure helpers for PRFC-0017 session-event integration in `context_engine`: tool name aliasing,
 * argument parsing and schema validation for `PreToolUse.updatedInput`, logical Bash lifecycle
 * detection across `exec_command` / `input_command`, and `hook_projection` assembly. Pure — owns
 * no state and drives nothing.
 */
import { z } from "zod";
import type {
  AmspRecord,
  CompactionReason,
  ToolCallPayload,
  ToolDefinition,
  ToolListReadyPayload,
  ToolStatus,
} from "@prismshadow/amsp/records";
import { EXEC_COMMAND_NAME } from "../environment/tools/exec-command.js";
import { INPUT_COMMAND_NAME } from "../environment/tools/input-command.js";
import type { SessionEventResult } from "../hooks/session-events.js";

/** Codex-compatible alias for Penguin's shell tools (`exec_command` / `input_command`). */
export const BASH_TOOL_ALIAS = "Bash";

/** Tracked state for a long-running shell process so `exec_command` / `input_command` share one logical `Bash` id. */
export interface BashLogicalCall {
  toolUseId: string;
  toolInput: Record<string, unknown>;
  nativeToolName: string;
}

/** One settled tool entry reported to `PostToolBatch` in call order. */
export interface ToolBatchEntry {
  tool_use_id: string;
  tool_call_id: string;
  tool_name: string;
  native_tool_name: string;
  tool_input: Record<string, unknown>;
  tool_response: string;
  status: ToolStatus;
  projected_output?: string;
}

/** Top-level `hook_projection` value attached to a complete `tool_call_output` record before publish. */
export interface HookProjectionValue {
  output: string;
  source: string;
}

/** Whether `name` is the shell-launch tool (`exec_command`). */
export const isShellExecTool = (name: string): boolean => name === EXEC_COMMAND_NAME;

/** Whether `name` is the shell-continuation tool (`input_command`). */
export const isShellInputTool = (name: string): boolean => name === INPUT_COMMAND_NAME;

/** Maps a native Penguin tool name to its hook `tool_name` alias alongside `native_tool_name`. */
export function hookToolNames(nativeToolName: string): {
  toolName: string;
  nativeToolName: string;
} {
  const toolName =
    nativeToolName === EXEC_COMMAND_NAME || nativeToolName === INPUT_COMMAND_NAME
      ? BASH_TOOL_ALIAS
      : nativeToolName;
  return { toolName, nativeToolName };
}

/** Compaction `trigger` value in Codex hook payloads: `"manual"` vs `"auto"`. */
export const compactionTriggerKind = (reason: CompactionReason): "manual" | "auto" =>
  reason === "manual" ? "manual" : "auto";

/** Parses a `tool_call`'s raw JSON arguments into a plain object, falling back to `{}` on non-object or malformed input. */
export function parseToolInput(argumentsJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argumentsJson);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Clones a `tool_call` record with normalized, serialized `updatedInput`, leaving the original provider record untouched. */
export function withUpdatedToolInput(
  call: AmspRecord<ToolCallPayload>,
  updatedInput: Record<string, unknown>,
): AmspRecord<ToolCallPayload> {
  if (!isPlainObject(updatedInput)) throw new Error("updatedInput must be a JSON object");
  const normalized = normalizeBashInput(call.payload.name, updatedInput);
  if (!normalized.ok) {
    throw new Error(`Invalid updatedInput for ${call.payload.name}: ${normalized.error}`);
  }
  return {
    ...call,
    payload: {
      ...call.payload,
      arguments: JSON.stringify(normalized.input),
    },
  };
}

/**
 * Normalizes Codex `Bash` `command` rewrites to Penguin's `cmd` for `exec_command`, and reconciles
 * a `{ cmd, command }` object whose `cmd` stayed equal to `rawInput.cmd` while `command` changed.
 */
export function normalizeUpdatedInput(
  toolName: string,
  rawInput: Record<string, unknown>,
  updatedInput: Record<string, unknown>,
): Record<string, unknown> {
  if (!isShellExecTool(toolName) || !isPlainObject(updatedInput)) return updatedInput;
  const normalized = normalizeBashInput(toolName, updatedInput);
  if (normalized.ok) return normalized.input;
  const { command, ...rest } = updatedInput;
  if (
    typeof updatedInput["cmd"] === "string" &&
    typeof command === "string" &&
    updatedInput["cmd"] === rawInput["cmd"]
  ) {
    return { ...rest, cmd: command };
  }
  return updatedInput;
}

/** Looks up `toolName`'s definition in the context's `tool_list_ready` head records, if present. */
export function findToolDefinition(
  records: readonly AmspRecord[],
  toolName: string,
): ToolDefinition | undefined {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    if (!record || record.type !== "event_msg") continue;
    const payload = record.payload as Partial<ToolListReadyPayload>;
    if (payload.type !== "tool_list_ready" || !Array.isArray(payload.tools)) continue;
    return payload.tools.find((tool) => tool.name === toolName);
  }
  return undefined;
}

/** Trailing note emitted by `exec_command` / `input_command` while the shell process is still running. */
const RUNNING_PROCESS_RE =
  /(?:^|\n)\[(?:command running in background|moved to the background by the user|process (?:still )?running) with process_id ([^\s;\]]+)[^\n]*\]$/;

/** Extracts the `process_id` from a running-process trailing note, or null when the call did not yield a live process. */
export function extractRunningProcessId(output: string): string | null {
  return RUNNING_PROCESS_RE.exec(output.trimEnd())?.[1] ?? null;
}

/** Whether an `input_command` fatal output reports an unknown (already cleared) `process_id`. */
export const isUnknownProcessError = (output: string): boolean =>
  output.includes("unknown process_id");

/** Whether an `input_command` fatal output represents an actual terminal process failure rather than a call/poll error. */
export const isTerminalInputCommandFatal = (output: string): boolean =>
  output.includes("[spawn error:");

/** Extracts model-visible feedback from a hook result (`additionalContext` and/or `deny` `reason`). */
export function extractFeedbackText(result: SessionEventResult | null | undefined): string | null {
  if (!result) return null;
  const parts: string[] = [];
  if (
    result.decision === "deny" &&
    typeof result.reason === "string" &&
    result.reason.trim() !== ""
  ) {
    parts.push(result.reason.trim());
  }
  if (typeof result.additionalContext === "string" && result.additionalContext.trim() !== "") {
    const context = result.additionalContext.trim();
    if (!parts.includes(context)) parts.push(context);
  }
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/**
 * Combines `ToolResultTransform` output replacement with `PostToolUse` (and any `PreToolUse`)
 * additional context into a top-level `hook_projection`, or null when the model-visible text is
 * unchanged from `rawOutput`.
 */
export function buildHookProjection(
  rawOutput: string,
  parts: {
    preContext?: string;
    preSource?: string;
    postResult?: SessionEventResult | null;
    transformResult?: SessionEventResult | null;
  },
): HookProjectionValue | null {
  const transformOutput =
    typeof parts.transformResult?.output === "string" ? parts.transformResult.output : undefined;
  const hasTransform = transformOutput !== undefined;
  const base = hasTransform ? transformOutput : rawOutput;

  const extras: string[] = [];
  const sources: string[] = [];
  const addSource = (value: string | undefined, fallback: string): void => {
    const tag = typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
    if (!sources.includes(tag)) sources.push(tag);
  };

  if (hasTransform) {
    addSource(parts.transformResult?.source, "ToolResultTransform");
  }
  if (typeof parts.preContext === "string" && parts.preContext.trim() !== "") {
    extras.push(parts.preContext.trim());
    addSource(parts.preSource, "PreToolUse");
  }
  const postFeedback = extractFeedbackText(parts.postResult);
  if (postFeedback !== null) {
    if (!extras.includes(postFeedback)) extras.push(postFeedback);
    addSource(parts.postResult?.source, "PostToolUse");
  }
  if (
    typeof parts.transformResult?.additionalContext === "string" &&
    parts.transformResult.additionalContext.trim() !== ""
  ) {
    const context = parts.transformResult.additionalContext.trim();
    if (!extras.includes(context)) extras.push(context);
    addSource(parts.transformResult.source, "ToolResultTransform");
  }

  if (!hasTransform && extras.length === 0) return null;
  const output =
    extras.length === 0
      ? base
      : base.length > 0
        ? `${base}\n\n${extras.join("\n\n")}`
        : extras.join("\n\n");
  if (output === rawOutput) return null;
  return { output, source: sources.join(",") };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Normalizes Codex `Bash` `command` -> Penguin `cmd` for `exec_command`, failing closed on
 * conflicting `cmd`/`command` aliases. Other tools pass through unchanged.
 */
function normalizeBashInput(
  toolName: string,
  input: Record<string, unknown>,
): { ok: true; input: Record<string, unknown> } | { ok: false; error: string } {
  if (!isShellExecTool(toolName)) return { ok: true, input };
  const hasCmd = Object.hasOwn(input, "cmd") && input["cmd"] !== undefined;
  const hasCommand = Object.hasOwn(input, "command") && input["command"] !== undefined;
  if (!hasCommand) return { ok: true, input };
  if (hasCmd && input["cmd"] !== input["command"]) {
    return { ok: false, error: 'conflicting "cmd" and "command" properties' };
  }
  const { command, ...rest } = input;
  return { ok: true, input: hasCmd ? rest : { ...rest, cmd: command } };
}

/** Object-level JSON Schema keywords that imply `type: "object"` when `type` is omitted. */
const OBJECT_SCHEMA_KEYS = [
  "properties",
  "required",
  "additionalProperties",
  "patternProperties",
  "propertyNames",
  "minProperties",
  "maxProperties",
] as const;

/**
 * Validates `PreToolUse.updatedInput` as a JSON-serializable plain object matching `schema`.
 * Fails closed when `schema` is unavailable or unsupported, `updatedInput` is not a plain object,
 * `exec_command` carries conflicting `cmd`/`command` aliases, or schema validation fails.
 * Returns an error string on rejection, or null when valid.
 */
export function validateUpdatedInput(
  toolName: string,
  updatedInput: unknown,
  schema?: Record<string, unknown>,
): string | null {
  if (!isPlainObject(updatedInput)) return "updatedInput must be a JSON object";
  if (!isPlainObject(schema)) return `parameter schema unavailable for tool "${toolName}"`;
  try {
    const serialized = JSON.stringify(updatedInput);
    if (serialized === undefined) return "updatedInput is not JSON-serializable";
    const reparsed: unknown = JSON.parse(serialized);
    if (!isPlainObject(reparsed)) return "updatedInput must serialize to a JSON object";

    const normalized = normalizeBashInput(toolName, reparsed);
    if (!normalized.ok) return normalized.error;

    if (schema["required"] !== undefined) {
      if (!Array.isArray(schema["required"])) {
        return "invalid tool schema: required must be an array";
      }
      for (const req of schema["required"]) {
        if (typeof req !== "string") {
          return "invalid tool schema: required entries must be strings";
        }
        if (!Object.hasOwn(normalized.input, req)) return `missing required property "${req}"`;
      }
    }

    const effectiveSchema =
      schema["type"] === undefined &&
      schema["$ref"] === undefined &&
      schema["enum"] === undefined &&
      schema["const"] === undefined &&
      OBJECT_SCHEMA_KEYS.some((key) => key in schema)
        ? { ...schema, type: "object" }
        : schema;

    const jsonSchema = effectiveSchema as Parameters<typeof z.fromJSONSchema>[0];
    const result = z.fromJSONSchema(jsonSchema).safeParse(normalized.input);
    if (result.success) return null;

    const detail = result.error.issues
      .map((issue) => {
        const at = issue.path.length > 0 ? issue.path.map(String).join(".") : "input";
        return `${at}: ${issue.message}`;
      })
      .join("; ");
    return detail || "updatedInput failed schema validation";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
