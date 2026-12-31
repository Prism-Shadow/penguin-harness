/**
 * "Fix with AI" for a plugin this build can't fully run: after a question, a new chat in a
 * temporary Workspace with the prompt in its composer, unsent.
 */
import { useState, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  toast,
} from "@prismshadow/penguin-kit";
import { WandSparklesIcon } from "lucide-react";
import {
  S,
  apiErrorText,
  failureOf,
  pickDefaultAgent,
  toastFailure,
  useAgentsToAsk,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge } from "@prismshadow/penguin-web/internal-hub";
import type { AiChatRequest } from "@prismshadow/penguin-web/internal-hub";

/** The plugin to repair, as its row has it. */
export interface RepairTarget {
  specifier: string;
  /** The whole plugin is left out, rather than running without part of itself. */
  disabled: boolean;
  /** The platform's reason, verbatim. */
  reason: string;
  /** The machine whose install it is; absent or null for this server's. */
  machineId?: string | null;
}

/** With an Agent of the server the plugin is on; null when it has none. */
export function repairChatRequest(
  target: RepairTarget,
  agents: readonly AgentSummary[],
): AiChatRequest | null {
  const agent = pickDefaultAgent(agents);
  if (agent === null) return null;
  const machineId = target.machineId ?? null;
  return {
    agentId: agent.agentId,
    text: S.plugins.repairPrompt(target.specifier, target.disabled, target.reason),
    workspace: "",
    ...(machineId !== null ? { machineId } : {}),
  };
}

/** `repair(target)` asks first; `modal` is the question, to render once on the page. */
export function usePluginRepair(): {
  repair: (target: RepairTarget) => void;
  modal: ReactNode;
} {
  const { openAiChat } = useAiBridge();
  const [pending, setPending] = useState<RepairTarget | null>(null);
  const agentsToAsk = useAgentsToAsk();
  const confirm = async () => {
    if (pending === null) return;
    const target = pending;
    setPending(null);
    let request;
    try {
      request = repairChatRequest(target, await agentsToAsk(target.machineId ?? null));
    } catch (err) {
      toastFailure(
        failureOf(err, {
          text: S.workbenches.repairAgentsFailed(apiErrorText(err)),
          what: "the Agents to hand a plugin repair to could not be read",
          mask: { hosts: true },
        }),
      );
      return;
    }
    if (request === null) {
      toast.error(S.plugins.repairNoAgent);
      return;
    }
    openAiChat(request);
  };
  const modal =
    pending === null ? null : (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <WandSparklesIcon />
            </AlertDialogMedia>
            <AlertDialogTitle>{S.plugins.repairTitle(pending.specifier)}</AlertDialogTitle>
            <AlertDialogDescription>
              {S.plugins.repairBody(pending.specifier)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="outline">{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirm()}>
              {S.plugins.repairOpen}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  return { repair: setPending, modal };
}
