/**
 * The bridge from any "Create with AI" or "Fix with AI" surface into a new conversation, owned
 * by the session domain and exposed across domains as the `"session.openAiChat"` command
 * (PRFC-0017).
 *
 * The prompt is written into the active new-chat draft (the cache draft-view reads on mount),
 * the requested agent becomes the current one, and the route jumps to the draft page with the
 * request in location.state. Nothing is ever submitted here: sending stays the user's action.
 */
import { useCallback, useEffect } from "react";
import { useNavigate } from "react-router";
import type { ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  registerCommand,
  rememberProject,
  useAuth,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { DRAFT_SESSION_ID, parkActiveDraft } from "./draft-sessions";
import { draftKey, loadDraft, saveDraft, type DraftCache } from "./draft-cache";

/** Symmetric command id handled by {@link SessionAiChatLayer}. */
export const OPEN_AI_CHAT_COMMAND = "session.openAiChat";

export interface AiChatRequest {
  /** The agent that does the work (normally pickDefaultAgent's choice). */
  agentId: string;
  /** The whole prompt, instruction tail included (`composeAiPrompt`). */
  text: string;
  /** Pins the draft's Workspace (`""` is the temporary Workspace); absent keeps the cached choice. */
  workspace?: string;
  /** Skills to preselect in the composer; absent or empty clears a stale selection. */
  skills?: string[];
  /** Pins the new conversation's model; absent keeps the cached carry-over. */
  modelRef?: ModelRefDto;
  /** The machine `agentId` lives on; absent or null for an agent of this server. */
  machineId?: string | null;
}

/** What the draft page finds in `location.state` after `session.openAiChat`. */
export interface AiChatRouteState {
  agentId: string;
  workspace?: string;
  /** Travels with `workspace`, never alone: the draft applies a machine only with its path. */
  machineId?: string;
}

/**
 * The draft cache entry for a request, merged over what the active slot holds so the model
 * carry-over survives unless the request pins a model of its own.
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
    draft.workspace = req.workspace ?? "";
    draft.machineId = req.machineId;
  } else if (req.workspace !== undefined) {
    draft.workspace = req.workspace;
    delete draft.machineId;
  }
  if (req.modelRef !== undefined) draft.modelRef = req.modelRef;
  delete draft.handoffAgentId;
  return draft;
}

/** The route state carried to the draft page: only what was asked for. */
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
      if (userId && projectId) {
        parkActiveDraft(userId, projectId);
        const key = draftKey(userId, projectId);
        saveDraft(key, buildAiDraft(loadDraft(key), req));
      }
      if (req.machineId === undefined || req.machineId === null) setCurrentAgentId(req.agentId);
      if (projectId) rememberProject(projectId);
      navigate(`/chat/${DRAFT_SESSION_ID}`, {
        state: { ...aiChatRouteState(req), projectId },
      });
    },
    [userId, projectId, setCurrentAgentId, navigate],
  );
  return { openAiChat };
}

/**
 * Headless layer mounted once beside every page (`WebAppModule.layers`): registers the
 * `"session.openAiChat"` command so any domain or harness can open a prefilled draft without
 * importing `library/session`.
 */
export function SessionAiChatLayer() {
  const { openAiChat } = useAiBridge();
  useEffect(
    () =>
      registerCommand<AiChatRequest>(OPEN_AI_CHAT_COMMAND, {
        descriptor: { surface: "internal" },
        run: (req) => {
          openAiChat(req);
        },
      }),
    [openAiChat],
  );
  return null;
}
