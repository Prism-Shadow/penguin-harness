/**
 * Shared helpers for "Configure with AI" after a failed plugin download: builds a prefilled
 * temporary-Workspace chat request naming the failed plugin(s) and error(s), and dispatches the
 * `"session.openAiChat"` command so leaf features like Settings can request a new AI chat
 * without creating a cross-feature import cycle or requiring a Router context in unit tests.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { S, executeCommand, pickDefaultAgent } from "@prismshadow/penguin-web/internal";

export interface FailedPluginDownload {
  specifier: string;
  error: string;
  /** Target machine id where the failure occurred, when known. */
  machineId?: string | undefined;
  /** Distinguishes download/source failures from post-download load failures. */
  kind?: "download" | "load" | undefined;
}

export interface PluginSourceAiRequest {
  agentId: string;
  text: string;
  workspace: string;
}

/** Builds the AI chat request for configuring plugin download sources after a failure. */
export function pluginSourceConfigRequest(
  failed: readonly FailedPluginDownload[],
  agents: readonly AgentSummary[],
): PluginSourceAiRequest | null {
  const agent = pickDefaultAgent(agents);
  if (agent === null) return null;
  return {
    agentId: agent.agentId,
    text: S.plugins.installModel.configureWithAiPrompt(failed),
    workspace: "",
  };
}

/** Dispatches the `"session.openAiChat"` command to open a prefilled AI chat draft. */
export function requestAiChat(request: PluginSourceAiRequest): void {
  void executeCommand("session.openAiChat", request);
}
