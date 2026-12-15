/**
 * The plugin's always-mounted layer for automatic backups' failures (`WebAppModule.layers`): when
 * a run ends as the third failure in a row, it asks the Web App for a system notification
 * (`notifySystem`), which shows only when the person turned notifications on and the platform
 * allows it. In the desktop window it is an OS notification.
 *
 * - Once per streak: the count reaches three only once, and again only after a success brings it
 *   back to zero. A cancelled run leaves the count where it was.
 * - Only a run's end counts: each `backup_schedule` event names the last run, and an event naming
 *   the run already seen (a save, the next run starting) is not a new failure. The status read
 *   when the layer mounts says which run was last before it.
 * - Only admins' windows receive these events, and with no window open nothing is shown; the
 *   page's line still says how many failed.
 */
import { useEffect } from "react";
import { notifySystem, subscribeUserEvents } from "@prismshadow/penguin-web-plugin";
import type { BackupScheduleStatus } from "../types";
import * as api from "./api";
import { isBackupScheduleEvent } from "./backup-state";
import { failureReason } from "./schedule-section";
import { S } from "./strings";

/** The failures in a row that bring the notification. */
const FAILURES_TO_NOTIFY = 3;
/** One notification per install: a newer one replaces the last. */
const NOTICE_TAG = "backup-failures";

export function ScheduleFailureNotifier() {
  useEffect(() => {
    let live = true;
    /** The start of the last run seen; undefined until a status or an event says. */
    let seen: string | null | undefined;
    const take = (status: BackupScheduleStatus) => {
      const last = status.lastRun;
      if (last === null || last.at === seen) return;
      seen = last.at;
      if (last.outcome !== "failed" || status.failures !== FAILURES_TO_NOTIFY) return;
      notifySystem({
        title: S.backup.schedule.notifyTitle,
        body: S.backup.schedule.failedInRow(status.failures, failureReason(last)),
        tag: NOTICE_TAG,
      });
    };
    const off = subscribeUserEvents((ev) => {
      if (isBackupScheduleEvent(ev)) take(ev.status);
    });
    // Administrators only: anyone else is refused the read, and receives no event either.
    api.getBackupSchedule().then(
      (status) => {
        if (live && seen === undefined) seen = status.lastRun?.at ?? null;
      },
      () => undefined,
    );
    return () => {
      live = false;
      off();
    };
  }, []);
  return null;
}
