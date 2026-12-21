/**
 * A route that brings its own sidebar: while the address is under it, the app's navigation column
 * (and its folded rail) show that route's sidebar instead of the app's. Settings is the one today
 * (`/settings/…`: the category list). The shell's sidebar frame, its width, fold and resize, and
 * the phone's sheet are unchanged; only what fills them swaps.
 *
 * The settings module registers its sidebar at boot (module setup); the sidebar module wraps its
 * column and rail with `withRouteSidebar`, which reads the location on every render.
 */
import type { ComponentType } from "react";
import { useLocation } from "react-router";
import type { SidebarColumnProps, SidebarRailProps } from "../web-app/sidebar/iface";

export type { SidebarColumnProps, SidebarRailProps };

export interface RouteSidebar {
  /** Whether `pathname` is under the route. */
  match(pathname: string): boolean;
  Column: ComponentType<SidebarColumnProps>;
  Rail: ComponentType<SidebarRailProps>;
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

/** The app's column or rail, or the route's in its place. */
export function withRouteSidebar<P extends SidebarColumnProps | SidebarRailProps>(
  Own: ComponentType<P>,
  slot: "Column" | "Rail",
): ComponentType<P> {
  function RouteAwareSidebar(props: P) {
    const route = useRouteSidebar();
    if (route === null) return <Own {...props} />;
    const Route = route[slot] as ComponentType<P>;
    return <Route {...props} />;
  }
  return RouteAwareSidebar;
}
