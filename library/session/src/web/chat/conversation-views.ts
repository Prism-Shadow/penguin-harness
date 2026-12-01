/**
 * The conversation views other modules contribute (ChatModule.composerNotices,
 * ChatModule.sessionCovers, ChatModule.offlineHistory, iface.ts): the chat page holds what it
 * is given, module scope, in `order` (module.ts), and the surfaces read it here.
 *
 * The hooks a contributed ChatConversationViews answers are real hooks, so every caller runs
 * them the same way on every render: `conversationViews()` returns the contributed one, or one
 * that holds nothing (no hold, no offline view, no standing), and the caller calls its methods
 * unconditionally at the top of its render. `useSessionCover` runs every contributed cover for
 * the same reason — a cover that stops applying between renders must not take the hooks of a
 * later cover with it — and takes the first that applies.
 */
import type { ReactNode } from "react";
import type {
  ChatComposerCover,
  ChatComposerNotice,
  ChatConversationViews,
} from "@prismshadow/penguin-web-plugin";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

let notices: readonly { id: string; from: string; Notice: ChatComposerNotice }[] = [];
let covers: readonly { from: string; cover: ChatComposerCover }[] = [];
let views: ChatConversationViews<ChatItem> | null = null;

/** The contributed composer notices, in `order` (module.ts). */
export function setComposerNotices(
  next: readonly { id: string; from: string; Notice: ChatComposerNotice }[],
): void {
  notices = next;
}

/** The contributed composer notices, in `order`. */
export function composerNotices(): readonly {
  id: string;
  from: string;
  Notice: ChatComposerNotice;
}[] {
  return notices;
}

/** The contributed session covers, in `order` (module.ts). */
export function setSessionCovers(
  next: readonly { from: string; cover: ChatComposerCover }[],
): void {
  covers = next;
}

/** The contributed conversation views, in `order` (module.ts). */
export function setConversationViews(next: ChatConversationViews<ChatItem> | null): void {
  views = next;
}

/** A conversation views that holds nothing: what the page reads when none is contributed. */
const NO_VIEWS: ChatConversationViews<ChatItem> = {
  useHold: () => false,
  useOfflineView: () => null,
  useStanding: () => null,
};

/** The contributed conversation views, or one that holds nothing when none is contributed. */
export function conversationViews(): ChatConversationViews<ChatItem> {
  return views ?? NO_VIEWS;
}

/**
 * The cover a contributor offers for a conversation's composer — the first contributed cover
 * that applies, or null when none does. Every cover is read (its hooks must run on every
 * render, whatever the others answer).
 */
export function useSessionCover(
  projectId: string | null,
  machineId: string | null,
): ((drafted: boolean) => ReactNode) | null {
  let applied: ((drafted: boolean) => ReactNode) | null = null;
  for (const { cover } of covers) {
    const made = cover(projectId, machineId);
    if (applied === null && made !== null) applied = made;
  }
  return applied;
}
