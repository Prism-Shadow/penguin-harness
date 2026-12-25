import { useCallback } from "react";
import {
  publishMachineAgentsChanged,
  readMachineAgents,
  useProject,
} from "@prismshadow/penguin-web/internal";

/**
 * Reads the Agent list again after a write that moved something it says (a name, a picture, a
 * count): this server's, or that of the machine the Agent lives on. An Agent's page shows these
 * counts, so a list left as it was would contradict the part one comes back from.
 */
export function useAgentListReload(machineId: string | null): () => Promise<void> {
  const { currentProject, reloadAgents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  return useCallback(async () => {
    if (machineId === null) return reloadAgents();
    publishMachineAgentsChanged(machineId);
    // A machine that can't be asked now is read once it is back.
    if (projectId !== null) await readMachineAgents(projectId, machineId).catch(() => undefined);
  }, [machineId, projectId, reloadAgents]);
}
