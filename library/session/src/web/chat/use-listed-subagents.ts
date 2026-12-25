import { useEffect, useMemo, useState } from "react";
import { getChildSessions } from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

/**
 * The server's running state for the children whose records this page does not hold: a
 * `run_subagent` card the history page left as a bare pointer (the child's subtree passed the
 * page's byte cap). Read from the subagent listing, which derives it from each child's Trace by
 * the rule the page applies to the records it does hold (agent-topology.ts childRunning). Fetched
 * only while such a card is on the page, again whenever `change` moves (the Session's state).
 */
export function useListedSubagents(
  sessionId: string | null,
  machineId: string | null,
  model: StreamModel,
  version: number,
  change: string,
): ReadonlyMap<string, boolean> | undefined {
  const pointers = useMemo(
    () =>
      model.items.some(
        (item) => item.kind === "tool_call" && !item.subagent && item.subagentPointer !== undefined,
      ),
    // The model mutates in place; `version` moves with every change to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, version],
  );
  const [listed, setListed] = useState<ReadonlyMap<string, boolean> | undefined>(undefined);
  useEffect(() => {
    if (!sessionId || !pointers) {
      setListed(undefined);
      return;
    }
    let current = true;
    getChildSessions(sessionId, undefined, machineId)
      .then((page) => {
        if (current) {
          setListed(new Map(page.items.map((child) => [child.sessionId, child.running === true])));
        }
      })
      .catch(() => {
        // A failed read leaves the fallback empty: those chips read as not running.
        if (current) setListed(undefined);
      });
    return () => {
      current = false;
    };
  }, [sessionId, machineId, pointers, change]);
  return listed;
}
