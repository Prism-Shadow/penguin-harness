/**
 * "Configure with AI" hook for plugin pages: delegates prompt construction to
 * `lib/plugin-source-assist.ts` and opens the draft via `useAiBridge`.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { toastError } from "@prismshadow/penguin-ui";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import {
  pluginSourceConfigRequest,
  type FailedPluginDownload,
} from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";

export { pluginSourceConfigRequest, type FailedPluginDownload };

/** Returns a handler that opens an AI chat to help configure plugin download sources. */
export function usePluginSourceAssist(
  agents: readonly AgentSummary[],
  onOpened?: () => void,
): (failed: readonly FailedPluginDownload[]) => boolean {
  const { openAiChat } = useAiBridge();
  return (failed) => {
    const request = pluginSourceConfigRequest(failed, agents);
    if (request === null) {
      toastError(S.plugins.installModel.configureWithAiNoAgent);
      return false;
    }
    onOpened?.();
    openAiChat(request);
    return true;
  };
}
