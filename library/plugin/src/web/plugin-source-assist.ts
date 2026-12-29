/**
 * "Configure with AI" hook for plugin pages: delegates prompt construction to
 * `lib/plugin-source-assist.ts` and opens the draft via `useAiBridge`.
 */
import { toast } from "@prismshadow/penguin-kit";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import {
  pluginSourceConfigRequest,
  type FailedPluginDownload,
  S,
  toastApiError,
  useAgentsToAsk,
} from "@prismshadow/penguin-web/internal";

export { pluginSourceConfigRequest, type FailedPluginDownload };

/**
 * Returns a handler that opens an AI chat to help configure plugin download sources, and answers
 * whether it did.
 */
export function usePluginSourceAssist(): (
  failed: readonly FailedPluginDownload[],
) => Promise<boolean> {
  const { openAiChat } = useAiBridge();
  const agentsToAsk = useAgentsToAsk();
  return async (failed) => {
    let request;
    try {
      request = pluginSourceConfigRequest(failed, await agentsToAsk(null));
    } catch (err) {
      toastApiError(err, { text: S.listFailed.agents });
      return false;
    }
    if (request === null) {
      toast.error(S.plugins.installModel.configureWithAiNoAgent);
      return false;
    }
    openAiChat(request);
    return true;
  };
}
