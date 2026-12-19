/**
 * Shared helpers for Session lifecycle events (PRFC-0017): defensive event invocation,
 * bounded ContextPrepare prompt projection, user-prompt text extraction, and
 * bridging Session Environment MCP tools into SessionEventConfig.runMcpTool.
 */
import { randomUUID } from "node:crypto";
import { isCompleteModelMessage, toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolStatus } from "@prismshadow/amsp/records";
import { stripLeadingMarkerBlocks } from "@prismshadow/amsp/markers";
import type { EnvironmentInterface } from "../interfaces/index.js";
import type {
  SessionEventName,
  SessionEventResult,
  SessionEventRunner,
} from "../hooks/session-events.js";

/** Default upper bound on consecutive Stop / SubagentStop continuations per run. */
export const DEFAULT_MAX_STOP_CONTINUATIONS = 5;

/** Maximum characters appended to a fresh system prompt by ContextPrepare. */
export const MAX_CONTEXT_PREPARE_CHARS = 16_000;

/** Invokes a session event runner defensively; absent runner or throw yields no opinion. */
export async function callSessionEvent(
  runner: SessionEventRunner | undefined,
  name: SessionEventName,
  data?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<SessionEventResult> {
  if (!runner) return {};
  try {
    return (await runner(name, data, signal)) ?? {};
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[hooks] ${name} hook failed: ${message}\n`);
    return {};
  }
}

/**
 * Appends bounded ContextPrepare additionalContext to the tail of a fresh system prompt,
 * preserving prefix stability and tagging the section with the hook source/digest when present.
 */
export function appendPreparedContext(prompt: string, result: SessionEventResult): string {
  const raw = result.additionalContext?.trim();
  if (!raw) return prompt;
  const bounded =
    raw.length > MAX_CONTEXT_PREPARE_CHARS
      ? `${raw.slice(0, MAX_CONTEXT_PREPARE_CHARS)}\n[context truncated]`
      : raw;
  const source = result.source?.trim();
  const heading = source ? `# Context Prepare (${source})` : "# Context Prepare";
  const section = `${heading}\n${bounded}`;
  return prompt ? `${prompt}\n\n${section}` : section;
}

/**
 * Extracts human-submitted user prompt text from a run's input messages (ignoring harness,
 * server, parent_agent, and nested-origin messages), stripping leading marker blocks.
 */
export function extractUserPromptText(input: readonly AmspRecord[]): string | null {
  const texts: string[] = [];
  for (const msg of input) {
    if (msg.type !== "model_msg" || (msg.origin && msg.origin.length > 0)) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") continue;
    if (p.sender !== undefined && p.sender !== "user") continue;
    texts.push(p.text);
  }
  if (texts.length === 0) return null;
  const text = texts.join("\n");
  return stripLeadingMarkerBlocks(text).trim() || text;
}

/** Executes a configured MCP tool on the Session's Environment for an mcp_tool hook handler. */
export async function runEnvironmentMcpTool(
  environment: EnvironmentInterface,
  server: string,
  tool: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const name = `mcp__${server}__${tool}`;
  const call = toolCall({
    name,
    arguments: JSON.stringify(input),
    toolCallId: `hook-mcp-${randomUUID().slice(0, 8)}`,
  });
  let output = "";
  let status: ToolStatus = "completed";
  for await (const rec of environment.executeTool({
    toolCall: call,
    ...(signal ? { signal } : {}),
  })) {
    if (isCompleteModelMessage(rec) && rec.payload.type === "tool_call_output") {
      output = rec.payload.output;
      status = rec.payload.status;
    }
  }
  if (status !== "completed") {
    throw new Error(output || `MCP tool ${name} failed (${status})`);
  }
  try {
    return JSON.parse(output) as unknown;
  } catch {
    return output;
  }
}
