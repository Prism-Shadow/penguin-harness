/** The alarm clock on the row of a conversation that a scheduled task will still run in. */
import { useEffect, useMemo, useRef } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  S,
  useConversationId,
  useLocalShown,
  useProject,
  useSessionsBase,
  type RowAction,
} from "@prismshadow/penguin-web/internal";
import { pendingScheduleSessions } from "./schedule-panel-state";
import { useSchedulesAcross } from "./schedule-store";

function useScheduledLabel(): (s: SessionInfo) => string | null {
  const { currentProject } = useProject();
  const { machineIds } = useSessionsBase();
  const localShown = useLocalShown();
  // The list shows every Agent's conversations, on every machine: once this window's own are on
  // screen, the machines are asked too. Opening a conversation reads them again.
  const items = useSchedulesAcross(
    currentProject?.projectId ?? null,
    localShown ? machineIds : [],
    useConversationId() ?? "",
  );
  const pending = useMemo(
    () => items && [...pendingScheduleSessions(items)].sort().join("\n"),
    [items],
  );
  // Until another Project has answered, the marks on screen stand.
  const last = useRef("");
  useEffect(() => {
    if (pending !== null) last.current = pending;
  }, [pending]);
  const scheduled = pending ?? last.current;
  // The same conversations give the same function: no row is drawn again.
  return useMemo(() => {
    const ids = new Set(scheduled.split("\n"));
    return (s) => (ids.has(s.sessionId) ? S.chat.sessionScheduled : null);
  }, [scheduled]);
}

export const scheduledRowMark: RowAction = {
  sessionMark: { kind: "scheduled", useLabel: useScheduledLabel },
};
