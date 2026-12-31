/**
 * Opens a new conversation with a prompt in its composer, never sent: what reaches the model is
 * something a person read and pressed Send on. Typed text in the draft is parked first; the prompt
 * itself is `aiPrefill` (draft-cache.ts) and goes with the draft it seeds.
 */
import { useCallback } from "react";
import { useNavigate } from "react-router";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import { rememberProject, useAuth, useProject } from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  draftKey,
  loadDraft,
  parkActiveDraft,
  saveDraft,
} from "@prismshadow/penguin-library-session/web";
import type { DraftCache } from "@prismshadow/penguin-library-session/web";

export interface AiChatRequest {
  /** The agent that does the work (normally pickDefaultAgent's choice). */
  agentId: string;
  /** The whole prompt, instruction tail included (composeAiPrompt). */
  text: string;
  /** Pins the draft's Workspace ("" is the temporary Workspace); absent, the draft keeps its cached choice. */
  workspace?: string;
  /** Skills to preselect in the composer; absent or empty clears a stale selection. */
  skills?: string[];
  /** Pins the new conversation's model (a paired reference); absent, the draft keeps its cached carry-over. */
  modelRef?: ModelRefDto;
  /** Where `agentId` lives: the conversation opens there. None for this server. */
  machineId?: string | null;
}

/** What the draft page finds in `location.state` after openAiChat. */
export interface AiChatRouteState {
  agentId: string;
  workspace?: string;
  /** Travels with `workspace`, never alone: the draft applies a machine only with its path. */
  machineId?: string;
}

/**
 * The draft for a request. The model carries over unless the request names one; a leftover `/agent`
 * handoff doesn't, as it would send the prompt to another Agent.
 */
export function buildAiDraft(existing: DraftCache, req: AiChatRequest): DraftCache {
  const draft: DraftCache = {
    ...existing,
    agentId: req.agentId,
    text: req.text,
    skills: req.skills ?? [],
    aiPrefill: true,
  };
  if (req.machineId !== undefined && req.machineId !== null) {
    // A machine's agent runs there: the Workspace is one on that machine, recorded with it.
    draft.workspace = req.workspace ?? "";
    draft.machineId = req.machineId;
  } else if (req.workspace !== undefined) {
    // A path pinned here is a path on this server: a machine left from the cached draft would
    // create the Session over there.
    draft.workspace = req.workspace;
    delete draft.machineId;
  }
  if (req.modelRef !== undefined) draft.modelRef = req.modelRef;
  delete draft.handoffAgentId;
  delete draft.goal;
  return draft;
}

/** The route state carried to the draft page: only what was asked for, so a request that pins no Workspace leaves no `workspace` key behind. */
export function aiChatRouteState(req: AiChatRequest): AiChatRouteState {
  if (req.machineId !== undefined && req.machineId !== null) {
    return { agentId: req.agentId, workspace: req.workspace ?? "", machineId: req.machineId };
  }
  return {
    agentId: req.agentId,
    ...(req.workspace !== undefined ? { workspace: req.workspace } : {}),
  };
}

export function useAiBridge(): { openAiChat: (req: AiChatRequest) => void } {
  const navigate = useNavigate();
  const userId = useAuth().user?.userId ?? null;
  const { currentProject, setCurrentAgentId } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const openAiChat = useCallback(
    (req: AiChatRequest) => {
      // Without a user or Project there is no account-scoped cache slot to write; the jump still
      // happens, landing on an empty draft for the agent.
      if (userId && projectId) {
        parkActiveDraft(userId, projectId);
        const key = draftKey(userId, projectId);
        saveDraft(key, buildAiDraft(loadDraft(key), req));
      }
      // The current Agent is one of this server's: a machine's agent is named by the route alone.
      if (req.machineId === undefined || req.machineId === null) setCurrentAgentId(req.agentId);
      // A standalone workbench has its own ProjectProvider. The new shell must open the
      // Project whose draft was just saved, even if another tab changes the remembered choice.
      if (projectId) rememberProject(projectId);
      navigate(`/chat/${DRAFT_SESSION_ID}`, {
        state: { ...aiChatRouteState(req), projectId },
      });
    },
    [userId, projectId, setCurrentAgentId, navigate],
  );
  return { openAiChat };
}
