/** What the shell does when a row of the palette is chosen. */
import { useMemo } from "react";
import { useNavigate } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { DRAFT_SESSION_ID, prepareNewChatDraft } from "@prismshadow/penguin-library-session/web";
import { agentSettingsPath } from "../../lib/agent-location";
import { leaveRunningPages } from "../../lib/frame-unsaved";
import { machineForSession } from "../../lib/session-machines";
import { useAuth } from "../../state/auth";
import { rememberProject, rememberSelection, useProject } from "../../state/project";

export interface ShellActions {
  openSession: (s: SessionInfo) => void;
  /** `projectId` names another Project's Agent: choosing it goes there. */
  chatWithAgent: (agentId: string, machineId: string | null, projectId?: string) => void;
  openAgent: (agentId: string, machineId: string | null, projectId?: string) => void;
  chatInFolder: (workspace: string, machineId: string | null) => void;
  go: (path: string) => void;
}

export function useShellActions(): ShellActions {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentProject, setCurrentAgentId, setCurrentProjectId } = useProject();
  const userId = user?.userId ?? null;
  const projectId = currentProject?.projectId ?? null;
  return useMemo(() => {
    // Typed-but-unsent draft text becomes a parked draft first, as every New chat does (new-chat.ts).
    const draft = (state: Record<string, unknown>) => {
      if (userId !== null && projectId !== null) prepareNewChatDraft(userId, projectId);
      void navigate(`/chat/${DRAFT_SESSION_ID}`, { state });
    };
    /**
     * A row of another Project is that Project's: choosing it (never the place picker) makes it
     * current, then goes there once the switch has committed — a page that names an Agent
     * belongs to the Project it was opened under (lib/use-opened-in-project.ts).
     */
    const inProject = (target: string | undefined, go: () => void) => {
      if (target === undefined || target === projectId) return go();
      void leaveRunningPages(() => {
        rememberProject(target);
        setCurrentProjectId(target);
        setTimeout(go, 0);
      }, target);
    };
    return {
      openSession: (s) =>
        inProject(s.projectId, () => {
          // The current Agent follows the opened Session's, as the sidebar's row does.
          if (machineForSession(s.sessionId) === null) setCurrentAgentId(s.agentId);
          void navigate(`/chat/${s.sessionId}`);
        }),
      chatWithAgent: (agentId, machineId, target) => {
        if (target !== undefined && target !== projectId) {
          rememberSelection(target, agentId);
          return inProject(target, () =>
            navigate(`/chat/${DRAFT_SESSION_ID}`, { state: { agentId, projectId: target } }),
          );
        }
        // A machine's Agent is not one of this server's, so it cannot be the current Agent: the
        // draft takes it from the route state with the machine's temporary workspace (agents-page.tsx).
        if (machineId === null) setCurrentAgentId(agentId);
        draft(machineId === null ? { agentId } : { agentId, workspace: "", machineId });
      },
      openAgent: (agentId, machineId, target) =>
        inProject(target, () => void navigate(agentSettingsPath(agentId, machineId))),
      chatInFolder: (workspace, machineId) =>
        draft(machineId === null ? { workspace } : { workspace, machineId }),
      go: (path) => void navigate(path),
    };
  }, [navigate, userId, projectId, setCurrentAgentId, setCurrentProjectId]);
}
