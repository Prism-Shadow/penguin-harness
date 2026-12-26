/**
 * Which subagents run, by the server's word. The call that starts one in the background is over at
 * once, so its row can't tell from the call how long the subagent goes on. A context, so that only
 * those rows are drawn anew when one starts or ends.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";

const RunningSubagents = createContext<ReadonlySet<string>>(new Set());

export function RunningSubagentsProvider({
  subagents,
  children,
}: {
  subagents: readonly SubagentRuntimeInfo[];
  children: ReactNode;
}) {
  // The list comes anew with every state of the task; the set only when another one runs.
  const ids = JSON.stringify(subagents.filter((one) => one.running).map((one) => one.sessionId));
  const running = useMemo(() => new Set(JSON.parse(ids) as string[]), [ids]);
  return <RunningSubagents value={running}>{children}</RunningSubagents>;
}

export function useSubagentRuns(sessionId: string): boolean {
  return useContext(RunningSubagents).has(sessionId);
}
