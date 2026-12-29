/**
 * Moving an Agent in from another framework: the frameworks, and the prompt. How each maps is in
 * the `agent-porting` Skill, so a change there needs no release of this page.
 */
import { getAgentPlugins, getPluginLibrary, S } from "@prismshadow/penguin-web/internal";
import { installOnAgent } from "@prismshadow/penguin-web/internal-hub";
/** The frameworks the dialog offers, in its order, each with the user directory it keeps its setup in. */
export const MIGRATION_SOURCES = [
  { id: "claude-code", name: "Claude Code", home: "~/.claude" },
  { id: "codex", name: "Codex", home: "~/.codex" },
  { id: "deepseek-harness", name: "DeepSeek Harness", home: "~/.dsh" },
  { id: "qoder", name: "Qoder", home: "~/.qoder" },
  { id: "qwen-code", name: "Qwen Code", home: "~/.qwen" },
  { id: "workbuddy", name: "WorkBuddy", home: "~/.workbuddy-ai" },
] as const;
/** A listed framework's id, or `other`: a source with no directory to fall back on. */
export type MigrationSource = (typeof MIGRATION_SOURCES)[number]["id"] | "other";

export const sourceOf = (id: MigrationSource) => MIGRATION_SOURCES.find((s) => s.id === id);

/** The prompt for `id` with `typed` in the path field; null for `other` with nothing typed. */
export function migrationPrompt(id: MigrationSource, typed: string, projectId: string) {
  const source = sourceOf(id);
  const read = typed.trim() || source?.home;
  return read ? S.agent.migratePrompt(source?.name ?? null, read, projectId) : null;
}

/** The library plugin that ships the Skill the prompt names. */
export const PORTING_PLUGIN = "skill-porting";

/** Nothing, an install or an update. An update overwrites the Agent's copies, edits included. */
export async function portingNeed(
  projectId: string,
  agentId: string,
): Promise<"ready" | "install" | "update"> {
  const [{ skills }, library] = await Promise.all([
    getAgentPlugins(projectId, agentId, null),
    getPluginLibrary(null),
  ]);
  const has = new Set(skills.map((skill) => skill.name));
  if (has.has("agent-porting")) return "ready";
  const plugin = library.groups.flatMap((g) => g.plugins).find((p) => p.name === PORTING_PLUGIN);
  return plugin?.skills.some((skill) => has.has(skill.name)) ? "update" : "install";
}

/** Installs the porting plugin on this server's Agent, the way every install goes (its lists kept for the plugin pages). */
export const installPorting = (projectId: string, agentId: string) =>
  installOnAgent({ projectId, agentId, machineId: null }, [PORTING_PLUGIN]);
