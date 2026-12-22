/**
 * Task-completion notifications: which conversations have finished, and whether to say so.
 *
 * Watches the tracked Session list for active→idle transitions (lib/completion-notify) and
 * announces each (lib/completion-notice) with the Session's title; the notification's click opens
 * that Session. Only the sidebar's own conversations notify (observedSessions): an archived
 * Session — one a program opened and nobody kept, or one the user filed away — a subagent and an
 * organization's Session never do.
 *
 * Two gates, both from lib/notification-pref: the user turned the preference on, and the
 * platform grants permission at this moment. The permission is checked every time rather
 * than trusted from the moment it was granted — an OS can take it back while the app runs,
 * and a revoked permission must not be read as "show it anyway". There is no gate on the
 * desktop shell: the switch that opens this feature is the same in a browser, and the
 * permission prompt it triggers is one the user just asked for.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { S } from "../lib/strings";
import { announceFinished, onNoticeOpened } from "../lib/completion-notice";
import { createCompletionTracker, observedSessions } from "../lib/completion-notify";
import {
  notificationPermission,
  notificationsEnabledVersion,
  readNotificationsEnabled,
  subscribeNotificationsEnabled,
} from "../lib/notification-pref";
import { useProject } from "./project";
import { useSessions } from "./sessions";

export function useCompletionNotifications(): void {
  const { sessions } = useSessions();
  const { setCurrentAgentId } = useProject();
  const navigate = useNavigate();

  const trackerRef = useRef(createCompletionTracker());
  // A click comes long after the effect ran, so it goes through a ref to the latest.
  const openRef = useRef<(sessionId: string) => void>(() => undefined);
  openRef.current = (sessionId) => {
    // Mirrors the sidebar's openSession: the current agent follows the Session.
    const agentId = sessions.find((s) => s.sessionId === sessionId)?.agentId;
    if (agentId !== undefined) setCurrentAgentId(agentId);
    navigate(`/chat/${sessionId}`);
  };
  useEffect(() => onNoticeOpened((sessionId) => openRef.current(sessionId)), []);

  // The settings switch writes the preference; this follows it without a reload.
  useSyncExternalStore(subscribeNotificationsEnabled, notificationsEnabledVersion);
  const enabled = readNotificationsEnabled();
  useEffect(() => {
    // The tracker must see every snapshot — also while focused, and also while the
    // preference is off: completions the user watched happen, or that happened while
    // notifications were switched off, are consumed silently here instead of surfacing on
    // a later blur or replaying the moment the preference is switched back on.
    const completed = trackerRef.current.observe(observedSessions(sessions));
    if (!enabled) return;
    if (completed.length === 0) return;
    if (notificationPermission() !== "granted") return;
    for (const sessionId of completed) {
      const title =
        sessions.find((s) => s.sessionId === sessionId)?.title ?? S.chat.defaultSessionTitle;
      announceFinished(
        { sessionId, title: S.notify.taskCompleteTitle, body: S.notify.taskCompleteBody(title) },
        () => openRef.current(sessionId),
      );
    }
  }, [enabled, sessions]);
}
