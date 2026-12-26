/**
 * Task-completion notifications: which conversations have finished, and whether to say so.
 *
 * Watches the tracked Session list for active→idle transitions (lib/completion-notify) and
 * announces each (lib/completion-notice) with the Session's title; the notification's click opens
 * that Session. Only the sidebar's own conversations notify (observedSessions): an archived
 * Session — one a program opened and nobody kept, or one the user filed away — a subagent and an
 * organization's Session never do.
 *
 * The list is followed in its store, not on screen: the screen is told once a frame
 * (lib/once-a-frame.ts), and a run may start and end within one.
 *
 * Two gates, both from lib/notification-pref: the user turned the preference on, and the
 * platform grants permission at this moment. The permission is checked every time rather
 * than trusted from the moment it was granted — an OS can take it back while the app runs,
 * and a revoked permission must not be read as "show it anyway". There is no gate on the
 * desktop shell: the switch that opens this feature is the same in a browser, and the
 * permission prompt it triggers is one the user just asked for.
 */
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { S } from "../lib/strings";
import { announceFinished, onNoticeOpened } from "../lib/completion-notice";
import { createCompletionTracker, observedSessions } from "../lib/completion-notify";
import { notificationPermission, readNotificationsEnabled } from "../lib/notification-pref";
import { useProject } from "./project";
import { useSessionsStore } from "./sessions";

export function useCompletionNotifications(): void {
  const store = useSessionsStore();
  const { setCurrentAgentId } = useProject();
  const navigate = useNavigate();

  // A click comes long after the effect ran, so it goes through a ref to the latest.
  const openRef = useRef<(sessionId: string) => void>(() => undefined);
  openRef.current = (sessionId) => {
    // Mirrors the sidebar's openSession: the current agent follows the Session.
    const agentId = store?.getState().sessions.find((s) => s.sessionId === sessionId)?.agentId;
    if (agentId !== undefined) setCurrentAgentId(agentId);
    navigate(`/chat/${sessionId}`);
  };
  useEffect(() => onNoticeOpened((sessionId) => openRef.current(sessionId)), []);

  useEffect(() => {
    if (store === null) return;
    const tracker = createCompletionTracker();
    tracker.observe(observedSessions(store.getState().sessions));
    return store.subscribe(({ sessions }, before) => {
      if (sessions === before.sessions) return;
      // The tracker must see every snapshot, also while the window is focused or the preference
      // is off: a completion the user watched, or one while notifications were switched off, is
      // consumed silently here instead of replaying the moment they are switched on.
      const completed = tracker.observe(observedSessions(sessions));
      if (completed.length === 0 || !readNotificationsEnabled()) return;
      if (notificationPermission() !== "granted") return;
      for (const sessionId of completed) {
        const title =
          sessions.find((s) => s.sessionId === sessionId)?.title ?? S.chat.defaultSessionTitle;
        announceFinished(
          { sessionId, title: S.notify.taskCompleteTitle, body: S.notify.taskCompleteBody(title) },
          () => openRef.current(sessionId),
        );
      }
    });
  }, [store]);
}
