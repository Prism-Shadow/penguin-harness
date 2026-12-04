/**
 * Selects the subset of tool definitions exposed to an out-of-band `summarize.model` client when
 * `summarize.max_rounds > 0`: `read_file`, `write_file`, `edit_file`, and read-only tools.
 */
import type { EnvironmentInterface, ToolDefinition } from "../../interfaces/index.js";

const COMPACTION_ALLOWED_BUILTINS = new Set(["read_file", "write_file", "edit_file"]);

export function selectCompactionTools(
  allTools: readonly ToolDefinition[],
  env: EnvironmentInterface,
  maxRounds: number,
): ToolDefinition[] {
  if (maxRounds <= 0) return [];
  return allTools.filter(
    (t) => COMPACTION_ALLOWED_BUILTINS.has(t.name) || env.toolPermission(t.name) === "r",
  );
}
