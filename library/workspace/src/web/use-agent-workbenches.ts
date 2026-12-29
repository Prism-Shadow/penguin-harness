import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  getWorkbenches,
  runningWorkbenches,
  WORKBENCH_UPDATED_EVENT,
  type WorkbenchUpdatedDetail,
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
  type Snapshot = {
    scope: string;
    rows: ReturnType<typeof runningWorkbenches>;
    installed?: ReturnType<typeof runningWorkbenches>;
    failure?: ReactNode;
  };
  const [result, setResult] = useState<Snapshot>();
  const latest = useRef<Promise<Snapshot> | null>(null);
  const reload = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!projectId || !agentId || safe) {
      setResult(undefined);
      return;
    }
    const load = () => {
      const request = getWorkbenches(projectId, agentId, machineId).then(
        (list) => ({
          scope,
          rows: runningWorkbenches(list),
          installed: list.enabled === false ? undefined : list.workbenches,
        }),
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
    reload.current = load;
    load();
    window.addEventListener(WORKBENCH_UPDATED_EVENT, updated);
    return () => {
      reload.current = null;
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
  const current =
    result?.scope === scope
      ? result
      : { rows: safe ? [] : null, failure: null, installed: undefined };
  // Installation itself sends update events. If one supersedes the explicit
  // refresh, use its result rather than taking an empty selection for a miss.
  async function afterInstall() {
    const refresh = reload.current;
    refresh?.();
    while (refresh && refresh === reload.current) {
      const request = latest.current;
      const list = await request;
      if (request === latest.current && list?.scope === scope) return list.rows;
      if (!request || request === latest.current) break;
    }
    return [];
  }
  return { ...current, atSelection, afterInstall };
}
