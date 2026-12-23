import { useCallback, useRef } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { removeFromSessionOrder, usePageWorkspace } from "@prismshadow/penguin-web/internal";

import { DRAFT_SESSION_ID, removeDraftSession } from "../chat";
import { docksOnScreen, openPanel, dockWorkspace } from "../dock";
import { useConversationActs } from "./conversation-acts";
import { afterLeaving, rowElement } from "./leaving-row";
import type { useMainSidebarFetchScope } from "./main-sidebar-fetch-scope";
import { startNewChat } from "./start-new-chat";

/** Consecutive live main statements 116..122, called once in original hook order. */
export function useMainSidebarArchiveSession(scope: ReturnType<typeof useMainSidebarFetchScope>) {
  const pages = usePageWorkspace();
  const {
    navigate,
    user,
    setCurrentAgentId,
    activeSessionId,
    currentProjectId,
    setSessionOrder,
    deletingDraft,
    setDeletingDraft,
    onNavigate,
    mineRef,
  } = scope;

  /** What a row on its way out leaves the focus to, run once the question it was asked in is gone. */
  const leftRef = useRef<() => void>(() => undefined);
  const settleFocus = useCallback(() => {
    const settle = leftRef.current;
    leftRef.current = () => undefined;
    // The dialog hands the focus back as it leaves the page.
    requestAnimationFrame(settle);
  }, []);

  const { run: conversationRun, dialogs: conversationDialogs } = useConversationActs(onNavigate);
  /**
   * The acts of a row here. A row that leaves by one of them leaves at once, also while the list
   * holds still under the hand, and a deleted one is dropped from the order in hand.
   */
  const rowActs = useCallback(
    (s: SessionInfo) =>
      conversationRun(s, {
        onStart: () => {
          mineRef.current.add(s.sessionId);
          leftRef.current = afterLeaving(rowElement("session", s.sessionId)?.closest("li"));
        },
        onRefused: () => {
          mineRef.current.delete(s.sessionId);
          leftRef.current = () => undefined;
        },
        onChanged: (row) => {
          if (row === null) setSessionOrder((order) => removeFromSessionOrder(order, s.sessionId));
          else if (row.archived) settleFocus();
        },
        onClosed: settleFocus,
      }),
    [conversationRun, setSessionOrder, mineRef, settleFocus],
  );

  const go = (to: string) => {
    const result = navigate(to);
    onNavigate?.();
    return result;
  };

  /** New chat, from any of the list's buttons (start-new-chat.ts). */
  const newChat = (options?: Parameters<typeof startNewChat>[1]) =>
    startNewChat(
      { navigate, user, projectId: currentProjectId, setCurrentAgentId, pages, onNavigate },
      options,
    );

  /**
   * A Workspace group's "Browse files": the dock's Files panel on that directory. A page already
   * on it — the open conversation's Workspace, or the folder the draft picked, on the same
   * machine — only brings the panel up. Anywhere else lands on a new-chat draft for the folder,
   * the group's "+", whose Files panel is addressed by the directory itself: the dock belongs to
   * the conversation on screen, so a folder another conversation is in has no panel here.
   */
  const browseFiles = (path: string, machineId: string | null) => {
    const here = dockWorkspace();
    if (docksOnScreen() && here !== null && here.path === path && here.machineId === machineId) {
      openPanel("workspace");
      onNavigate?.();
      return;
    }
    newChat({ workspace: path, ...(machineId ? { machineId } : {}), browseFiles: true });
  };

  /** Confirmed parked-draft deletion: drops the entry; a deleted draft that is open falls back to the plain new-chat page. */
  const confirmDeleteDraft = () => {
    if (!deletingDraft) return;
    leftRef.current = afterLeaving(rowElement("draft", deletingDraft.id)?.closest("li"));
    if (user && currentProjectId) {
      removeDraftSession(user.userId, currentProjectId, deletingDraft.id);
    }
    if (activeSessionId === deletingDraft.id) navigate(`/chat/${DRAFT_SESSION_ID}`);
    setDeletingDraft(null);
  };
  return {
    ...scope,
    rowActs,
    conversationDialogs,
    leftRef,
    settleFocus,
    go,
    newChat,
    browseFiles,
    confirmDeleteDraft,
  };
}
