/**
 * `penguin agent plugin` — library plugins on one agent: what the Agent page's Plugins tab does,
 * for an Agent in a conversation or a script.
 *
 *   penguin agent plugin add <plugin...> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *   penguin agent plugin rm <plugin> --agent-id <id> [--delete-data] [--project-id <id>] [--json] [--server <url>]
 *
 * A plugin is named as `penguin plugin list` prints it — the npm package name it was installed as
 * (`@acme/notes`) — or by its plugin name (`notes`); the server takes either for the one plugin.
 * `add` copies each plugin's Skills, hook package, MCP servers and workbenches from the server's
 * library onto the agent, all of them or none (an unknown name, or an MCP server name the agent
 * already has from elsewhere, refuses the whole request), and says when a plugin's server module
 * now waits for an administrator. It works from the agent's next task. `rm` takes the plugin's
 * parts off the agent; it is a project owner's, as on the Agent page. Its workbenches' data stays
 * in the agent's folder — each kept folder is printed with its path, and installing the plugin
 * again finds it — unless `--delete-data`.
 *
 * The plugin must already be in the server's library: `penguin plugin install` puts it there.
 */
import type { Command } from "commander";
import { resolveProjectId, ServerClient } from "@prismshadow/penguin-library-cli/client";
import { resolveConnection } from "@prismshadow/penguin-library-cli/connection";
import type { AgentPluginModuleAction } from "../ports.js";
import type { AgentMessages } from "./agent.messages.js";

const enc = encodeURIComponent;

interface AgentPluginOpts {
  agentId: string;
  projectId?: string;
  json?: boolean;
  server?: string;
  deleteData?: boolean;
}

/** What an install answers, as far as this command reads it (the server's AgentPluginsInstallResponse). */
interface InstallAnswer {
  moduleActions?: AgentPluginModuleAction[];
}

/** What an uninstall answers (the server's PluginUninstallResponse). */
interface UninstallAnswer {
  removed: { skills: string[]; hooks: string[]; mcpServers: string[]; workbenches: string[] };
  failed?: Array<{ kind: string; name: string; error: string }>;
  keptData?: Array<{ workbench: string; path: string }>;
}

/** The agent's plugin routes and how a line names the agent. */
function target(opts: AgentPluginOpts): { ref: string; path: string } {
  const projectId = resolveProjectId(opts.projectId);
  const agentId = String(opts.agentId).trim();
  return {
    ref: `${projectId}/${agentId}`,
    path: `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/plugins`,
  };
}

/** One line for a server module this install did not simply start; null for one it started. */
function moduleLine(t: AgentMessages, action: AgentPluginModuleAction): string | null {
  switch (action.action) {
    case "requested":
      return t.agent.pluginModuleRequested(action.plugin);
    case "blocked":
      return t.agent.pluginModuleBlocked(action.plugin);
    case "failed":
      return t.agent.pluginModuleFailed(action.plugin, action.reason ?? "");
    default:
      return null;
  }
}

export function registerAgentPluginCommands(agent: Command, t: AgentMessages): void {
  const plugin = agent.command("plugin").description(t.agent.pluginDesc);
  /** The options every command naming an agent takes. */
  const forAgent = (cmd: Command): Command =>
    cmd
      .requiredOption("--agent-id <id>", t.common.agentId)
      .option("--project-id <id>", t.common.projectId)
      .option("--json", t.common.json)
      .option("--server <url>", t.common.server);

  forAgent(plugin.command("add <plugin...>").description(t.agent.pluginAddDesc)).action(
    async (names: string[], opts: AgentPluginOpts) => {
      const { ref, path } = target(opts);
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const res = await client.request<InstallAnswer>("POST", path, { names });
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const lines = [t.agent.pluginAdded(names, ref)];
      for (const action of res.moduleActions ?? []) {
        const line = moduleLine(t, action);
        if (line !== null) lines.push(line);
      }
      process.stdout.write(`${lines.join("\n")}\n`);
    },
  );

  forAgent(plugin.command("rm <plugin>").description(t.agent.pluginRmDesc))
    .option("--delete-data", t.agent.pluginDeleteDataOpt)
    .action(async (name: string, opts: AgentPluginOpts) => {
      const { ref, path } = target(opts);
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const query = opts.deleteData === true ? "?deleteData=1" : "";
      const res = await client.request<UninstallAnswer>("DELETE", `${path}/${enc(name)}${query}`);
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const lines = [t.agent.pluginRemoved(name, ref)];
      for (const kept of res.keptData ?? []) {
        lines.push(t.agent.pluginDataKept(kept.workbench, kept.path));
      }
      for (const failure of res.failed ?? []) {
        lines.push(t.agent.pluginRemoveFailed(failure.kind, failure.name, failure.error));
      }
      process.stdout.write(`${lines.join("\n")}\n`);
      if ((res.failed ?? []).length > 0) process.exitCode = 1;
    });
}
