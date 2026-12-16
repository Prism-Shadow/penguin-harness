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
 */
import { useMemo, type ReactNode } from "react";

import {
  ProseLinksProvider,
  type LineRange,
  type ProseLinkResolver,
} from "@prismshadow/penguin-ui";

import {
  replyLinkBehavior,
  resolveReplyLink,
  S,
  useAppRouteTest,
  workspaceFilePath,
} from "@prismshadow/penguin-web/internal";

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
  onOpenFile: ((path: string, lines?: LineRange) => void) | undefined;
  /** Offered a plain click on a web link; true when it opened the link (see lib/reply-link.ts). */
  onOpenWeb?: (href: string) => boolean;
  navigate: (to: string) => void;
  children: ReactNode;
}) {
  const isRoute = useAppRouteTest();
  const resolve = useMemo<ProseLinkResolver | null>(
    () => (href) => {
      const file = onOpenFile && resolveReplyLink(href, workspace, pageOrigin, isRoute);
      if (file?.kind === "file") {
        const { from, to } = file.lines ?? {};
        const place = from === undefined ? "" : to === from ? `:${from}` : `:${from}-${to}`;
        return {
          file: {
            path: file.path,
            hint: workspaceFilePath(workspace, file.path),
            label: S.company.pathCapsule.open(file.path + place),
            open: () => onOpenFile!(file.path, file.lines),
          },
          onClick: (event) => {
            event.preventDefault();
            onOpenFile!(file.path, file.lines);
          },
        };
      }
      return replyLinkBehavior(href, {
        workspace,
        // A URL carrying its own host is a route only on exactly this origin, so another
        // deployment on this machine (another port on localhost) keeps its own new tab.
        origin: pageOrigin,
        isRoute,
        openFile: onOpenFile,
        openRoute: navigate,
        ...(onOpenWeb === undefined ? {} : { openWeb: onOpenWeb }),
      });
    },
    [workspace, onOpenFile, onOpenWeb, navigate, isRoute],
  );
  return <ProseLinksProvider resolve={resolve}>{children}</ProseLinksProvider>;
}
