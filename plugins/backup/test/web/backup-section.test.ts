// @vitest-environment jsdom
/**
 * Settings › Server › Backup & move as an admin meets it in a browser
 * (plugins/backup/src/web/backup-section.tsx and backup-dialog.tsx), against the fetch fake.
 *
 * - Given a browser (no desktop bridge), the page offers no restore button and shows the command
 *   that restores on the server's computer instead.
 * - Given «Back up now», the dialog lists the Workspaces outside the data root unticked; two
 *   passphrases that differ say so and keep Start waiting; typed alike, Start sends the folder,
 *   the passphrase, the ticked Workspace and the logs choice, and the dialog follows the backup
 *   to its end — the file's path and, in a browser, a download link.
 * - Given a data root a restore moved aside, Delete asks first, and only the confirmation deletes it.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import type {
  AdminRestoreResponse,
  BackupJob,
  BackupMeasureResponse,
  BackupScheduleStatus,
  BackupStatus,
} from "../../src/types";
import { BackupSection, RESTORE_COMMAND } from "../../src/web/backup-section";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch, type FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const FOLDER = "/home/ana/Documents";
const STATUS: BackupStatus = { job: null, folder: FOLDER, fresh: false, firstRunDismissed: false };
const MEASURE: BackupMeasureResponse = {
  ...STATUS,
  parts: {
    traces: 600,
    agentState: 100,
    workspaces: 100,
    scratchpads: 50,
    appData: 50,
    plugins: 50,
    logs: 40,
    settings: 50,
  },
  counts: { projects: 1, agents: 2, sessions: 3 },
  outside: [{ path: "/srv/site", bytes: 300 }],
  secrets: {
    modelKeys: 1,
    modelSignIns: 0,
    vaults: 0,
    bots: 0,
    sshPasswords: 0,
    pluginSettings: 0,
  },
  freeBytes: null,
};
const ASIDE = "/home/ana/.penguin/data.before-restore-20261214-083012";
const RESTORE: AdminRestoreResponse = {
  report: null,
  held: null,
  aside: [
    {
      name: "data.before-restore-20261214-083012",
      path: ASIDE,
      bytes: 2048,
      modifiedAt: "2026-12-14T08:30:12.000Z",
    },
  ],
};

const SCHEDULE: BackupScheduleStatus = {
  schedule: {
    enabled: false,
    folder: FOLDER,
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
let current: BackupJob | null = null;

function serve() {
  current = null;
  fetch = stubFetch((r) => {
    if (r.path === "/api/admin/backup" && r.method === "GET")
      return json({ ...STATUS, job: current });
    if (r.path === "/api/admin/backup/measure") return json(MEASURE);
    if (r.path === "/api/admin/backup/schedule") return json(SCHEDULE);
    if (r.path === "/api/admin/backup" && r.method === "POST") {
      current = {
        id: "b1",
        state: "done",
        startedAt: "2026-12-14T10:00:00.000Z",
        folder: FOLDER,
        secrets: true,
        bytesRead: 1300,
        estimatedBytes: 1300,
        projectId: null,
        projectName: null,
        runningSessions: 0,
        file: `${FOLDER}/penguin-backup-20261214-1000.tar.gz`,
        bytes: 900,
        ms: 4000,
      };
      return json({ job: current }, 202);
    }
    if (r.path.startsWith("/api/admin/backup/restore/aside/"))
      return json({ ...RESTORE, aside: [] });
    return json(RESTORE);
  });
}

async function open() {
  serve();
  await mount(h(LocaleProvider, null, h(BackupSection)));
  await waitFor(() => hasButton(S.backup.backUpNow));
}

afterEach(unmountAll);

describe("the Backup & move page in a browser", () => {
  it("shows the restore command instead of a restore button", async () => {
    await open();
    expect(hasButton(S.backup.restore.action)).toBe(false);
    expect(document.body.textContent).toContain(RESTORE_COMMAND);
  });

  it("backs up with the chosen Workspace, logs and passphrase, then shows the file", async () => {
    await open();
    await click(button(S.backup.backUpNow));
    await waitFor(() => document.querySelector('input[aria-label="/srv/site"]') !== null);
    const site = document.querySelector<HTMLInputElement>('input[aria-label="/srv/site"]')!;
    expect(site.checked).toBe(false);
    await click(site);
    await click(field(S.backup.dialog.includeLogs));
    await type(field(S.backup.dialog.passphrase), "correct horse");
    await type(field(S.backup.dialog.passphraseAgain), "correct hors");
    expect(dialogs()[0]!.textContent).toContain(S.backup.dialog.passphraseMismatch);
    expect(button(S.backup.dialog.start).disabled).toBe(true);
    await type(field(S.backup.dialog.passphraseAgain), "correct horse");
    await click(button(S.backup.dialog.start));
    await waitFor(() => (dialogs()[0]?.textContent ?? "").includes(S.backup.dialog.done));
    const post = fetch.requests.find((r) => r.method === "POST" && r.path === "/api/admin/backup");
    expect(post?.body).toEqual({
      folder: FOLDER,
      passphrase: "correct horse",
      includeWorkspaces: ["/srv/site"],
      includeLogs: true,
    });
    const dialog = dialogs()[0]!;
    expect(dialog.textContent).toContain(`${FOLDER}/penguin-backup-20261214-1000.tar.gz`);
    expect(dialog.querySelector('a[href="/api/admin/backup/download"]')).not.toBeNull();
  });

  it("deletes a data root moved aside only once the deletion is confirmed", async () => {
    await open();
    await waitFor(() => document.body.textContent?.includes(ASIDE) === true);
    await click(button(S.backup.restore.deleteAside));
    expect(fetch.requests.some((r) => r.method === "DELETE")).toBe(false);
    const confirm = dialogs().at(-1)!;
    const yes = [...confirm.querySelectorAll("button")].find(
      (b) => b.textContent === S.backup.restore.deleteAside,
    )!;
    await click(yes);
    await waitFor(() => document.body.textContent?.includes(ASIDE) === false);
    const deleted = fetch.requests.filter((r) => r.method === "DELETE").map((r) => r.path);
    expect(deleted).toEqual([
      `/api/admin/backup/restore/aside/${encodeURIComponent("data.before-restore-20261214-083012")}`,
    ]);
  });
});
