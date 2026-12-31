/**
 * Which link is the current page: the sidebar's rows and the rail's entries render as the router's
 * `Link` (through the kit's `render` prop), so a click navigates in place, and each asks this which
 * one to light.
 */
import { matchPath } from "react-router";

/**
 * Whether `to` is the page the reader is on: the path itself or anything under it, the rule a
 * router `NavLink` applies by default (so `/agents` stays current on an Agent's own page).
 */
export function isCurrentPath(to: string, pathname: string): boolean {
  return matchPath({ path: to, end: false }, pathname) !== null;
}
