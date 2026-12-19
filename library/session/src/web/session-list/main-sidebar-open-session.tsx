import { useCallback, useRef, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { noteSessionSeen, useDeferredAction } from "@prismshadow/penguin-web/internal";
import type { useMainSidebarApplyRegistryChange } from "./main-sidebar-apply-registry-change";

/** Consecutive live main statements 132..133, called once in original hook order. */
export function useMainSidebarOpenSession(
  scope: ReturnType<typeof useMainSidebarApplyRegistryChange>,
) {
  const { setCurrentAgentId, modes, modeStates, currentMode, modeKey, currentProjectId, go } =
    scope;
  const deferred = useDeferredAction();
  const [pendingTarget, setPendingTarget] = useState<
    { kind: "session"; id: string } | { kind: "nav"; path: string } | null
  >(null);

  const displayedActiveSessionId =
    deferred.isPending && pendingTarget?.kind === "session"
      ? pendingTarget.id
      : scope.activeSessionId;
  const displayedPendingNavPath =
    deferred.isPending && pendingTarget?.kind === "nav" ? pendingTarget.path : null;

  const latestRef = useRef({ currentProjectId, setCurrentAgentId, go });
  latestRef.current = { currentProjectId, setCurrentAgentId, go };

  const openSession = useCallback(
    (s: SessionInfo) => {
      setPendingTarget({ kind: "session", id: s.sessionId });
      deferred.schedule(() => {
        const {
          currentProjectId: pid,
          setCurrentAgentId: setAgent,
          go: goTo,
        } = latestRef.current;
        // Opening is what "read" means here: stamp the marker before navigating.
        noteSessionSeen(pid, s.sessionId, s.lastActiveAt);
        // Cross-group click: the current Agent follows this Session's own Agent.
        setAgent(s.agentId);
        goTo(`/chat/${s.sessionId}`);
      });
    },
    [deferred.schedule],
  );

  const openNavPath = useCallback(
    (to: string) => {
      setPendingTarget({ kind: "nav", path: to });
      deferred.schedule(() => {
        latestRef.current.go(to);
      });
    },
    [deferred.schedule],
  );

  /**
   * The mode switch: company mode enters at `/org` (the organization last opened, else the
   * first); development mode keeps whatever conversation is open and only leaves an
   * organization page, which has no development form.
   */
  const switchMode = (key: string) => {
    if (key === modeKey) return;
    deferred.cancel();
    setPendingTarget(null);
    let to = currentMode < 0 ? null : modeStates[currentMode]!.select(false);
    const target = modes.findIndex((mode) => mode.key === key);
    if (target >= 0) to = modeStates[target]!.select(true);
    if (to !== null) go(to);
  };
  return {
    ...scope,
    displayedActiveSessionId,
    pendingNavPath: displayedPendingNavPath,
    openNavPath,
    openSession,
    switchMode,
  };
}
