import type {
  AgentPluginsInstallResponse,
  PluginLibraryResponse,
} from "@prismshadow/penguin-library-plugin/types";
import type { ServerClient } from "@prismshadow/penguin-server/cli";

const builtins = new Set([
  "exit",
  "quit",
  "thinking",
  "switch-model",
  "verbose",
  "compact",
  "clear",
  "goal",
]);

function agentPlugins(projectId: string, agentId: string) {
  return (
    "/api/projects/" +
    encodeURIComponent(projectId) +
    "/agents/" +
    encodeURIComponent(agentId) +
    "/plugins"
  );
}

export interface ComposerModeCommand {
  name: string;
  command: string;
  body: string;
  /** The modes that turning it on turns off, with the command each is shown by. */
  excludes: { name: string; command: string }[];
}

/** An ordinary CLI line may name one installed composer mode, followed by its message. */
export async function composerModeCommand(
  client: ServerClient,
  projectId: string,
  agentId: string,
  line: string,
): Promise<ComposerModeCommand | null> {
  const token = /^\/([a-z][a-z0-9-]*)(?:\s+([\s\S]*))?$/.exec(line);
  if (!token || builtins.has(token[1]!)) return null;
  const command = token[1]!;
  const library = await client.request<PluginLibraryResponse>("GET", "/api/plugins");
  const plugins = library.groups.flatMap((g) => g.plugins);
  const candidates = plugins.filter((p) => p.composerMode && p.composerCommand === command);
  if (candidates.length === 0) return null;
  const installed = await client.request<AgentPluginsInstallResponse>(
    "GET",
    agentPlugins(projectId, agentId),
  );
  if (installed.skills.some((s) => s.name === command)) return null;
  const mode = candidates.find((p) => installed.hooks.some((h) => h.name === p.name));
  if (!mode) return null;
  const excludes = (mode.composerExcludes ?? []).map((name) => ({
    name,
    command: plugins.find((p) => p.name === name)?.composerCommand ?? name,
  }));
  return { name: mode.name, command, body: token[2] ?? "", excludes };
}
