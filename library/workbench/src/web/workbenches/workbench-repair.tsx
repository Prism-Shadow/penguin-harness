/**
 * "Fix with AI" for a workbench whose files do not load: a confirm that says what is about to
 * happen, then triggers the `"session.openAiChat"` command for the default Agent in a temporary
 * Workspace with the repair prompt in its composer, never sent on the user's behalf.
 */
import type { FailedWorkbench } from "./workbench-load-failure";
import { useEffect, useState, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-library-agent/types";
import { Button, ConfirmModal, GlyphIcon, ICONS, toastError } from "@prismshadow/penguin-ui";
import {
  apiErrorText,
  executeCommand,
  failureOf,
  pickDefaultAgent,
  readMachineAgents,
  S,
  toastFailure,
  toldFailure,
  useMachineInfo,
  useProject,
} from "@prismshadow/penguin-web/internal";
export interface WorkbenchRepairRequest {
  agentId: string;
  text: string;
  workspace: string;
  machineId?: string | null;
}

/**
 * The chat a repair opens: the default Agent of the server the workbench lives on, that server's
 * temporary Workspace, and the prompt. Null when that server has no Agent to hand it to.
 */
export function workbenchRepairRequest(
  target: FailedWorkbench,
  agents: readonly AgentSummary[],
  machineLabel: string | null = null,
): WorkbenchRepairRequest | null {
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

export function useWorkbenchRepair(): {
  repair: (target: FailedWorkbench) => void;
  modal: ReactNode;
  busy: boolean;
} {
  const { currentProject, agents: localAgents, agentsLoading, reloadAgents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const [pending, setPending] = useState<FailedWorkbench | null>(null);
  const [busy, setBusy] = useState(false);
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
      toastError(S.plugins.repairNoAgent);
      return;
    }
    void executeCommand("session.openAiChat", request);
  };
  useEffect(() => {
    if (readHere === null) return;
    setReadHere(null);
    open(readHere, localAgents, null);
  }, [readHere]);

  const confirm = () => {
    const target = pending;
    if (target === null || projectId === null || busy) return;
    if (target.machineId === null && !agentsLoading) {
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
      <ConfirmModal
        open
        title={S.plugins.repairTitle(pending.name)}
        tone="primary"
        glyph={ICONS.wand}
        confirmLabel={S.plugins.repairOpen}
        cancelLabel={S.common.cancel}
        busy={busy}
        onClose={() => {
          if (!busy) setPending(null);
        }}
        onConfirm={confirm}
      >
        <p>{S.plugins.repairBody(pending.name)}</p>
      </ConfirmModal>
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
        variant="secondary"
        disabled={currentProject === null}
        loading={busy}
        leading={<GlyphIcon d={ICONS.sparkles} />}
        onClick={() => repair(target)}
      >
        {S.plugins.repair}
      </Button>
      {modal}
    </>
  );
}
