/** The conversations waiting for the person, but for the one on screen (lib/waiting-sessions.ts). */
import { useMemo } from "react";
import { useMatch, useNavigate } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { pageSessionId } from "../lib/page-layout";
import { usePageWorkspace } from "../lib/page-workspace-context";
import { sessionAppPair } from "../lib/session-app-dock";
import { noteSessionSeen } from "../lib/session-seen";
import { waitingSessions } from "../lib/waiting-sessions";
import { useProject } from "./project";
import { useSessions } from "./sessions";

/** The conversation on screen: the page's own, or the one an app's page stands beside. */
function useOpenSessionId(): string | null {
  const routed = useMatch("/chat/:sessionId")?.params.sessionId;
  const workspace = usePageWorkspace();
  const beside = workspace && sessionAppPair(workspace.layout)?.session;
  return routed ?? (beside ? pageSessionId(beside) : null);
}

export function useWaitingSessions(): SessionInfo[] {
  const { sessions } = useSessions();
  const openId = useOpenSessionId();
  return useMemo(() => waitingSessions(sessions, openId), [sessions, openId]);
}

/** Opens a conversation as its row in the sidebar does: read, and its Agent the current one. */
export function useOpenWaiting(): (session: SessionInfo) => void {
  const navigate = useNavigate();
  const { currentProject, setCurrentAgentId } = useProject();
  return (session) => {
    noteSessionSeen(currentProject?.projectId ?? null, session.sessionId, session.lastActiveAt);
    setCurrentAgentId(session.agentId);
    void navigate(`/chat/${session.sessionId}`);
  };
}
