/**
 * `penguin agent plugin install|remove` — a library plugin on one Agent, through the routes the
 * Plugins page's Install on Agent and the Agent's Plugins tab use.
 *
 *   penguin agent plugin install <name> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *   penguin agent plugin remove <name> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
 *
 * `<name>` is the library's name for the plugin (its npm name without the scope), so the plugin
 * must be in this server's library first: built in, or put there by `penguin plugin install` or
 * `penguin plugin link`. That server-wide step is the admin's `penguin plugin`; this one is a
 * Project member's, like the Web App's, and the Agent is always named, never taken from the
 * Session the command runs in.
 *
 * An install writes the whole plugin into the Agent: its Skills, its hook package, its MCP servers
 * and its workbenches (each a copy in the Agent State, which the server loads and versions).
 * Installing it again rewrites that copy from the library as it is now: for a linked package that
 * is the author's directory, so an edit reaches the Agent with no new version. Each MCP server the
 * plugin brings is printed with its transport and its target, the command or the URL the server
 * will run or reach.
 *
 * Removing it takes every part off the Agent, the workbenches with their data and history, which
 * the server lets only the Project owner do.
 * Docs: /docs/cli § "penguin agent".
 */
import type { Command } from "commander";
import type { AgentPluginsInstallResponse, PluginUninstallResponse } from "../../api/types.js";
import { resolveProjectId, ServerClient } from "../client.js";
import { resolveConnection } from "../connection.js";
import type { Messages } from "../i18n.js";

const pluginsPath = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/plugins`;

interface PluginOpts {
  agentId: string;
  projectId?: string;
  json?: boolean;
  server?: string;
}

export function registerAgentPluginCommands(agent: Command, t: Messages): void {
  const plugin = agent.command("plugin").description(t.agent.pluginDesc);
  /** The options every command naming an agent takes. */
  const forAgent = (cmd: Command): Command =>
    cmd
      .requiredOption("--agent-id <id>", t.common.agentId)
      .option("--project-id <id>", t.common.projectId)
      .option("--json", t.common.json)
      .option("--server <url>", t.common.server);

  forAgent(plugin.command("install <name>").description(t.agent.pluginInstallDesc)).action(
    async (name: string, opts: PluginOpts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const res = await client.request<AgentPluginsInstallResponse>(
        "POST",
        pluginsPath(projectId, opts.agentId),
        { names: [name] },
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const lines = [t.agent.pluginInstalled(name, opts.agentId)];
      for (const workbench of res.workbenches ?? []) {
        if (workbench.plugin === name) {
          lines.push(t.agent.pluginWorkbench(workbench.name, workbench.version));
        }
      }
      for (const server of res.mcpServers) {
        if (server.plugin === name) {
          lines.push(t.plugin.mcpServerLine(server.name, server.transport, server.target));
        }
      }
      process.stdout.write(`${lines.join("\n")}\n`);
    },
  );

  forAgent(plugin.command("remove <name>").description(t.agent.pluginRemoveDesc)).action(
    async (name: string, opts: PluginOpts) => {
      const client = new ServerClient(await resolveConnection({ server: opts.server }, t), t);
      const projectId = resolveProjectId(opts.projectId);
      const res = await client.request<PluginUninstallResponse>(
        "DELETE",
        `${pluginsPath(projectId, opts.agentId)}/${encodeURIComponent(name)}`,
      );
      if (opts.json === true) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
        return;
      }
      const lines = [t.agent.pluginRemoved(name, opts.agentId)];
      for (const failed of res.failed ?? []) {
        lines.push(t.agent.pluginRemoveFailed(failed.kind, failed.name, failed.error));
      }
      process.stdout.write(`${lines.join("\n")}\n`);
      if ((res.failed ?? []).length > 0) process.exitCode = 1;
    },
  );
}
