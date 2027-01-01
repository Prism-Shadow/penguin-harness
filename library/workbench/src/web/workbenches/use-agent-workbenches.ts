import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getWorkbenches } from "../api";
import {
  runningWorkbenches,
  WORKBENCH_UPDATED_EVENT,
  type WorkbenchUpdatedDetail,
} from "./workbench-tabs";
import { failureNode, useSafeMode } from "@prismshadow/penguin-web/internal";

export function useAgentWorkbenches(
  projectId: string | undefined,
  agentId: string | undefined,
  machineId: string | null,
) {
  const safe = useSafeMode();
  // Don't hand a file to the previous Agent while this one's list is loading.
  const scope = JSON.stringify([projectId, agentId, machineId, safe]);
  type Snapshot = {
    scope: string;
    rows: ReturnType<typeof runningWorkbenches>;
    failure?: ReactNode;
  };
  const [result, setResult] = useState<Snapshot>();
  const latest = useRef<Promise<Snapshot> | null>(null);
  useEffect(() => {
    if (!projectId || !agentId || safe) {
      setResult(undefined);
      return;
    }
    const load = () => {
      const request = getWorkbenches(projectId, agentId, machineId).then(
        (list) => ({ scope, rows: runningWorkbenches(list) }),
        (err) => ({
          scope,
          rows: [],
          failure: failureNode(err, { what: "workbenches could not be read" }),
        }),
      );
      latest.current = request;
      void request.then((next) => {
        if (request === latest.current) setResult(next);
      });
    };
    const updated = (event: Event) => {
      const info = (event as CustomEvent<WorkbenchUpdatedDetail>).detail;
      if (info?.projectId !== projectId || info.agentId !== agentId) return;
      if ((info.machineId ?? null) === machineId) load();
    };
    load();
    window.addEventListener(WORKBENCH_UPDATED_EVENT, updated);
    return () => {
      latest.current = null;
      window.removeEventListener(WORKBENCH_UPDATED_EVENT, updated);
    };
  }, [agentId, machineId, projectId, safe, scope]);

  // A click can precede the first answer. Share the in-flight read, but never give that
  // click to a workbench installed while it was waiting.
  const atSelection = useCallback(async () => {
    const request = latest.current;
    const list = await request;
    return request === latest.current && list ? list.rows : [];
  }, []);
  const current = result?.scope === scope ? result : { rows: safe ? [] : null, failure: null };
  return { ...current, atSelection };
}
