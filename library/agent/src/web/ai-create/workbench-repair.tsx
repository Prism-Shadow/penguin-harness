/**
 * "Fix with AI" for a workbench whose files do not load: after a question, a new chat with the
 * prompt in its composer, unsent. It opens in a temporary Workspace of the server the workbench
 * lives on, with that server's default Agent, which reaches the folder by the path in the prompt.
 * It stands beside the bridge so that the workbenches module stays clear of the chat.
 */
import { useEffect, useState, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Button,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import { WandSparklesIcon } from "lucide-react";
import {
  apiErrorText,
  failureOf,
  pickDefaultAgent,
  readMachineAgents,
  S,
  toastFailure,
  toldFailure,
  useMachineInfo,
  useProject,
  type FailedWorkbench,
} from "@prismshadow/penguin-web/internal";
import { useAiBridge, type AiChatRequest } from "./ai-bridge";

/** Null when that server has no Agent to hand it to. */
export function workbenchRepairRequest(
  target: FailedWorkbench,
  agents: readonly AgentSummary[],
  machineLabel: string | null = null,
): AiChatRequest | null {
  const agent = pickDefaultAgent(agents);
  if (agent === null) return null;
  return {
    agentId: agent.agentId,
    text: S.workbenches.repairPrompt({
      id: target.workbenchId,
      name: target.name,
      agentId: target.agentId,
      machine: target.machineId === null ? null : { label: machineLabel },
      error: target.error,
    }),
    workspace: "",
    machineId: target.machineId,
  };
}

/**
 * `repair(target)` asks first. The Agents are read as the person confirms: a machine nobody has
 * asked yet has an empty list, which doesn't mean that it has no Agent.
 */
export function useWorkbenchRepair(): {
  repair: (target: FailedWorkbench) => void;
  modal: ReactNode;
  busy: boolean;
} {
  const { openAiChat } = useAiBridge();
  const {
    currentProject,
    agents: localAgents,
    agentsLoading,
    agentsFailure,
    reloadAgents,
  } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const [pending, setPending] = useState<FailedWorkbench | null>(null);
  const [busy, setBusy] = useState(false);
  /** A repair on this server whose Project list was just read: picked on the render that has it. */
  const [readHere, setReadHere] = useState<FailedWorkbench | null>(null);
  const machine = useMachineInfo(pending?.machineId ?? null);

  const settle = () => {
    setBusy(false);
    setPending(null);
  };
  const open = (target: FailedWorkbench, agents: readonly AgentSummary[], label: string | null) => {
    settle();
    const request = workbenchRepairRequest(target, agents, label);
    if (request === null) {
      toast.error(S.plugins.repairNoAgent);
      return;
    }
    openAiChat(request);
  };
  // The Project's store has applied the list by the time the read resolves, so the render that
  // carries `readHere` reads it.
  useEffect(() => {
    if (readHere === null) return;
    setReadHere(null);
    open(readHere, localAgents, null);
  }, [readHere]);

  const confirm = () => {
    const target = pending;
    if (target === null || projectId === null || busy) return;
    // A list that could not be read is read again: it is not an empty one.
    if (target.machineId === null && !agentsLoading && agentsFailure === null) {
      open(target, localAgents, null);
      return;
    }
    setBusy(true);
    if (target.machineId === null) {
      reloadAgents().then(
        () => setReadHere(target),
        (err: unknown) => {
          settle();
          toastFailure(
            failureOf(err, {
              text: S.workbenches.repairAgentsFailed(apiErrorText(err)),
              what: "the Agents to hand a workbench repair to could not be read",
            }),
          );
        },
      );
      return;
    }
    const label = machine?.label ?? null;
    readMachineAgents(projectId, target.machineId).then(
      (agents) => open(target, agents, label),
      (err: unknown) => {
        settle();
        // The store keeps a failed read as words (and rejects with them), which a machine's
        // answer can fill with its host names: they are masked as in every machine report.
        const words = err instanceof Error && err.message !== "" ? err.message : null;
        toastFailure(
          toldFailure(S.workbenches.repairAgentsFailed(words ?? S.common.unknownError), {
            what: "a machine's Agents could not be read for a workbench repair",
            detail: words,
            mask: { hosts: true, values: label === null ? [] : [label] },
          }),
        );
      },
    );
  };
  const modal =
    pending === null ? null : (
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
      >
        <AlertDialogContent aria-label={S.plugins.repairTitle(pending.name)}>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <WandSparklesIcon aria-hidden />
            </AlertDialogMedia>
            <AlertDialogTitle>{S.plugins.repairTitle(pending.name)}</AlertDialogTitle>
            <AlertDialogDescription>{S.plugins.repairBody(pending.name)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <Button disabled={busy} onClick={confirm}>
              {busy && <Spinner />}
              {S.plugins.repairOpen}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  return { repair: setPending, modal, busy };
}

/** The secondary button beside a failed pane's Reload, with the question it asks. */
export function WorkbenchRepairButton({ target }: { target: FailedWorkbench }) {
  const { currentProject } = useProject();
  const { repair, modal, busy } = useWorkbenchRepair();
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        // No draft to keep the prompt in until the Project is read: a moment, on a window opened
        // by its address.
        disabled={currentProject === null || busy}
        aria-busy={busy || undefined}
        onClick={() => repair(target)}
      >
        {busy ? <Spinner /> : <WandSparklesIcon aria-hidden />}
        {S.plugins.repair}
      </Button>
      {modal}
    </>
  );
}
