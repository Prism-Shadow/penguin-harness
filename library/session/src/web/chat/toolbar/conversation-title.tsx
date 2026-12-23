/**
 * The conversation's title in the chat page's top bar: the page's h1, in the kit's chat header
 * title type (ChatHeaderTitle is an h2 and takes no `render`). A right-click on it opens the
 * conversation's menu, the one its row in the sidebar has.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { ContextMenuTrigger, cn } from "@prismshadow/penguin-kit";
import {
  DESK_ROW_ACTIONS,
  RowContextMenu,
  S,
  Truncated,
  isOrgSession,
  type RowActionItem,
  type SessionRowAction,
} from "@prismshadow/penguin-web/internal";

import { useConversationActs, type ConversationActs } from "../../session-list/conversation-acts";
import { conversationMenu } from "../../session-list/menus";
import { pinnedSessionsOf } from "../../session-list/use-pinned-sessions";

const TITLE = "flex min-w-0 font-heading text-sm font-medium leading-tight";

const words = (title: string | null | undefined) => (
  <Truncated text={title ?? S.chat.defaultSessionTitle} />
);

/** The title alone, of a conversation whose page offers what can be done with it. */
export function PlainTitle({ title }: { title: string | null | undefined }) {
  return <h1 className={TITLE}>{words(title)}</h1>;
}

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

export function ConversationTitle({
  session,
  className,
}: {
  session: SessionInfo;
  className?: string;
}) {
  const { run, dialogs } = useConversationActs();
  return (
    <>
      <RowContextMenu getItems={() => titleMenu(session, run)}>
        <ContextMenuTrigger
          render={<h1 />}
          // The bar drags the desktop window, and what drags it gets no right-click.
          data-no-drag=""
          className={cn(
            TITLE,
            "-mx-1.5 rounded-md px-1.5 py-1 data-popup-open:bg-muted/50",
            className,
          )}
        >
          {words(session.title)}
        </ContextMenuTrigger>
      </RowContextMenu>
      {dialogs}
    </>
  );
}
