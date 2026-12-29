/**
 * What the dock tells the modules that contribute to it: the conversation on screen changed, and a
 * dock took one more step into or out of full screen. module.ts fills both lists at boot. Neither
 * waits for a contributor's server module: a listener skipped meanwhile would start from a stale
 * scope.
 */
import type {
  DockLayoutListener,
  DockScopeChange,
  DockScopeListener,
} from "@prismshadow/penguin-web-plugin";

let scopeListeners: readonly DockScopeListener[] = [];
let layoutListeners: readonly DockLayoutListener[] = [];

/** The dock module's side: the contributed listeners, each list in its contributed order. */
export function setDockListeners(next: {
  scope: readonly DockScopeListener[];
  layout: readonly DockLayoutListener[];
}): void {
  scopeListeners = next.scope;
  layoutListeners = next.layout;
}

/** Tells every scope listener, before the docks themselves switch. */
export function announceDockScope(change: DockScopeChange): void {
  for (const listener of scopeListeners) listener(change);
}

/** Tells every layout listener that a full-screen step has reached the DOM. */
export function announceDockLayout(): void {
  for (const listener of layoutListeners) listener();
}
