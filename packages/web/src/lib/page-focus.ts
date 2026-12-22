import { createContext, useContext } from "react";

/** The visible page that owns the window's commands, title and conversation tools. */
export const PaneFocus = createContext(true);
export const usePaneFocus = () => useContext(PaneFocus);

/**
 * How many times this page has come to the front (0 outside the page workspace). A page brought
 * back while its leave fade still runs never hid, so its `<Activity>` replays no effects; an
 * effect that keys on this still sees the arrival (composer-autofocus.ts).
 */
export const PageArrival = createContext(0);
export const usePageArrival = () => useContext(PageArrival);

export const PageIdentity = createContext<import("./page-layout").OpenPage | undefined>(undefined);

/**
 * The sidebar beside the pages. `atOnce`: it folded or came back with the change of page, not by a
 * press, so there is no motion to follow and the page being left keeps its place (page-slot.tsx).
 */
export const SidebarBeside = createContext({ collapsed: false, atOnce: false });
