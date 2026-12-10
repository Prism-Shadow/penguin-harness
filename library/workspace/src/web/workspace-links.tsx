/**
 * Makes the links in the Markdown below Workspace-aware: a link naming a file of `workspace`
 * opens it through `onOpenFile` (the Files panel) instead of a new tab, and a link to one of the
 * App's routes — any path a page of the live page table answers (lib/app-route.ts): a
 * conversation, `/org…`, a workbench page — navigates through the app's Router: the `navigate`
 * the conversation hands down, so the history entry and the unsaved-form guard are the Router's
 * own. See lib/reply-link.ts for how an href is sorted.
 *
 * Only a conversation provides it (MessageStream); every other surface — Memory, the handbook,
 * tickets — renders without it and keeps a new tab for every link. The resolver is memoized on
 * its inputs: a context change re-renders every link in the transcript, memoized message
 * bodies included, so the callbacks have to be stable.
 */
import { useMemo, type ReactNode } from "react";

import { ProseLinksProvider, type ProseLinkResolver } from "@prismshadow/penguin-ui";

import { replyLinkBehavior, useAppRouteTest } from "@prismshadow/penguin-web/internal";

/** The page's origin in a browser; absent elsewhere (tests), where no host-bearing URL is claimed. */
const pageOrigin: string | null = typeof location === "undefined" ? null : location.origin;

export function WorkspaceLinksProvider({
  workspace,
  onOpenFile,
  navigate,
  children,
}: {
  workspace: string | null;
  onOpenFile: ((path: string) => void) | undefined;
  navigate: (to: string) => void;
  children: ReactNode;
}) {
  const isRoute = useAppRouteTest();
  const resolve = useMemo<ProseLinkResolver | null>(
    () => (href) =>
      replyLinkBehavior(href, {
        workspace,
        // A URL carrying its own host is a route only on exactly this origin, so another
        // deployment on this machine (another port on localhost) keeps its own new tab.
        origin: pageOrigin,
        isRoute,
        openFile: onOpenFile,
        openRoute: navigate,
      }),
    [workspace, onOpenFile, navigate, isRoute],
  );
  return <ProseLinksProvider resolve={resolve}>{children}</ProseLinksProvider>;
}
