/**
 * Automatic backups' routes (`/api/admin/backup/schedule*`), which the backup plugin's server
 * module contributes, on the real App with the plugin loaded from its sources (./plugin.ts).
 *
 * - Given a server where they were never set, they read as off, daily at 12:00, keeping 7, into
 *   the folder the backup dialog proposes, with no next run and no suggestion.
 * - Given a backup made by hand, the page suggests them, until dismissed.
 * - Given the secrets turned on, a passphrase is needed; with one they are on, and neither the
 *   answer nor a read names the key or the passphrase. Saved again without one, the key stays.
 * - Given a folder that is not there, a relative folder or a count out of range, the save is a
 *   400 and nothing changes.
 * - Given the local API token an Agent's shell holds, every write is 403 `human_required`; given
 *   a member, every route is 403 `admin_required`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BackupScheduleStatus, BackupStatus } from "./plugin.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { backupPlugin } from "./plugin.js";

const PASSPHRASE = "correct horse battery";

describe("Automatic backups", () => {
  let t: TestApp;
  let out: string;

  beforeEach(async () => {
    t = await createTestApp({ plugins: backupPlugin() });
    out = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-schedule-out-"));
  });
  afterEach(async () => {
    await t.cleanup();
    await fs.rm(out, { recursive: true, force: true });
  });

  const json = async <T>(pending: Response | Promise<Response>, status = 200): Promise<T> => {
    const res = await pending;
    expect(res.status, await res.clone().text()).toBe(status);
    return (await res.json()) as T;
  };
  const code = async (pending: Response | Promise<Response>, status: number): Promise<string> => {
    const res = await pending;
    expect(res.status).toBe(status);
    return ((await res.json()) as { error: { code: string } }).error.code;
  };
  const admin = async () => apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const on = (over: Record<string, unknown> = {}) => ({
    enabled: true,
    folder: out,
    every: "daily",
    at: "02:30",
    keep: 3,
    secrets: false,
    ...over,
  });

  it("reads as off until set", async () => {
    const client = await admin();
    const status = await json<BackupScheduleStatus>(client.get("/api/admin/backup/schedule"));
    const proposed = (await json<BackupStatus>(client.get("/api/admin/backup"))).folder;
    expect(status).toEqual({
      schedule: {
        enabled: false,
        folder: proposed,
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
    });
  });

  it("suggests them after a backup made by hand, until dismissed", async () => {
    const client = await admin();
    await json(
      client.post("/api/admin/backup", { folder: out, includeWorkspaces: [], includeLogs: false }),
      202,
    );
    let status: BackupScheduleStatus | null = null;
    for (let i = 0; i < 400 && status?.suggest !== true; i++) {
      await new Promise((r) => setTimeout(r, 50));
      status = await json<BackupScheduleStatus>(client.get("/api/admin/backup/schedule"));
    }
    expect(status?.suggest).toBe(true);
    const dismissed = await json<BackupScheduleStatus>(
      client.post("/api/admin/backup/schedule/suggestion/dismiss", {}),
    );
    expect(dismissed.suggest).toBe(false);
    expect(
      (await json<BackupScheduleStatus>(client.get("/api/admin/backup/schedule"))).suggest,
    ).toBe(false);
  });

  it("turns the secrets on with a passphrase, and never answers with the key", async () => {
    const client = await admin();
    expect(
      await code(client.put("/api/admin/backup/schedule", on({ secrets: true })), 400),
    ).toBe("passphrase_required");

    const saved = await json<BackupScheduleStatus>(
      client.put("/api/admin/backup/schedule", on({ secrets: true, passphrase: PASSPHRASE })),
    );
    expect(saved.schedule).toEqual({
      enabled: true,
      folder: out,
      every: "daily",
      at: "02:30",
      keep: 3,
      secrets: true,
    });
    expect(saved.nextRun).not.toBeNull();
    const read = await client.get("/api/admin/backup/schedule");
    const text = await read.text();
    for (const word of ["recipient", "publicKey", "privateKey", PASSPHRASE]) {
      expect(text).not.toContain(word);
    }

    const again = await json<BackupScheduleStatus>(
      client.put("/api/admin/backup/schedule", on({ secrets: true, keep: 4 })),
    );
    expect(again.schedule).toMatchObject({ secrets: true, keep: 4 });
  });

  it("refuses a folder that is not there, a relative one and a count out of range", async () => {
    const client = await admin();
    expect(
      await code(
        client.put("/api/admin/backup/schedule", on({ folder: path.join(out, "missing") })),
        400,
      ),
    ).toBe("folder_not_found");
    expect(
      await code(client.put("/api/admin/backup/schedule", on({ folder: "backups" })), 400),
    ).toBe("folder_not_absolute");
    expect((await client.put("/api/admin/backup/schedule", on({ keep: 0 }))).status).toBe(400);
    expect((await client.put("/api/admin/backup/schedule", on({ at: "25:00" }))).status).toBe(400);
    await expect(fs.access(path.join(out, "missing"))).rejects.toThrow();
    expect(
      (await json<BackupScheduleStatus>(client.get("/api/admin/backup/schedule"))).schedule
        .enabled,
    ).toBe(false);
  });

  it("refuses the Agent's token every write, and a member everything", async () => {
    const agentShell = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect(await code(agentShell.put("/api/admin/backup/schedule", on()), 403)).toBe(
      "human_required",
    );
    expect(
      await code(agentShell.post("/api/admin/backup/schedule/suggestion/dismiss", {}), 403),
    ).toBe("human_required");

    const member = apiClient(t.app, (await provisionUser(t.app, "mia")).cookie);
    expect(await code(member.get("/api/admin/backup/schedule"), 403)).toBe("admin_required");
    expect(await code(member.put("/api/admin/backup/schedule", on()), 403)).toBe(
      "admin_required",
    );
  });
});
