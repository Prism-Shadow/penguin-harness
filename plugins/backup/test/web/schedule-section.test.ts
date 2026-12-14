// @vitest-environment jsdom
/**
 * Settings › Server › Backup & move › Automatic backups as an admin meets it in a browser
 * (plugins/backup/src/web/schedule-section.tsx), against the fetch fake.
 *
 * - Given them off, only the switch shows; turned on, the folder, frequency, time, count and
 *   secrets show, and Save sends the whole schedule. With the secrets turned on, Save waits for
 *   the passphrase typed the same way twice, and then sends it.
 * - Given the secrets already on, the boxes left empty keep the passphrase: Save sends none.
 * - Given the last runs failing because the folder is gone, the section says so and how many in
 *   a row, under the last success and the next run.
 * - Given the first backup made by hand, the section suggests turning them on: «Turn on» shows
 *   the form, and the × dismisses the suggestion on the server.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import type { BackupScheduleStatus } from "../../src/types";
import { createBackupPageStore } from "../../src/web/backup-state";
import { ScheduleSection } from "../../src/web/schedule-section";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  field,
  mount,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch, type FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const OFF: BackupScheduleStatus = {
  schedule: {
    enabled: false,
    folder: "/home/ana/Documents",
    every: "daily",
    at: "12:00",
    keep: 7,
    secrets: false,
  },
  lastRun: null,
  lastSuccess: null,
  failures: 0,
  nextRun: null,
  running: false,
  suggest: false,
};

let fetch: FakeFetch;

/** Answers the schedule's routes from `status`, a save with what was sent. */
async function open(status: BackupScheduleStatus) {
  let current = status;
  fetch = stubFetch((r) => {
    if (r.path === "/api/admin/backup/schedule" && r.method === "PUT") {
      const { passphrase: _secret, ...schedule } = r.body as Record<string, unknown>;
      current = {
        ...current,
        schedule: schedule as unknown as BackupScheduleStatus["schedule"],
        nextRun: "2026-12-15T12:00:00.000Z",
      };
      return json(current);
    }
    if (r.path === "/api/admin/backup/schedule/suggestion/dismiss") {
      current = { ...current, suggest: false };
      return json(current);
    }
    return json(current);
  });
  const store = createBackupPageStore();
  await store.getState().loadSchedule();
  await mount(h(LocaleProvider, null, h(ScheduleSection, { store })));
  await waitFor(() => document.body.textContent?.includes(S.backup.schedule.section) === true);
  return store;
}

const saves = () =>
  fetch.requests.filter((r) => r.method === "PUT" && r.path === "/api/admin/backup/schedule");

afterEach(unmountAll);

describe("automatic backups on the Backup & move page", () => {
  it("shows the settings once turned on and saves them with the passphrase typed twice", async () => {
    await open(OFF);
    const t = S.backup.schedule;
    expect(document.body.textContent).not.toContain(t.folder);
    await click(switchNamed(t.enabled));
    expect(document.body.textContent).toContain(t.keep);
    await click(button(t.weekly));
    await click(switchNamed(t.secrets));
    expect(button(t.save).disabled).toBe(true);
    await type(field(t.passphrase), "correct horse");
    await type(field(t.passphraseAgain), "correct hors");
    expect(document.body.textContent).toContain(S.backup.dialog.passphraseMismatch);
    expect(button(t.save).disabled).toBe(true);
    await type(field(t.passphraseAgain), "correct horse");
    await click(button(t.save));
    await waitFor(() => saves().length === 1);
    expect(saves()[0]!.body).toEqual({
      enabled: true,
      folder: "/home/ana/Documents",
      every: "weekly",
      at: "12:00",
      keep: 7,
      secrets: true,
      passphrase: "correct horse",
    });
  });

  it("keeps the passphrase when the boxes are left empty", async () => {
    await open({ ...OFF, schedule: { ...OFF.schedule, enabled: true, secrets: true } });
    const t = S.backup.schedule;
    await type(field(t.folder), "/mnt/drive");
    await click(button(t.save));
    await waitFor(() => saves().length === 1);
    expect(saves()[0]!.body).toEqual({
      enabled: true,
      folder: "/mnt/drive",
      every: "daily",
      at: "12:00",
      keep: 7,
      secrets: true,
    });
  });

  it("says why the last runs failed, and how many in a row", async () => {
    await open({
      ...OFF,
      schedule: { ...OFF.schedule, enabled: true },
      lastSuccess: { at: "2026-12-11T12:00:00.000Z", outcome: "done", file: "/x.tar.gz", bytes: 1 },
      lastRun: {
        at: "2026-12-14T12:00:00.000Z",
        outcome: "failed",
        error: { code: "folder_missing", message: "The folder /media/drive is not there." },
      },
      failures: 3,
      nextRun: "2099-12-15T12:00:00.000Z",
    });
    const t = S.backup.schedule;
    const text = document.body.textContent ?? "";
    expect(text).toContain(t.failedInRow(3, t.reasons.folder_missing!));
    expect(text).toContain(t.lastSuccess("").trim());
    expect(text).toContain(t.next("").trim());
  });

  it("suggests them after the first backup, and forgets the suggestion when dismissed", async () => {
    await open({ ...OFF, suggest: true });
    const t = S.backup.schedule;
    expect(document.body.textContent).toContain(t.suggest);
    await click(button(t.turnOn));
    expect(switchNamed(t.enabled).getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).not.toContain(t.suggest);

    await unmountAll();
    await open({ ...OFF, suggest: true });
    await click(button(t.dismiss));
    await waitFor(() => !(document.body.textContent ?? "").includes(t.suggest));
    expect(
      fetch.requests.some((r) => r.path === "/api/admin/backup/schedule/suggestion/dismiss"),
    ).toBe(true);
  });
});
