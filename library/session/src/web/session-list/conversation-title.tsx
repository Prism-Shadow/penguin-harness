/**
 * The conversation's title in the chat page's top bar (lib/conversation-title.tsx), with a menu: a
 * right-click on it opens the one the conversation's row in the sidebar has.
 */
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
import { useConversationActs, type ConversationActs } from "./conversation-acts";
import { conversationMenu } from "./menus";
import { pinnedSessionsOf } from "./use-pinned-sessions";

/** The entries for `session`. A desk's name and its lifecycle are its organization's. */
function titleMenu(session: SessionInfo, run: ConversationActs["run"]): RowActionItem[] {
  const acts = Object.entries(run(session)).filter(
    ([action]) => !isOrgSession(session) || DESK_ROW_ACTIONS.includes(action as SessionRowAction),
  );
  return conversationMenu(session, {
    pinned: pinnedSessionsOf(session.projectId).has(session.sessionId),
    run: Object.fromEntries(acts),
  });
}

export function TitleWithMenu({ session }: { session: SessionInfo }) {
  const { run, dialogs } = useConversationActs();
  return (
    <>
      <RowContextMenu getItems={() => titleMenu(session, run)}>
        <ContextMenuTrigger
          render={<h1 />}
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
