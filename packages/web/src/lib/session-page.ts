import { matchPath } from "react-router";
import { machineForSession } from "./session-machines";
import { pageSessionId, type OpenPage } from "./page-layout";

/** Only a machine-qualified chat names its Project. An empty machine means this server. */
export function chatAddress(pathname: string, params: URLSearchParams) {
  const sessionId = matchPath("/chat/:sessionId", pathname)?.params.sessionId;
  const projectId = sessionId && params.has("machine") ? params.get("project") || null : null;
  return { sessionId, projectId };
}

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
