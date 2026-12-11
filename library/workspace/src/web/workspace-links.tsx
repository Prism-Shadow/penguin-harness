/**
 * Makes the links in the Markdown below Workspace-aware: a link naming a file of `workspace`
 * opens it through `onOpenFile` (the Files panel) instead of a new tab, and a link to an
 * internal route (`/chat/<sessionId>`, `/org…`) navigates through the app's Router — the
 * `navigate` the conversation hands down, so the history entry and the unsaved-form guard are
 * the Router's own. See lib/reply-link.ts for how an href is sorted.
 *
 * Only a conversation provides it (MessageStream); every other surface — Memory, the handbook,
 * tickets — renders without it and keeps a new tab for every link. The resolver is memoized on
 * its three inputs: a context change re-renders every link in the transcript, memoized message
 * bodies included, so the callbacks have to be stable.
 *
 * It reaches both Markdown renderers a conversation may draw with: the kit's `Markdown`, through
 * a `MarkdownProvider` whose link adapter applies the behaviour, and — while a conversation still
 * renders bodies with the UI package's prose — that prose's `ProseLinksProvider`.
 */
import { useMemo, type ReactNode } from "react";
import type { Components } from "react-markdown";
import { MarkdownProvider } from "@prismshadow/penguin-kit";

// p4: transitional — the UI package's prose reads its links from here until no conversation
// renders with it.
import { ProseLinksProvider, type ProseLinkResolver } from "@prismshadow/penguin-ui";

import { replyLinkBehavior } from "@prismshadow/penguin-web/internal";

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
  const resolve = useMemo<ProseLinkResolver | null>(
    () => (href) =>
      replyLinkBehavior(href, {
        workspace,
        // A URL carrying its own host is a route only on exactly this origin, so another
        // deployment on this machine (another port on localhost) keeps its own new tab.
        origin: pageOrigin,
        openFile: onOpenFile,
        openRoute: navigate,
      }),
    [workspace, onOpenFile, navigate],
  );
  // The kit's Markdown link, with the conversation's behaviour laid over its own new-tab rule.
  const components = useMemo<Components>(
    () => ({
      a: ({ node: _node, href, children: label, ...props }) => {
        const behavior = resolve?.(href) ?? {};
        return (
          <a href={href} {...props} {...behavior}>
            {label}
          </a>
        );
      },
    }),
    [resolve],
  );
  return (
    <MarkdownProvider components={components}>
      <ProseLinksProvider resolve={resolve}>{children}</ProseLinksProvider>
    </MarkdownProvider>
  );
}
