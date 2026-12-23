/**
 * The conversation's title in the chat page's top bar: the page's h1, in the kit's chat header
 * title type (ChatHeaderTitle is an h2 and takes no `render`).
 *
 * The title of a conversation that is open has the menu of its row in the sidebar. The menu and what
 * its entries do are the session list's, and the list is built on the chat's drafts, so the chat page
 * can't import it: the list's module hands its title over at boot (session-list/module.ts).
 */
import type { ComponentType } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, Truncated } from "@prismshadow/penguin-web/internal";

export const TITLE = "flex min-w-0 font-heading text-sm font-medium leading-tight";

type Title = string | null | undefined;

export function TitleWords({ title }: { title: Title }) {
  return <Truncated text={title ?? S.chat.defaultSessionTitle} />;
}

/** The title alone, of a conversation whose page offers what can be done with it. */
export function PlainTitle({ title }: { title: Title }) {
  return (
    <h1 className={TITLE}>
      <TitleWords title={title} />
    </h1>
  );
}

let WithMenu: ComponentType<{ session: SessionInfo }> | null = null;

/** The session list's side: the title with the conversation's menu. */
export function setTitleWithMenu(title: ComponentType<{ session: SessionInfo }>): void {
  WithMenu = title;
}

export function ConversationTitle({ session }: { session: SessionInfo }) {
  return WithMenu === null ? <PlainTitle title={session.title} /> : <WithMenu session={session} />;
}
