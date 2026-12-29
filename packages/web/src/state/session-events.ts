import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { forgetSessionFiles } from "../lib/attachment-tray/kept-files";
import { WORKBENCH_BUILDING_EVENT, WORKBENCH_UPDATED_EVENT } from "../lib/workbench-tabs";
import { publishMachinesChanged } from "./machines";
import type { SessionsStore } from "./sessions-store";
import type { UserEventHandler } from "./user-events";

/**
 * Takes one event of the user's own channel (/api/events) or of a machine's into the list. That
 * connection outlives every switch, so whatever concerns more than the open conversation comes on
 * it. What the list has no part in goes to the features' `handlers`.
 */
export function applyUserEvent(
  store: SessionsStore,
  handlers: readonly UserEventHandler[],
  ev: ServerEvent,
  onWebUpdated: () => void,
  /** The machine the event came from; null for this server. */
  source: string | null = null,
): void {
  const list = store.getState();
  // A machine's Projects carry this server's ids, so another Project's event is told by its id.
  const isHere = "projectId" in ev && ev.projectId === list.projectId;
  const tellPage = (name: string, workbenchId?: string) => {
    if (!("agentId" in ev)) return;
    const { projectId, agentId } = ev;
    const machine = source ? { machineId: source } : {};
    const detail = { projectId, agentId, ...(workbenchId ? { workbenchId } : {}), ...machine };
    window.dispatchEvent(new CustomEvent(name, { detail }));
  };
  switch (ev.type) {
    case "machines_changed":
      if (source === null) publishMachinesChanged();
      return;
    case "web_updated":
      // This window runs this server's web, not a machine's.
      if (source === null) onWebUpdated();
      return;
    case "session_created":
      // What a program opens is archived until kept, and a subagent is in no list. An older
      // server sends no row.
      if (ev.source !== "user" || !isHere) return;
      if (ev.session === undefined) void list.reload();
      else list.addCreated(ev.session, source);
      return;
    case "session_deleted":
      void forgetSessionFiles(ev.sessionId);
      list.noteListingChange({ ...idsOf(ev), kind: "deleted" });
      return;
    case "session_archived":
      list.noteListingChange({ ...idsOf(ev), kind: ev.archived ? "archived" : "unarchived" });
      return;
    case "session_state": {
      const row = { lastActiveAt: ev.lastActiveAt, hasTrace: ev.hasTrace };
      list.setStatus(ev.sessionId, ev.state, row);
      if (isHere && !list.sessions.some((s) => s.sessionId === ev.sessionId))
        void list.adoptLiveSession(ev.sessionId, source, ev.state, row);
      return;
    }
    case "session_title":
      list.setTitle(ev.sessionId, ev.title);
      return;
    case "session_background": {
      const { sessionId, processes, subagents } = ev;
      const none = processes === 0 && subagents === 0;
      list.setBackgroundTasks(sessionId, none ? undefined : { processes, subagents });
      return;
    }
    case "session_approvals":
      list.setPendingApprovals(ev.sessionId, ev.count);
      return;
    case "session_unsaved":
      list.setUnsaved(ev.sessionId, ev.unsaved ?? undefined);
      return;
    case "resync_required":
      // An unknown number of the events above was lost while the connection was away. The statuses
      // heard go too: no fetch here renews them, and company mode reads them first.
      if (source === null) publishMachinesChanged();
      store.setState({ liveStatuses: new Map() });
      void list.reload();
      for (const handler of handlers) handler.resync?.(source);
      return;
  }
  for (const handler of handlers) handler.event(ev, source);
  switch (ev.type) {
    // Each may have made a conversation the sidebar lists.
    case "org_run":
    case "schedule_fired":
      if (isHere) void list.reload();
      return;
    case "workbench_updated":
    case "workbench_removed":
      return tellPage(WORKBENCH_UPDATED_EVENT);
    case "workbench_building":
      return tellPage(WORKBENCH_BUILDING_EVENT, ev.workbenchId);
  }
}

const idsOf = ({ sessionId, projectId }: { sessionId: string; projectId: string }) => ({
  sessionId,
  projectId,
});
