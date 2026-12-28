/**
 * Which Agents a change of a Project's compaction policy doesn't reach. An Agent's own setting
 * wins over the Project's, field by field, and an Agent made before the policy was layered holds
 * them all: a changed Project then changes nothing for it, which has to be said where the change
 * is made.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { resolveCompactionPolicy } from "@prismshadow/penguin-core";
import type { CompactionPolicyPatch } from "@prismshadow/penguin-core";
import type { CompactionOverrideDto } from "./types.js";

/** Each field a Project can set, and the `config compaction set` flag that clears it on an Agent. */
const CLEAR_FLAGS: Readonly<Record<string, string>> = {
  mode: "--clear-mode",
  max_context_length: "--clear-max-context-length",
  post_turn_ratio: "--clear-post-turn-ratio",
  max_session_turns: "--clear-max-session-turns",
  max_consecutive_failures: "--clear-max-consecutive-failures",
  "prune_tool_outputs.enabled": "--clear-prune-tool-outputs",
  "prune_tool_outputs.protect_recent_tokens": "--clear-protect-recent-tokens",
  "prune_tool_outputs.strip_old_images": "--clear-strip-old-images",
  retain_tokens: "--clear-retain-tokens",
  summarize_model: "--clear-summarize-model",
  "restore_state.recent_files": "--clear-restore-recent-files",
  "restore_state.scratchpad_plan": "--clear-restore-scratchpad-plan",
  "restore_state.background_tasks": "--clear-restore-background-tasks",
};

const at = (source: unknown, field: string): unknown =>
  field
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value !== null && typeof value === "object"
          ? (value as Record<string, unknown>)[key]
          : undefined,
      source,
    );

/** Whether a patch changes `field`. A switch in a table's place stands for what it switches. */
function changes(patch: Record<string, unknown>, field: string): boolean {
  const [key, sub] = field.split(".") as [string, string?];
  const value = patch[key];
  if (value === undefined) return false;
  if (sub === undefined || value === null) return true;
  if (typeof value === "object") return at(value, sub) !== undefined;
  return key === "restore_state" || sub === "enabled";
}

/** The Agents in `agentsDir` that keep a setting of their own for a field `patch` changes. */
export async function agentsOverriding(
  agentsDir: string,
  projectId: string,
  patch: CompactionPolicyPatch,
): Promise<CompactionOverrideDto[]> {
  const fields = Object.keys(CLEAR_FLAGS).filter((field) =>
    changes(patch as Record<string, unknown>, field),
  );
  const agentIds = (await fs.readdir(agentsDir).catch(() => [])).sort();
  const found: CompactionOverrideDto[] = [];
  for (const agentId of agentIds) {
    let agent: unknown;
    try {
      const file = path.join(agentsDir, agentId, "agent_state", "system_config.yaml");
      agent = at(parseYaml(await fs.readFile(file, "utf8")), "compaction");
    } catch {
      continue; // No Agent, or a file nothing can be read from: it overrides nothing.
    }
    const { provenance } = resolveCompactionPolicy({ agent });
    const own = fields.filter((field) => at(provenance, field) === "agent");
    if (own.length === 0) continue;
    // Clearing whether outputs are pruned clears the whole table, and goes with no flag for a part.
    const whole = own.includes("prune_tool_outputs.enabled");
    const flags = own
      .filter((f) => !whole || f === "prune_tool_outputs.enabled" || !f.startsWith("prune_"))
      .map((f) => CLEAR_FLAGS[f]!)
      .join(" ");
    found.push({
      agentId,
      fields: own,
      clearCommand: `penguin config compaction set --project-id ${projectId} --agent-id ${agentId} ${flags}`,
    });
  }
  return found;
}
