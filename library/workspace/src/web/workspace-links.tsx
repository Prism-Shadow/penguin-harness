/**
 * Makes the links in the Markdown below Workspace-aware: a link naming a file of `workspace`
 * opens it through `onOpenFile` (the Files panel) instead of a new tab, and a link to one of the
 * App's routes — any path a page of the live page table answers (lib/app-route.ts): a
 * conversation, `/org…`, a workbench page — navigates through the app's Router: the `navigate`
 * the conversation hands down, so the history entry and the unsaved-form guard are the Router's
 * own. See lib/reply-link.ts for how an href is sorted.
 *
 * A plain click on a web link is first offered to `onOpenWeb` (the conversation's link actions:
 * the desktop's built-in browser), which may open it in place of the new tab.
 *
 * Only a conversation provides it (MessageStream); every other surface — Memory, the handbook,
 * tickets — renders without it and keeps a new tab for every link. The resolver is memoized on
 * its inputs: a context change re-renders every link in the transcript, memoized message
 * bodies included, so the callbacks have to be stable.
 *
 */
import { useMemo, type ReactNode } from "react";
import type { Components } from "react-markdown";
import {
  MarkdownProvider,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ProseLinksProvider } from "@prismshadow/penguin-ui";

import { replyLinkBehavior, useAppRouteTest } from "@prismshadow/penguin-web/internal";

/** The page's origin in a browser; absent elsewhere (tests), where no host-bearing URL is claimed. */
const pageOrigin: string | null = typeof location === "undefined" ? null : location.origin;

export function WorkspaceLinksProvider({
  workspace,
  onOpenFile,
  onOpenWeb,
  navigate,
  children,
}: {
  workspace: string | null;
  onOpenFile: ((path: string) => void) | undefined;
  /** Offered a plain click on a web link; true when it opened the link (see lib/reply-link.ts). */
  onOpenWeb?: (href: string) => boolean;
  navigate: (to: string) => void;
  children: ReactNode;
}) {
  const isRoute = useAppRouteTest();
  const resolve = useMemo<(href: string | undefined) => ReturnType<typeof replyLinkBehavior>>(
    () => (href) =>
      replyLinkBehavior(href, {
        workspace,
        // A URL carrying its own host is a route only on exactly this origin, so another
        // deployment on this machine (another port on localhost) keeps its own new tab.
        origin: pageOrigin,
        isRoute,
        openFile: onOpenFile,
        openRoute: navigate,
        ...(onOpenWeb === undefined ? {} : { openWeb: onOpenWeb }),
      }),
    [workspace, onOpenFile, onOpenWeb, navigate, isRoute],
  );
  // The kit's Markdown link, with the conversation's behaviour laid over its own new-tab rule.
  const components = useMemo<Components>(
    () => ({
      a: ({ node: _node, href, title, children: label, ...props }) => {
        const behavior = resolve(href);
        const anchor = (
          <a href={href} {...props} {...behavior}>
            {label}
          </a>
        );
        if (!title) return anchor;
        return (
          <Tooltip>
            <TooltipTrigger render={anchor} />
            <TooltipContent>{title}</TooltipContent>
          </Tooltip>
        );
      },
    }),
    [resolve],
  );
  // The rows still drawn with penguin-ui's Markdown (reasoning, compaction) read their own provider.
  return (
    <ProseLinksProvider resolve={resolve}>
      <MarkdownProvider components={components}>{children}</MarkdownProvider>
    </ProseLinksProvider>
  );
}
