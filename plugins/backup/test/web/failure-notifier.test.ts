// @vitest-environment jsdom
/**
 * The system notification after automatic backups keep failing
 * (plugins/backup/src/web/failure-notifier.tsx), with the face's stand-in host: the user channel's
 * events are pushed by the test, and each notification the plugin asks for is recorded.
 *
 * - Given runs failing in a row, the notification comes once, when a run ends as the third
 *   failure; a fourth failure, a save and the next run starting bring no second one.
 * - Given a success after that, the count starts again, and the next third failure in a row
 *   brings the notification again.
 * - Given a window opened after the third failure, the events about that same run bring nothing.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { provideTestHost, type TestHostRecord } from "@prismshadow/penguin-web-plugin/testing";
import type { UserChannelEvent } from "@prismshadow/penguin-web-plugin";
import type { BackupScheduleRun, BackupScheduleStatus } from "../../src/types";
import { ScheduleFailureNotifier } from "../../src/web/failure-notifier";
import { mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch, type FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const SCHEDULE = {
  enabled: true,
  folder: "/media/ana/backups",
  every: "daily" as const,
  at: "12:00",
  keep: 7,
  secrets: false,
};

const statusOf = (
  lastRun: BackupScheduleRun | null,
  failures: number,
  over: Partial<BackupScheduleStatus> = {},
): BackupScheduleStatus => ({
  schedule: SCHEDULE,
  lastRun,
  lastSuccess: null,
  failures,
  nextRun: "2026-12-20T12:00:00.000Z",
  running: false,
  suggest: false,
  ...over,
});

const failedOn = (day: number): BackupScheduleRun => ({
  at: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  outcome: "failed",
  error: { code: "folder_missing", message: "The folder /media/ana/backups is not there." },
});
const doneOn = (day: number): BackupScheduleRun => ({
  at: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  outcome: "done",
  file: `/media/ana/backups/PenguinHarness-backup-2026-12-${day}-1200.tar.gz`,
  bytes: 1000,
});

let record: TestHostRecord;
let listener: ((event: UserChannelEvent) => void) | null;
let fetch: FakeFetch;

/** Mounts the layer in a window whose status read answers `initial`. */
async function open(initial: BackupScheduleStatus) {
  listener = null;
  record = provideTestHost({
    subscribeUserEvents: (l) => {
      listener = l;
      return () => {
        listener = null;
      };
    },
  });
  fetch = stubFetch((r) =>
    r.path === "/api/admin/backup/schedule" ? json(initial) : json({}, 404),
  );
  await mount(h(ScheduleFailureNotifier));
  await waitFor(() => listener !== null && fetch.requests.length > 0);
  // The status read settles before the first event.
  await new Promise((r) => setTimeout(r, 20));
}

const push = (status: BackupScheduleStatus) =>
  listener!({ type: "backup_schedule", status } as UserChannelEvent);

afterEach(unmountAll);

describe("automatic backups that keep failing", () => {
  it("bring one notification, at the third failure in a row", async () => {
    await open(statusOf(null, 0));
    push(statusOf(failedOn(14), 1));
    push(statusOf(failedOn(15), 2));
    expect(record.notices).toEqual([]);
    push(statusOf(failedOn(16), 3));
    expect(record.notices).toHaveLength(1);
    expect(record.notices[0]!.tag).toBe("backup-failures");

    // A save, the next run starting, then a fourth failure.
    push(statusOf(failedOn(16), 3));
    push(statusOf(failedOn(16), 3, { running: true }));
    push(statusOf(failedOn(17), 4));
    expect(record.notices).toHaveLength(1);
  });

  it("bring it again only after a success started the count afresh", async () => {
    await open(statusOf(failedOn(16), 3));
    push(statusOf(failedOn(17), 4));
    push(statusOf(doneOn(18), 0));
    push(statusOf(failedOn(19), 1));
    push(statusOf(failedOn(20), 2));
    expect(record.notices).toEqual([]);
    push(statusOf(failedOn(21), 3));
    expect(record.notices).toHaveLength(1);
  });

  it("bring nothing for the run that had already failed when the window opened", async () => {
    await open(statusOf(failedOn(16), 3));
    push(statusOf(failedOn(16), 3, { running: true }));
    push(statusOf(failedOn(16), 3));
    expect(record.notices).toEqual([]);
  });
});
