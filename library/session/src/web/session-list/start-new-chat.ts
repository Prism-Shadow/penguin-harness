import type { useAuth, useProject } from "@prismshadow/penguin-web/internal";
import type { usePageWorkspace } from "@prismshadow/penguin-web/internal";
import type { NavigateFunction } from "react-router";

import { DRAFT_SESSION_ID, hasUnsentDraft, prepareNewChatDraft } from "../chat";

export interface NewChatPlace {
  navigate: NavigateFunction;
  user: ReturnType<typeof useAuth>["user"];
  projectId: string | null;
  setCurrentAgentId: ReturnType<typeof useProject>["setCurrentAgentId"];
  pages: ReturnType<typeof usePageWorkspace>;
  onNavigate?: (() => void) | undefined;
}

/**
 * New chat: enters draft state (/chat/new) without creating a Session — Model / Workspace /
 * approval mode are all chosen on the draft input card, and the Session is only actually
 * created when the first message is sent. Route state carries only what the clicked entry
 * is about: the agent-mode group header's "+" names that group's Agent, the workspace-mode
 * group header's "+" names that group's Workspace path ("" = a temporary workspace), and the
 * pinned "New chat" and the header's create button name nothing. Every field left unnamed
 * starts on the Project's new-chat defaults, then the built-in fallback (new-chat.ts).
 */
export function startNewChat(
  { navigate, user, projectId, setCurrentAgentId, pages, onNavigate }: NewChatPlace,
  {
    agentId,
    workspace,
    machineId,
    browseFiles,
  }: { agentId?: string; workspace?: string; machineId?: string; browseFiles?: boolean } = {},
): void {
  if (
    agentId === undefined &&
    workspace === undefined &&
    !browseFiles &&
    user &&
    projectId &&
    hasUnsentDraft(user.userId, projectId) &&
    pages?.resumeDraft()
  ) {
    onNavigate?.();
    return;
  }
  // Typed-but-unsent text in the ACTIVE new-chat draft becomes a parked draft
  // conversation first (a row in the list below, sendable anytime — draft-sessions.ts),
  // so this click always lands on an empty composer and never silently shelves content;
  // the selections a text-less earlier visit left behind are released with it.
  if (user && projectId) prepareNewChatDraft(user.userId, projectId);
  if (agentId) setCurrentAgentId(agentId);
  const state = {
    ...(agentId ? { agentId } : {}),
    // The machine travels WITH the path, always — including its absence. A path names a
    // different directory on every machine, so handing the composer one without the other
    // is handing it a directory it cannot find.
    ...(workspace !== undefined ? { workspace, machineId } : {}),
    // The chat page opens the dock's Files panel on arrival (a group's "Browse files").
    ...(browseFiles === true ? { browseFiles } : {}),
  };
  navigate(`/chat/${DRAFT_SESSION_ID}`, Object.keys(state).length > 0 ? { state } : undefined);
  onNavigate?.();
}
