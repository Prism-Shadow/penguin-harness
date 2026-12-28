import { useEffect, useState, type ReactNode } from "react";
import {
  getWorkbenches,
  runningWorkbenches,
  WORKBENCH_UPDATED_EVENT,
  failureNode,
  useSafeMode,
} from "@prismshadow/penguin-web/internal";

export function useAgentWorkbenches(
  projectId: string | undefined,
  agentId: string | undefined,
  machineId: string | null,
) {
  const safe = useSafeMode();
  // Don't hand a file to the previous Agent while this one's list is loading.
  const scope = JSON.stringify([projectId, agentId, machineId, safe]);
  const [result, setResult] = useState<{
    scope: string;
    rows: ReturnType<typeof runningWorkbenches>;
    failure?: ReactNode;
  }>();
  useEffect(() => {
    if (!projectId || !agentId || safe) {
      setResult(undefined);
      return;
    }
    let current = 0;
    let live = true;
    const load = async () => {
      const request = ++current;
      try {
        const list = await getWorkbenches(projectId, agentId, machineId);
        if (live && request === current) {
          setResult({ scope, rows: runningWorkbenches(list) });
        }
      } catch (err) {
        if (live && request === current) {
          setResult({
            scope,
            rows: [],
            failure: failureNode(err, { what: "workbenches could not be read" }),
          });
        }
      }
    };
    void load();
    window.addEventListener(WORKBENCH_UPDATED_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, load);
    };
  }, [agentId, machineId, projectId, safe, scope]);
  return result?.scope === scope ? result : { rows: safe ? [] : null, failure: null };
}
