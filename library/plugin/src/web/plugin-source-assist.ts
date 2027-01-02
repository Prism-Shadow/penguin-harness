/**
 * "Configure with AI" hook for plugin pages: delegates prompt construction to
 * `lib/plugin-source-assist.ts` and dispatches the `"session.openAiChat"` command.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { toastError } from "@prismshadow/penguin-ui";
import {
  executeCommand,
  pluginSourceConfigRequest,
  type FailedPluginDownload,
  S,
} from "@prismshadow/penguin-web/internal";

export { pluginSourceConfigRequest, type FailedPluginDownload };

/** Returns a handler that opens an AI chat to help configure plugin download sources. */
export function usePluginSourceAssist(
  agents: readonly AgentSummary[],
  onOpened?: () => void,
): (failed: readonly FailedPluginDownload[]) => boolean {
  return (failed) => {
    const request = pluginSourceConfigRequest(failed, agents);
    if (request === null) {
      toastError(S.plugins.installModel.configureWithAiNoAgent);
      return false;
    }
    onOpened?.();
    void executeCommand("session.openAiChat", request);
    return true;
  };
}
