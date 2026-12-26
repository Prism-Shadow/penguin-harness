import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  createDeferredAction,
  noteSessionPressed,
  noteSessionSeen,
  useDeferredAction,
  type DeferredActionController,
} from "@prismshadow/penguin-web/internal";
import {
  createSidebarActiveSessionStore,
  type SidebarActiveSessionStore,
} from "./active-session-store";
import { typeInto } from "../chat";
import type { useMainSidebarApplyRegistryChange } from "./main-sidebar-apply-registry-change";

/** Consecutive live main statements 132..133, called once in original hook order. */
export function useMainSidebarOpenSession(
  scope: ReturnType<typeof useMainSidebarApplyRegistryChange>,
) {
  const {
    setCurrentAgentId,
    modes,
    modeStates,
    currentMode,
    modeKey,
    currentProjectId,
    go,
    searching,
  } = scope;
  const { schedule: scheduleNav, cancel: cancelNav, isPending: navIsPending } = useDeferredAction();
  const [pendingNavPath, setPendingNavPath] = useState<string | null>(null);
  const pendingNavPathRef = useRef(pendingNavPath);
  pendingNavPathRef.current = pendingNavPath;

  const activeSessionStoreRef = useRef<SidebarActiveSessionStore | null>(null);
  if (activeSessionStoreRef.current === null) {
    activeSessionStoreRef.current = createSidebarActiveSessionStore(scope.activeSessionId);
  }
  const activeSessionStore = activeSessionStoreRef.current;
  const routeChangedEffective = activeSessionStore.syncRouteActive(scope.activeSessionId);
  useLayoutEffect(() => {
    if (routeChangedEffective) activeSessionStore.notify();
  });

  // Track the session navigation transition itself so the optimistic row highlight lasts until
  // the route actually commits or the transition settles (e.g. refused by an unsaved-form guard),
  // never dropping early on a fixed timer while a slow switch is still in flight.
  const [sessionTransitionPending, startSessionTransition] = useTransition();
  const sessionDeferredRef = useRef<DeferredActionController | null>(null);
  if (sessionDeferredRef.current === null) {
    sessionDeferredRef.current = createDeferredAction(startSessionTransition);
  }
  const pendingTokenRef = useRef<number | null>(null);
  const wasTransitionPendingRef = useRef(false);
  useEffect(() => {
    const wasPending = wasTransitionPendingRef.current;
    wasTransitionPendingRef.current = sessionTransitionPending;
    if (
      wasPending &&
      !sessionTransitionPending &&
      !sessionDeferredRef.current?.isScheduled() &&
      pendingTokenRef.current !== null
    ) {
      activeSessionStore.clearPendingIfToken(pendingTokenRef.current);
    }
  }, [sessionTransitionPending, activeSessionStore]);
  useEffect(
    () => () => {
      sessionDeferredRef.current?.cancel();
    },
    [],
  );

  const displayedActiveSessionId = activeSessionStore.getActiveId();
  const displayedPendingNavPath = navIsPending ? pendingNavPath : null;

  const latestRef = useRef({ currentProjectId, setCurrentAgentId, go, searching });
  latestRef.current = { currentProjectId, setCurrentAgentId, go, searching };
  /**
   * The conversation a click on its row is opening, which the reader has in view. Not for a
   * search's match: its place is another one once the search is over.
   */
  const clickedRowRef = useRef<string | null>(null);

  const openSession = useCallback(
    (s: SessionInfo) => {
      if (pendingNavPathRef.current !== null) {
        cancelNav();
        setPendingNavPath(null);
      }
      clickedRowRef.current = latestRef.current.searching ? null : s.sessionId;
      // The address changes a frame or two later, and what is typed until then is meant for it. So is
      // the menu of a row that is right-clicked by then.
      typeInto(s.sessionId);
      noteSessionPressed(s.sessionId);
      const token = activeSessionStore.setPending(s.sessionId);
      pendingTokenRef.current = token;
      sessionDeferredRef.current!.schedule(() => {
        const { currentProjectId: pid, setCurrentAgentId: setAgent, go: goTo } = latestRef.current;
        // Opening is what "read" means here: stamp the marker before navigating.
        noteSessionSeen(pid, s.sessionId, s.lastActiveAt);
        // Cross-group click: the current Agent follows this Session's own Agent.
        setAgent(s.agentId);
        const result: unknown = goTo(`/chat/${s.sessionId}`);
        // If the router returned an async navigation promise (Data Router), keep the React
        // transition pending until that promise settles so the highlight never drops early.
        if (
          result !== null &&
          (typeof result === "object" || typeof result === "function") &&
          "then" in result &&
          typeof (result as PromiseLike<unknown>).then === "function"
        ) {
          startSessionTransition(async () => {
            try {
              await (result as PromiseLike<unknown>);
            } catch {
              // Navigation aborted/rejected; falling out of the transition clears pending highlight.
            }
          });
        }
      });
    },
    [activeSessionStore, cancelNav, startSessionTransition],
  );

  const openNavPath = useCallback(
    (to: string) => {
      sessionDeferredRef.current?.cancel();
      pendingTokenRef.current = null;
      activeSessionStore.setPending(null);
      setPendingNavPath(to);
      scheduleNav(() => {
        latestRef.current.go(to);
      });
    },
    [activeSessionStore, scheduleNav],
  );

  /**
   * The mode switch: company mode enters at `/org` (the organization last opened, else the
   * first); development mode keeps whatever conversation is open and only leaves an
   * organization page, which has no development form.
   */
  const switchMode = (key: string) => {
    if (key === modeKey) return;
    sessionDeferredRef.current?.cancel();
    pendingTokenRef.current = null;
    activeSessionStore.setPending(null);
    cancelNav();
    setPendingNavPath(null);
    let to = currentMode < 0 ? null : modeStates[currentMode]!.select(false);
    const target = modes.findIndex((mode) => mode.key === key);
    if (target >= 0) to = modeStates[target]!.select(true);
    if (to !== null) go(to);
  };
  return {
    ...scope,
    activeSessionStore,
    displayedActiveSessionId,
    pendingNavPath: displayedPendingNavPath,
    openNavPath,
    openSession,
    clickedRowRef,
    switchMode,
  };
}
