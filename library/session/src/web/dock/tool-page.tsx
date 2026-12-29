import type { ReactNode, Ref, UIEventHandler } from "react";
import { Link } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit";
import { S, isTempWorkspace, workspaceLabel } from "@prismshadow/penguin-web/internal";

/** A part that comes into the page fades in on the kit's effects.default spring. */
export const ENTER =
  "animate-in fade-in-0 duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default)";

/** The page of a tool, whatever stands in it: its title in the window's top row, and one column. */
export function ToolPage({
  title,
  actions,
  children,
  ref,
  onScroll,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
  onScroll?: UIEventHandler<HTMLElement>;
}) {
  return (
    <section
      ref={ref}
      onScroll={onScroll}
      aria-label={title}
      className="style-penguin mx-auto flex h-full w-full max-w-3xl min-w-0 flex-col gap-4 overflow-y-auto p-4 sm:p-6"
    >
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
        {actions}
      </PageHeader>
      {children}
    </section>
  );
}

/**
 * Nothing of this tool is open: a shell or a browser page belongs to a conversation, so it starts
 * beside the one the reader was last in, or else in a new one.
 */
export function NothingOpen({
  kind,
  last,
  onOpen,
}: {
  kind: "terminal" | "builtin-browser";
  /** The conversation the reader was last in; null when there is none to open one beside. */
  last: SessionInfo | null;
  onOpen: (last: SessionInfo) => void;
}) {
  const words = S.dock.nothingOpen[kind];
  return (
    <Empty variant="outline" className={ENTER}>
      <EmptyHeader>
        <EmptyTitle>{words.title}</EmptyTitle>
        <EmptyDescription className="wrap-anywhere">
          {last === null
            ? words.noConversation
            : words.beside(isTempWorkspace(last.workspace) ? null : workspaceLabel(last.workspace))}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {last === null ? (
          <Button size="sm" nativeButton={false} render={<Link to="/chat/new" />}>
            {S.nav.newChat}
          </Button>
        ) : (
          <Button size="sm" onClick={() => onOpen(last)}>
            {words.open}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}
