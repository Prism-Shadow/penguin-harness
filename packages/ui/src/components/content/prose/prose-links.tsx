/**
 * What a rendered link does, decided by the surface that holds it: a `ProseLinksProvider` hands
 * the links below it a resolver (the Web App's conversation sends a link to a Workspace file to
 * its Files panel, and a web link to its link actions), and every link with none above it opens
 * in a new tab. Markdown links (`Md`) and the web addresses in plain text (`LinkedText`) both read
 * it, so a link behaves the same whichever of the two drew it.
 */
import { createContext, useContext } from "react";
import type { MouseEvent, ReactElement, ReactNode } from "react";

/** The attributes a rendered link adds on top of its own. */
export interface ProseLinkBehavior {
  target?: "_blank";
  rel?: "noreferrer";
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** The link names a file the surface opens itself: drawn as a capsule, not as a link. */
  file?: { path: string; hint: string; label: string; open: () => void };
}

/** Decides what a link does from its href. */
export type ProseLinkResolver = (href: string | undefined) => ProseLinkBehavior;

/**
 * A new tab with no handle back to this window (`noreferrer` implies `noopener`): every link when
 * no resolver is provided.
 */
export const PROSE_NEW_TAB: ProseLinkBehavior = { target: "_blank", rel: "noreferrer" };

const ProseLinksContext = createContext<ProseLinkResolver | null>(null);

/**
 * Hands the links below a resolver; `null` restores the default, a new tab for every link. A
 * context change re-renders every link in the tree, memoized bodies included, so pass a resolver
 * that keeps its identity while its inputs do.
 */
export function ProseLinksProvider({
  resolve,
  children,
}: {
  resolve: ProseLinkResolver | null;
  children?: ReactNode;
}): ReactElement {
  return <ProseLinksContext.Provider value={resolve}>{children}</ProseLinksContext.Provider>;
}

const NEW_TAB_RESOLVER: ProseLinkResolver = () => PROSE_NEW_TAB;

/**
 * The link resolver in effect here: the nearest `ProseLinksProvider`'s, or a new tab for every
 * link. Keeps its identity while the provider's does.
 */
export function useProseLinkResolver(): ProseLinkResolver {
  return useContext(ProseLinksContext) ?? NEW_TAB_RESOLVER;
}
