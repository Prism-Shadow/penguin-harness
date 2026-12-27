/**
 * Blocks whose content is not in the reply: the tag names what to show, and the host draws it from
 * data that changes after the reply was written (`<Sessions />`). The host gives a component for
 * each such name; a page that gives none (a Trace, the public site) shows the block as text.
 */
import { createContext, useContext } from "react";
import type { ComponentType, ReactElement, ReactNode } from "react";

export interface FloeLiveProps {
  /** The tag's attributes, checked. */
  props: unknown;
  /** The reply's language. */
  lang: "zh" | "en";
}

export type FloeLiveBlocks = Readonly<Record<string, ComponentType<FloeLiveProps>>>;

const NONE: FloeLiveBlocks = {};
const LiveContext = createContext<FloeLiveBlocks>(NONE);

/** Sets who draws the live blocks below. Keep `blocks` identical while its content is: its values are element types. */
export function FloeLiveProvider({
  blocks,
  children,
}: {
  blocks: FloeLiveBlocks;
  children?: ReactNode;
}): ReactElement {
  return <LiveContext.Provider value={blocks}>{children}</LiveContext.Provider>;
}

export function useFloeLive(name: string): ComponentType<FloeLiveProps> | undefined {
  const blocks = useContext(LiveContext);
  return Object.hasOwn(blocks, name) ? blocks[name] : undefined;
}
