/**
 * The conversation's title in the chat page's top bar (lib/conversation-title.tsx), with a menu: a
 * right-click on it opens the one the conversation's row in the sidebar has.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { ContextMenuTrigger, cn } from "@prismshadow/penguin-kit";
import {
  DESK_ROW_ACTIONS,
  RowContextMenu,
  isOrgSession,
  type RowActionItem,
  type SessionRowAction,
} from "@prismshadow/penguin-web/internal";

import { TITLE, TitleWords } from "../lib/conversation-title";
import {
  useConversationActs,
  type ConversationActOptions,
  type ConversationActs,
} from "./conversation-acts";
import { conversationMenu } from "./menus";
import { pinnedSessionsOf } from "./use-pinned-sessions";

/**
 * The title goes with its conversation, and the next one's message box does not take the keyboard
 * (leaving-session.ts): the page itself does, so the next Tab goes on in it and not at the window's
 * start. Unless something else has the focus by then.
 */
function focusPage(main: HTMLElement): void {
  requestAnimationFrame(() => {
    const at = document.activeElement;
    if (at === null || at === document.body) main.focus({ preventScroll: true });
  });
}

/** The entries for `session`. A desk's name and its lifecycle are its organization's. */
function titleMenu(
  session: SessionInfo,
  run: ConversationActs["run"],
  options: ConversationActOptions,
): RowActionItem[] {
  const acts = Object.entries(run(session, options)).filter(
    ([action]) => !isOrgSession(session) || DESK_ROW_ACTIONS.includes(action as SessionRowAction),
  );
  return conversationMenu(session, {
    pinned: pinnedSessionsOf(session.projectId).has(session.sessionId),
    run: Object.fromEntries(acts),
  });
}

export function TitleWithMenu({ session }: { session: SessionInfo }) {
  const { run, dialogs } = useConversationActs();
  const title = useRef<HTMLHeadingElement>(null);
  /** The page's <main>, once the conversation was deleted from here. */
  const left = useRef<HTMLElement | null>(null);
  // The question closes, and the title goes off the screen: either comes first.
  const settle = useCallback(() => {
    if (left.current) focusPage(left.current);
  }, []);
  useEffect(() => settle, [settle]);
  const [options] = useState<ConversationActOptions>(() => ({
    onChanged: (row) => {
      if (row === null) left.current = title.current?.closest("main") ?? null;
    },
    onClosed: settle,
  }));
  return (
    <>
      <RowContextMenu getItems={() => titleMenu(session, run, options)}>
        <ContextMenuTrigger
          render={<h1 ref={title} />}
          // The bar drags the desktop window, and what drags it gets no right-click.
          data-no-drag=""
          className={cn(TITLE, "-mx-1.5 rounded-md px-1.5 py-1 data-popup-open:bg-muted/50")}
        >
          <TitleWords title={session.title} />
        </ContextMenuTrigger>
      </RowContextMenu>
      {dialogs}
    </>
  );
}
