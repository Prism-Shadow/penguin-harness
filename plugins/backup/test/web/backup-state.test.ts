/**
 * Backup & move's state (plugins/backup/src/web/backup-state.ts), driven through the real
 * endpoint wrappers against the fetch fake.
 *
 * - Given the page opening, it reads the backup's status and the restore's state; a host without
 *   the restore routes (404) leaves the restore empty and says nothing.
 * - Given the desktop app's own window, the page may show files in the file manager; a browser's
 *   may not.
 * - Given a backup's events, a newer one replaces the one on screen and an older one is dropped.
 * - Given «Enable all», the host is asked with an empty body and its answer replaces the state.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { describe, expect, it } from "vitest";
import type { BackupJob, BackupStatus, RestoreState } from "../../src/types";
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
};

const RESTORE: RestoreState = {
  report: null,
  waiting: { since: "2026-12-14T08:00:00.000Z", schedules: true, messaging: true },
  aside: [],
};

describe("the Backup & move page's state", () => {
  it("reads the status and the restore, and takes a host without restore routes quietly", async () => {
    const errors: string[] = [];
    stubFetch((r) => (r.path === "/api/admin/backup" ? json(STATUS) : apiError(404, "not_found")));
    const store = createBackupPageStore((message) => errors.push(message));
    await store.getState().load();
    expect(store.getState().status).toEqual(STATUS);
    expect(store.getState().restore).toBeNull();
    expect(errors).toEqual([]);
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
      if (r.path === "/api/admin/restore/enable") return json({ ...RESTORE, waiting: null });
      return json(RESTORE);
    });
    const store = createBackupPageStore();
    await store.getState().load();
    await store.getState().enable({});
    const posted = fetch.requests.find((r) => r.path === "/api/admin/restore/enable");
    expect(posted?.body).toEqual({});
    expect(store.getState().restore?.waiting).toBeNull();
  });
});
