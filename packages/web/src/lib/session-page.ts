import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { PageAgent } from "./page-agent";
import { machineForSession } from "./session-machines";
import { pageSessionId, type OpenPage } from "./page-layout";

/**
 * Whether a page shows this conversation of this machine: by the Session its host authorized,
 * by its machine-qualified address, or else as the ordinary page of a Session routed by its id.
 */
export function readsSession(
  page: OpenPage,
  sessionId: string,
  projectId: string,
  machineId: string | null,
): boolean {
  if (page.kind !== "session" || pageSessionId(page) !== sessionId) return false;
  if (page.sessionHost)
    return (
      page.sessionHost.session.projectId === projectId && page.sessionHost.machineId === machineId
    );
  const query = new URL(page.path, "http://localhost").searchParams;
  if (query.has("machine"))
    return query.get("project") === projectId && (query.get("machine") || null) === machineId;
  return machineForSession(sessionId) === machineId;
}

/** A workbench can move only between live chats of its own Agent on its own machine. */
export function workbenchSession(
  page: OpenPage,
  sessions: readonly SessionInfo[],
  { agentId, projectId, machineId }: PageAgent,
) {
  const id = pageSessionId(page);
  if (!readsSession(page, id, projectId, machineId)) return;
  // A live row tracks renames and archives. A separately authorized draft must never take
  // its data from a same-ID row on another machine.
  const row =
    !page.sessionHost?.isolatedDraft && machineForSession(id) === machineId
      ? sessions.find((s) => s.sessionId === id)
      : undefined;
  const session = row ?? page.sessionHost?.session;
  if (
    session &&
    !session.archived &&
    session.projectId === projectId &&
    session.agentId === agentId
  )
    return session;
}
