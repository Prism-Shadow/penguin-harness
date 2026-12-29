/**
 * Which row of the sidebar is the open conversation's. A click sets `pendingId` at once, so that
 * only the two rows concerned are drawn before the route follows; `syncRouteActive` clears it then.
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
