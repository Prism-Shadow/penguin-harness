/**
 * Whose docks a component stands in. The dock store and the published conversation say which
 * conversation is on screen; a conversation being left is still drawn after they have moved on, so
 * what stands in its docks asks here for its own. The chat page provides it (DockPanelArea), and
 * outside a chat page there is no owner: the conversation on screen is the only one there is.
 */
import { createContext, useContext, useRef } from "react";
import type { SessionWorkbenchScope } from "@prismshadow/penguin-web-plugin";

export interface DockOwner {
  /** Whether the docks on screen are this page's: false once it is being left, until it is back. */
  live: boolean;
  /** Its Session, on its machine; null for a draft, and until the Session is known. */
  session: SessionWorkbenchScope | null;
}

const Owner = createContext<DockOwner | null>(null);
export const DockOwnerProvider = Owner.Provider;

/** The docks' owner, or null outside a chat page. */
export function useDockOwner(): DockOwner | null {
  return useContext(Owner);
}

/** `value` as it was when `hold` began, for as long as it lasts; `value` itself otherwise. */
export function useHeld<T>(value: T, hold: boolean): T {
  const held = useRef(value);
  if (!hold) held.current = value;
  return held.current;
}

/**
 * `value`, read off the store of the docks on screen, for as long as those are this page's; from
 * then on what it was last, so a conversation being left does not take on the next one's.
 */
export function useOwnDocks<T>(value: T): T {
  return useHeld(value, useContext(Owner)?.live === false);
}
