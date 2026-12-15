/**
 * Backup & move's state (plugins/backup/src/web/backup-state.ts), driven through the real
 * endpoint wrappers against the fetch fake.
 *
 * - Given the page opening, it reads the backup's status and the restore's state; a restore state
 *   that cannot be read leaves the page without a report and says why.
 * - Given the desktop app's own window, the page may show files in the file manager; a browser's
 *   may not.
 * - Given a backup's events, a newer one replaces the one on screen and an older one is dropped.
 * - Given «Enable all», the server is asked with an empty body and its answer replaces the state.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { describe, expect, it } from "vitest";
import type { AdminRestoreResponse, BackupJob, BackupStatus } from "../../src/types";
import { createBackupPageStore } from "../../src/web/backup-state";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const job = (id: string, startedAt: string, state: BackupJob["state"] = "running"): BackupJob => ({
  id,
  state,
  startedAt,
  folder: "/home/ana/Documents",
  secrets: false,
  bytesRead: 0,
  estimatedBytes: 100,
  projectId: null,
  projectName: null,
  runningSessions: 0,
});

const STATUS: BackupStatus = {
  job: job("b2", "2026-12-14T10:00:00.000Z"),
  folder: "/home/ana/Documents",
  fresh: false,
  firstRunDismissed: false,
};

const RESTORE: AdminRestoreResponse = {
  report: null,
  held: { since: "2026-12-14T08:00:00.000Z", parts: ["schedules", "messaging"] },
  aside: [],
};

describe("the Backup & move page's state", () => {
  it("reads the status and the restore, and says why when the restore cannot be read", async () => {
    const errors: string[] = [];
    stubFetch((r) => {
      if (r.path === "/api/admin/backup") return json(STATUS);
      if (r.path === "/api/admin/backup/restore") return apiError(500, "internal", "disk gone");
      return json({ sessionVia: "password" });
    });
    const store = createBackupPageStore((message) => errors.push(message));
    await store.getState().load();
    expect(store.getState().status).toEqual(STATUS);
    expect(store.getState().restore).toBeNull();
    expect(errors).toHaveLength(1);
  });

  it("shows files in the file manager from the desktop app's window alone", async () => {
    const opened = async (sessionVia: string) => {
      stubFetch((r) => {
        if (r.path === "/api/admin/backup") return json(STATUS);
        if (r.path === "/api/me") return json({ sessionVia });
        return json(RESTORE);
      });
      const store = createBackupPageStore();
      await store.getState().load();
      return store.getState().canReveal;
    };
    expect(await opened("desktop")).toBe(true);
    expect(await opened("password")).toBe(false);
  });

  it("follows a newer backup's events and drops an older one's", async () => {
    stubFetch((r) => (r.path === "/api/admin/backup" ? json(STATUS) : json(RESTORE)));
    const store = createBackupPageStore();
    await store.getState().load();
    store.getState().applyJob({ ...job("b1", "2026-12-14T09:00:00.000Z"), state: "done" });
    expect(store.getState().status?.job?.id).toBe("b2");
    store.getState().applyJob({ ...job("b2", "2026-12-14T10:00:00.000Z"), bytesRead: 60 });
    expect(store.getState().status?.job?.bytesRead).toBe(60);
  });

  it("enables everything a restore held off and shows the host's answer", async () => {
    const fetch = stubFetch((r) => {
      if (r.path === "/api/admin/backup") return json(STATUS);
      if (r.path === "/api/admin/backup/restore/enable") return json({ ...RESTORE, held: null });
      return json(RESTORE);
    });
    const store = createBackupPageStore();
    await store.getState().load();
    await store.getState().enable({});
    const posted = fetch.requests.find((r) => r.path === "/api/admin/backup/restore/enable");
    expect(posted?.body).toEqual({});
    expect(store.getState().restore?.held).toBeNull();
  });
});
