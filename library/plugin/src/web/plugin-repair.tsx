/**
 * "Fix with AI" for an installed plugin the running build cannot fully run (the server's
 * `InstalledPlugin.unsatisfied`): a confirm that says what is about to happen, then the same
 * hand-off every "with AI" surface uses — a new chat in a temporary Workspace with the repair
 * prompt in its composer, never sent on the user's behalf. The repair may change an
 * installed plugin, so reading the prompt and pressing send stays the user's step.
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
} from "@prismshadow/penguin-kit";
import { toastError } from "@prismshadow/penguin-ui";
import { WandSparklesIcon } from "lucide-react";
import { S, pickDefaultAgent } from "@prismshadow/penguin-web/internal";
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

/**
 * The chat a repair opens: the Agent that carries the preinstalled library (see
 * pickDefaultAgent) among `agents` — those of the server the plugin is installed on, so a
 * machine's plugin is repaired by one of that machine's Agents, on that machine — the temporary
 * Workspace — the plugin is not in any Workspace of the user's, and a repair must not start
 * inside one — and the prompt. Null when that server has no Agent to hand it to.
 */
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

/**
 * `repair(target)` asks first; `modal` is the question, to render once on the page. `agents` are
 * this server's Agents, `agentsOn` a machine's.
 */
export function usePluginRepair(
  agents: readonly AgentSummary[],
  agentsOn: (machineId: string) => readonly AgentSummary[] = () => [],
): {
  repair: (target: RepairTarget) => void;
  modal: ReactNode;
} {
  const { openAiChat } = useAiBridge();
  const [pending, setPending] = useState<RepairTarget | null>(null);
  const confirm = () => {
    if (pending === null) return;
    const machineId = pending.machineId ?? null;
    const request = repairChatRequest(pending, machineId === null ? agents : agentsOn(machineId));
    setPending(null);
    if (request === null) {
      toastError(S.plugins.repairNoAgent);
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
            <AlertDialogAction onClick={confirm}>{S.plugins.repairOpen}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  return { repair: setPending, modal };
}
