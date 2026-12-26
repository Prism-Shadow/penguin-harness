import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  DRAFT_SESSION_ID,
  latestConversation,
  withoutOrgSessions,
} from "@prismshadow/penguin-web/internal";

/**
 * The conversation this window is deleting while it is on screen. Whoever deletes it here takes the
 * page to the next conversation, and the server's word that the Session is gone may come first:
 * until the page has left, it goes on showing what it showed (main-chat-routing.tsx). A
 * conversation deleted anywhere else is not in here, and its page stays and says so.
 */
const leaving = new Set<string>();

/** Call before the request. The result takes the mark back, for a deletion that failed. */
export function leaveSession(sessionId: string): () => void {
  leaving.add(sessionId);
  return () => leftSession(sessionId);
}

/** The page has gone from the screen: coming back to it, it says that the conversation is gone. */
export function leftSession(sessionId: string): void {
  leaving.delete(sessionId);
}

export const isLeaving = (sessionId: string | null): boolean =>
  sessionId !== null && leaving.has(sessionId);

/**
 * The words left unsent in conversations this window deleted, by the key of the draft that went
 * with them (chat/draft-cache.ts): Back to such a conversation still has them on its page, which
 * stores them again.
 */
const leftWords = new Map<string, string>();

export const leftWordsOf = (draftKey: string): string => leftWords.get(draftKey) ?? "";

export function keepLeftWords(draftKey: string, text: string): void {
  if (text.trim() === "") leftWords.delete(draftKey);
  else leftWords.set(draftKey, text);
}

/** Where the page goes from `gone`: its Agent's latest conversation, then anyone's, then a new chat. */
export function pathAfterDelete(sessions: readonly SessionInfo[], gone: SessionInfo): string {
  const rest = sessions.filter((s) => s.sessionId !== gone.sessionId);
  const next =
    latestConversation(rest.filter((s) => s.agentId === gone.agentId)) ??
    latestConversation(withoutOrgSessions(rest));
  return `/chat/${next?.sessionId ?? DRAFT_SESSION_ID}`;
}

/**
 * Route state of the jump that follows a deletion: the conversation it lands in was not chosen by
 * the person, so its message box does not take the keyboard. What they go on typing was meant for
 * the one that has gone.
 */
export const AFTER_DELETE = { afterDelete: true } as const;

export const cameAfterDelete = (state: unknown): boolean =>
  (state as Partial<typeof AFTER_DELETE> | null)?.afterDelete === true;
