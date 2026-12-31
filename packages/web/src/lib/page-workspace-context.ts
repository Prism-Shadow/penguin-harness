/**
 * The page workspace's context object, its value type and the hook that reads it.
 *
 * Kept apart from the provider on purpose: this module must import nothing at runtime but
 * `react`. A context is identified by the object `createContext` returns, so every evaluation of
 * the module that calls it mints a different context. Under the dev server a module is evaluated
 * again whenever it or anything it imports is edited, and a consumer still holding the previous
 * evaluation then reads `null` from under a mounted provider. With no local runtime imports,
 * only an edit to this file can evaluate it again.
 */
import { createContext, useContext } from "react";
import type { Location } from "react-router";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { OpenPage, PageLayout } from "./page-layout";

export interface SessionLocation {
  projectId: string;
  machineId: string | null;
  session?: SessionInfo;
}

/** Who asked for a page beside a conversation: one of its panels, or the page asking for it. */
export interface PageAskedBy {
  /** The panel whose "+" or start page asked: the page opens there, wherever it stood. */
  to?: "right" | "bottom" | undefined;
  /** The page it was asked from: a page that stands in no panel yet opens in that page's. */
  from?: string | undefined;
}

export interface Workspace {
  /** Router address, including the conversation that hosts a docked directory. */
  address: string;
  scope: number;
  accountScope: number;
  layout: PageLayout;
  current: OpenPage | null;
  pageForDrag(id: string): OpenPage | undefined;
  resumeDraft(): boolean;
  /**
   * Docks a tool beside its Session. `returning` says the tool is only coming back with its
   * Session (a reload on its address), not asked for: a dock the user put away stays away.
   */
  openBesideSession(
    sessionId: string,
    page: OpenPage,
    source?: SessionLocation,
    options?: PageAskedBy & { returning?: boolean },
  ): void;
  /**
   * A docked page that came back with its conversation (after a reload) is in front: it opens where
   * its tab is, beside the conversation on screen, without a step in the history. With a page there
   * already it opens in the other panel, and the address stays with the first.
   */
  resumeDockedPage(page: OpenPage): void;
  focus(page: OpenPage): void;
  openPage(page: OpenPage): void;
  canDockRunningApp(session: OpenPage, app: OpenPage): boolean;
  dockRunningApp(session: OpenPage, app: OpenPage): void;
  close(id: string): void;
  /**
   * The page alone in the window, the shell away. `listed`, the path of its full page, is given for
   * an app started just now from the App Center.
   */
  fullScreen(page: OpenPage, listed?: string): void;
  /** The page occupying the full shell, with its original component still mounted. */
  exitFullScreen?: () => void;
  /** Moves an open page right before another one, or right after it. */
  reorder(id: string, beside: string, after?: boolean): void;
  openAppCenterBesideSession(
    sessionId: string,
    source?: SessionLocation,
    asked?: PageAskedBy,
  ): void;
  openFromAppCenter(page: OpenPage, replace?: boolean): boolean;
  separate(page: OpenPage): void;
}

/** What an entry of the history says of an app in full screen: enough to stand there again. */
export interface FullScreenEntry {
  state: Record<string, string>;
  /** The address the browser shows instead of the entry's own. */
  mask?: string;
}

/** What this location says of an app in full screen; null where none is. */
export function fullScreenEntry(location: Location): FullScreenEntry | null {
  const said = (location.state ?? {}) as Record<string, unknown>;
  const state: Record<string, string> = {};
  for (const key of ["nativeAppFullScreen", "windowFullScreen", "returnTo"])
    if (typeof said[key] === "string") state[key] = said[key];
  if (!("nativeAppFullScreen" in state) && !("windowFullScreen" in state)) return null;
  const { mask } = location;
  return mask ? { state, mask: mask.pathname + mask.search + mask.hash } : { state };
}

export const PageWorkspaceContext = createContext<Workspace | null>(null);
export const usePageWorkspace = () => useContext(PageWorkspaceContext);

/**
 * Latest mounted PageWorkspace snapshot for event-driven consumers (e.g. sidebar row context menus)
 * that only need workspace actions/layout when an interaction occurs and must not re-render every
 * row on every route or session switch.
 */
let latestWorkspace: Workspace | null = null;
export function setLatestPageWorkspace(workspace: Workspace | null): void {
  latestWorkspace = workspace;
}
export function getLatestPageWorkspace(): Workspace | null {
  return latestWorkspace;
}
