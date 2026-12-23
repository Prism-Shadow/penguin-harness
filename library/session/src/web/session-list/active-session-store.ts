/**
 * Per-sidebar external store for the currently active / pending-click Session row.
 *
 * Clicking a session row updates `pendingId` synchronously so only the two affected
 * `SidebarSessionRow` wrappers re-render on Frame 1 (leaving the rest of the sidebar tree,
 * group blocks, MotionList, and sibling rows untouched). Once React Router commits the new
 * `routeActiveId`, `syncRouteActive` clears `pendingId` with zero extra row re-renders.
 */
export interface SidebarActiveSessionStore {
  subscribe: (listener: () => void) => () => void;
  getActiveId: () => string | null;
  isActive: (sessionId: string) => boolean;
  /** Updates the route-committed active id during render without emitting; returns true, in every render, while listeners have yet to be notified post-commit. */
  syncRouteActive: (sessionId: string | null) => boolean;
  notify: () => void;
  setPending: (sessionId: string | null) => number;
  clearPendingIfToken: (token: number) => void;
}

export function createSidebarActiveSessionStore(
  initialRouteActiveId: string | null,
): SidebarActiveSessionStore {
  let routeActiveId = initialRouteActiveId;
  let pendingId: string | null = null;
  let pendingToken = 0;
  /** What the listeners last heard. React may render a change more than once before it commits. */
  let told = initialRouteActiveId;
  const listeners = new Set<() => void>();

  const getActiveId = () => pendingId ?? routeActiveId;

  const notify = () => {
    told = getActiveId();
    for (const listener of listeners) listener();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getActiveId,
    isActive(sessionId) {
      return getActiveId() === sessionId;
    },
    syncRouteActive(sessionId) {
      const prevRoute = routeActiveId;
      routeActiveId = sessionId;
      if (pendingId !== null && (pendingId === sessionId || sessionId !== prevRoute)) {
        pendingId = null;
      }
      return getActiveId() !== told;
    },
    notify,
    setPending(sessionId) {
      const token = ++pendingToken;
      const prevEffective = getActiveId();
      pendingId = sessionId;
      if (getActiveId() !== prevEffective) notify();
      return token;
    },
    clearPendingIfToken(token) {
      if (token !== pendingToken || pendingId === null) return;
      const prevEffective = getActiveId();
      pendingId = null;
      if (getActiveId() !== prevEffective) notify();
    },
  };
}
