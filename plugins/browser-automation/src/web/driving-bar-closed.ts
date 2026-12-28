/**
 * Which tabs' operation bars (driving-bar.tsx) the user closed, and for what.
 *
 * Closing the bar hides it for the lease it was closed in, and for who held the page then: the
 * page stays as locked as it was. The bar comes back by itself when that stops being true — the
 * lease ends (the next lease, even the same Session's next turn, shows it again) or control
 * changes hands (taking control, handing back) — and on request: a press on the locked page, or
 * the toolbar's mark that stands in for the closed bar.
 *
 * A close is kept against the lease's Session and control, and dropped as soon as the window's
 * state no longer shows that lease on that tab. It watches the browser store itself, so a lease
 * that ends while no browser panel is on screen still clears it.
 */
import { leaseOfTab, type BrowserState } from "./browser-state";
import { browserState, subscribeBrowser } from "./browser-store";

interface ClosedFor {
  sessionId: string;
  control: "agent" | "user";
}

const closed = new Map<number, ClosedFor>();
const listeners = new Set<() => void>();
let version = 0;
let watching = false;

function changed(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

function stillHolds(state: BrowserState, tabId: number, closedFor: ClosedFor): boolean {
  const lease = leaseOfTab(state, tabId);
  return (
    lease !== null && lease.sessionId === closedFor.sessionId && lease.control === closedFor.control
  );
}

/** Drops every close whose lease, or whose holder, is gone from the window's state. */
function prune(): void {
  const state = browserState();
  let dropped = false;
  for (const [tabId, closedFor] of closed) {
    if (!stillHolds(state, tabId, closedFor)) {
      closed.delete(tabId);
      dropped = true;
    }
  }
  if (dropped) changed();
}

/** Hides the tab's bar for the lease holding it now; nothing while no lease holds it. */
export function closeDrivingBar(tabId: number): void {
  const lease = leaseOfTab(browserState(), tabId);
  if (lease === null) return;
  if (!watching) {
    watching = true;
    subscribeBrowser(prune);
  }
  closed.set(tabId, { sessionId: lease.sessionId, control: lease.control });
  changed();
}

/** Brings the tab's bar back (a press on the locked page, the toolbar's mark). */
export function showDrivingBar(tabId: number): void {
  if (closed.delete(tabId)) changed();
}

/** Whether the user closed the tab's bar for the lease and holder of `state`. */
export function drivingBarClosed(state: BrowserState, tabId: number): boolean {
  const closedFor = closed.get(tabId);
  return closedFor !== undefined && stillHolds(state, tabId, closedFor);
}

export function subscribeDrivingBarClosed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes with every close and reopen (the useSyncExternalStore snapshot). */
export function drivingBarClosedVersion(): number {
  return version;
}
