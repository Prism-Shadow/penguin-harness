/**
 * A route that brings its own sidebar: while the address is under it, the app's navigation column
 * (open and folded) shows that route's sidebar instead of the app's. Settings is the one today
 * (`/settings/…`: the category list). The shell's sidebar frame, its width, fold and resize, and
 * the phone's sheet are unchanged; only what fills them swaps.
 *
 * The settings module registers its sidebar at boot (module setup); the sidebar module wraps its
 * column with `withRouteSidebar`, which reads the location on every render.
 */
import type { ComponentType } from "react";
import { useLocation } from "react-router";
import type { SidebarColumnProps } from "../web-app/sidebar/iface";

export type { SidebarColumnProps };

export interface RouteSidebar {
  /** Whether `pathname` is under the route. */
  match(pathname: string): boolean;
  Column: ComponentType<SidebarColumnProps>;
  /** The route's pages stand on a card a step back from white, so the cards on them lift off it. */
  recessed?: boolean;
}

let routeSidebars: readonly RouteSidebar[] = [];

/** Adds a route's sidebar; returns its removal. */
export function registerRouteSidebar(entry: RouteSidebar): () => void {
  routeSidebars = [...routeSidebars, entry];
  return () => {
    routeSidebars = routeSidebars.filter((e) => e !== entry);
  };
}

/** The sidebar of the route on screen, or null where the app's own shows. */
export function useRouteSidebar(): RouteSidebar | null {
  const { pathname } = useLocation();
  return routeSidebars.find((entry) => entry.match(pathname)) ?? null;
}

/** The app's column, or the route's in its place. */
export function withRouteSidebar(
  Own: ComponentType<SidebarColumnProps>,
): ComponentType<SidebarColumnProps> {
  function RouteAwareSidebar(props: SidebarColumnProps) {
    const Column = useRouteSidebar()?.Column ?? Own;
    return <Column {...props} />;
  }
  return RouteAwareSidebar;
}
