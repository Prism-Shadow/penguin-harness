/**
 * The built-in tools table as pure functions. The PUT replaces the whole table, so a draft is laid
 * over the stored rows by name, and a blank number drops the override.
 */
import type { ToolDefinitionConfig, ToolPermission } from "@prismshadow/penguin-core/interfaces";
import { runtimeNumberOf } from "./runtime-form";

/** One row of the table's draft. */
export interface ToolRowDraft {
  name: string;
  permission: ToolPermission | undefined;
  timeoutMs: string;
  maxOutputLength: string;
}

export type ToolNumberField = "timeoutMs" | "maxOutputLength";

/**
 * The harness's own caps (packages/core environment.ts), shown as the placeholder of a blank cell.
 */
export const TOOL_NUMBER_DEFAULTS: Record<ToolNumberField, number> = {
  timeoutMs: 120000,
  maxOutputLength: 16000,
};

const text = (n: number | undefined): string => (n === undefined ? "" : String(n));

/** The draft a stored table opens with. */
export function toolsDraftOf(tools: readonly ToolDefinitionConfig[]): ToolRowDraft[] {
  return tools.map((t) => ({
    name: t.name,
    permission: t.permission,
    timeoutMs: text(t.timeoutMs),
    maxOutputLength: text(t.maxOutputLength),
  }));
}

/** What the table's Save would send, for the dirty comparison. */
export function normalizeTools(rows: readonly ToolRowDraft[]): unknown {
  return rows.map((r) => ({
    name: r.name,
    permission: r.permission,
    timeoutMs: runtimeNumberOf(r.timeoutMs),
    maxOutputLength: runtimeNumberOf(r.maxOutputLength),
  }));
}

/** A cell's value is acceptable: blank (the default) or an integer > 0 or -1. */
function cellValid(value: string): boolean {
  const n = runtimeNumberOf(value);
  return n === undefined || (typeof n === "number" && Number.isInteger(n) && (n > 0 || n === -1));
}

/** As `<row name>/<field>`, among those that differ from the baseline; null when there are none. */
export function toolsErrors(
  rows: readonly ToolRowDraft[],
  baseline: readonly ToolRowDraft[],
): ReadonlySet<string> | null {
  const bad = new Set<string>();
  for (const row of rows) {
    const stored = baseline.find((b) => b.name === row.name);
    for (const field of ["timeoutMs", "maxOutputLength"] as const) {
      const same =
        stored !== undefined && runtimeNumberOf(stored[field]) === runtimeNumberOf(row[field]);
      if (!same && !cellValid(row[field])) bad.add(`${row.name}/${field}`);
    }
  }
  return bad.size > 0 ? bad : null;
}

/** The stored rows with each draft's permission and numbers over it; the rest stays as stored. */
export function toolsUpdateOf(
  stored: readonly ToolDefinitionConfig[],
  rows: readonly ToolRowDraft[],
): ToolDefinitionConfig[] {
  return stored.map((tool) => {
    const row = rows.find((r) => r.name === tool.name);
    if (row === undefined) return tool;
    const next: ToolDefinitionConfig = { ...tool };
    delete next.permission;
    delete next.timeoutMs;
    delete next.maxOutputLength;
    if (row.permission !== undefined) next.permission = row.permission;
    const timeout = runtimeNumberOf(row.timeoutMs);
    if (typeof timeout === "number") next.timeoutMs = timeout;
    const maxOutput = runtimeNumberOf(row.maxOutputLength);
    if (typeof maxOutput === "number") next.maxOutputLength = maxOutput;
    return next;
  });
}

/** A row that does not store the key is on already, so turning it on writes nothing for it. */
export function withCallDescription(
  stored: readonly ToolDefinitionConfig[],
  name: string,
  on: boolean,
): ToolDefinitionConfig[] {
  return stored.map((tool) => {
    if (tool.name !== name) return tool;
    if (on && tool.call_description === undefined) return tool;
    return { ...tool, call_description: on };
  });
}

/** Whether a tool's schema declares the optional `description` argument the switch governs. */
export function hasDescriptionProperty(tool: ToolDefinitionConfig): boolean {
  const props = (tool.parameters as { properties?: Record<string, unknown> } | undefined)
    ?.properties;
  return props !== undefined && props !== null && props["description"] !== undefined;
}
