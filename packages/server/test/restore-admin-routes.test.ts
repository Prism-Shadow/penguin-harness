/**
 * The restore's admin routes (PRFC-0049) behind Settings › Backup & move: what the last restore
 * reported, what it still holds off, and the data roots it moved aside.
 *
 * - The page reads the report, the waiting mark and the folders beside the data root; a folder's
 *   size arrives on a later read, measured in the background.
 * - Dismissing the report marks the file and keeps it.
 * - A folder moved aside is removed by its name only, and only one a restore made.
 * - Only an admin reads or changes any of it, and every change takes a person's sign-in: the
 *   local API token every Agent's shell holds is refused.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  readRestoreReport,
  writeRestoreReport,
  type RestoreReport,
} from "@prismshadow/penguin-core";
import type { AdminRestoreResponse } from "../src/api/types.js";
import { RESTORE_WAITING_KEY } from "../src/restore/waiting.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";

function report(): RestoreReport {
  return {
    restoredAt: "2026-12-14T09:30:00.000Z",
    archive: "/backups/PenguinHarness-backup-2026-12-13-2200.tar.gz",
    createdAt: "2026-12-13T22:00:00.000Z",
    source: {
      os: "win32",
      arch: "x64",
      root: "C:\\Users\\alice\\.penguin\\data",
      version: "0.3.0",
    },
    counts: { projects: 2, agents: 5, sessions: 40 },
    aside: null,
    secrets: "skipped",
    missingSecrets: ["Project default_project: provider deepseek API key"],
    workspaces: [{ from: "C:\\Users\\alice\\code\\app", to: null, found: false }],
    external: [],
    conflicts: [],
    links: [],
    machines: ["build-box"],
    plugins: { reinstall: false, list: [] },
    paused: true,
    runningSessions: [],
  };
}

describe("Settings › Backup & move: the restore's admin routes", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  let aside: string;
  const asideName = () => path.basename(aside);

  beforeAll(async () => {
    t = await createTestApp();
    aside = `${t.root}.before-restore-20261214-093000`;
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterEach(async () => {
    await fs.rm(path.join(t.root, "restore-report.json"), { force: true });
    await fs.rm(aside, { recursive: true, force: true });
    t.deps.serverSettingsRepo.delete(RESTORE_WAITING_KEY);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  /** A data root a restore moved aside: beside this one, named as the restore names it. */
  async function movedAside(): Promise<void> {
    await fs.mkdir(path.join(aside, "projects"), { recursive: true });
    await fs.writeFile(path.join(aside, "web.db"), Buffer.alloc(3000));
    await fs.writeFile(path.join(aside, "projects", "notes.md"), Buffer.alloc(1000));
  }

  async function read(): Promise<AdminRestoreResponse> {
    const res = await admin.get("/api/admin/restore");
    expect(res.status).toBe(200);
    return (await res.json()) as AdminRestoreResponse;
  }

  it("shows nothing for a data root that was never restored", async () => {
    expect(await read()).toEqual({ report: null, waiting: null, aside: [] });
  });

  it("shows the report, what is held off, and the data root moved aside with its size once measured", async () => {
    await writeRestoreReport(t.root, report());
    t.deps.serverSettingsRepo.set(
      RESTORE_WAITING_KEY,
      JSON.stringify({ since: "2026-12-14T09:30:00.000Z", schedules: true, messaging: false }),
    );
    await movedAside();

    const first = await read();
    expect(first.report).toEqual(report());
    expect(first.waiting).toEqual({
      since: "2026-12-14T09:30:00.000Z",
      schedules: true,
      messaging: false,
    });
    expect(first.aside).toEqual([
      { name: asideName(), path: aside, bytes: null, modifiedAt: expect.any(String) as unknown },
    ]);

    // Measured in the background: a later read has the figure.
    let bytes: number | null = null;
    for (let i = 0; i < 250 && bytes === null; i++) {
      bytes = (await read()).aside[0]!.bytes;
      if (bytes === null) await new Promise((r) => setTimeout(r, 20));
    }
    expect(bytes).toBe(4000);
  });

  it("dismissing the report marks the file and keeps it", async () => {
    await writeRestoreReport(t.root, report());
    const res = await admin.post("/api/admin/restore/report/dismiss");
    expect(res.status).toBe(200);
    const answered = (await res.json()) as AdminRestoreResponse;
    expect(answered.report?.dismissedAt).toEqual(expect.any(String));
    const kept = await readRestoreReport(t.root);
    expect(kept).toEqual({ ...report(), dismissedAt: answered.report!.dismissedAt });
  });

  it("dismissing when there is no report is not found", async () => {
    const res = await admin.post("/api/admin/restore/report/dismiss");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "restore_report_not_found",
    );
  });

  it("removes a data root moved aside by its name, and nothing that is not one", async () => {
    await movedAside();
    // A name a restore never gives, even for a folder that is there.
    const other = `${t.root}.backup-copy`;
    await fs.mkdir(other, { recursive: true });
    try {
      const refused = await admin.delete(
        `/api/admin/restore/aside/${encodeURIComponent(path.basename(other))}`,
      );
      expect(refused.status).toBe(400);
      expect(await fs.stat(other)).toBeTruthy();
      // The right shape of name, but no such folder.
      const missing = await admin.delete(
        `/api/admin/restore/aside/${path.basename(t.root)}.before-restore-20200101-000000`,
      );
      expect(missing.status).toBe(404);

      const removed = await admin.delete(`/api/admin/restore/aside/${asideName()}`);
      expect(removed.status).toBe(200);
      expect(((await removed.json()) as AdminRestoreResponse).aside).toEqual([]);
      await expect(fs.stat(aside)).rejects.toThrow();
    } finally {
      await fs.rm(other, { recursive: true, force: true });
    }
  });

  it("is an admin's alone, and every change takes a person's sign-in", async () => {
    await writeRestoreReport(t.root, report());
    await movedAside();
    t.deps.serverSettingsRepo.set(
      RESTORE_WAITING_KEY,
      JSON.stringify({ since: "2026-12-14T09:30:00.000Z", schedules: true, messaging: true }),
    );

    const member = apiClient(t.app, (await provisionUser(t.app, "restore_member")).cookie);
    const memberRead = await member.get("/api/admin/restore");
    expect(memberRead.status).toBe(403);
    expect(((await memberRead.json()) as { error: { code: string } }).error.code).toBe(
      "admin_required",
    );

    const token = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect((await token.get("/api/admin/restore")).status).toBe(200);
    for (const res of [
      await token.post("/api/admin/restore/enable", {}),
      await token.post("/api/admin/restore/report/dismiss"),
      await token.delete(`/api/admin/restore/aside/${asideName()}`),
    ]) {
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("human_required");
    }
    // Nothing changed.
    expect((await read()).waiting).toMatchObject({ schedules: true, messaging: true });
    expect((await readRestoreReport(t.root))?.dismissedAt).toBeUndefined();
    expect(await fs.stat(aside)).toBeTruthy();
  });
});
