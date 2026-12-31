/** Deleting an Agent, after a question that names it and the machine it lives on. */
import { useState, type ReactNode } from "react";

import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  agentDisplayName,
  useProject,
  type PlacedAgent,
  followAgentDeletion,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { ConfirmDialog } from "./kit-parts";

export function useAgentDelete(reloadMachine: (machineId: string) => void) {
  const { currentProject, reloadAgents } = useProject();
  const projectId = currentProject?.projectId;
  const [deleting, setDeleting] = useState<PlacedAgent | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const name = deleting === null ? "" : agentDisplayName(deleting.agent);
  const machine = deleting?.on?.machine ?? null;

  const run = async () => {
    if (!projectId || !deleting) return;
    const machineId = machine?.machineId ?? null;
    const reload = async () => (machineId !== null ? reloadMachine(machineId) : reloadAgents());
    setBusy(true);
    setError(null);
    try {
      const answer = await api.deleteAgent(projectId, deleting.agent.agentId, machineId);
      setDeleting(null);
      // Its files go in the background, on a card that shows once that takes a while (an older
      // server answers after removing them).
      if (answer !== undefined)
        void followAgentDeletion({ projectId, machineId, name, deletion: answer.deletion });
      await reload();
    } catch (e) {
      setError(failureNode(e, { what: "an Agent could not be deleted" }));
      // Hired since the list was read: read again, it moves to the employees with its delete off.
      if (e instanceof ApiError && e.code === "agent_employed") void reload().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const dialog = (
    <ConfirmDialog
      open={deleting !== null}
      title={S.agent.deleteAgent}
      busy={busy}
      onClose={() => {
        setDeleting(null);
        setError(null);
      }}
      onConfirm={() => void run()}
      confirmLabel={S.common.delete}
    >
      <p>
        {deleting === null
          ? ""
          : machine === null
            ? S.agent.deleteConfirm(name)
            : S.agent.deleteConfirmOnMachine(name, machine.label)}
      </p>
      {error && <p className="mt-2 text-destructive">{error}</p>}
    </ConfirmDialog>
  );
  return { ask: setDeleting, dialog };
}
