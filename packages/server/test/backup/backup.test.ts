/**
 * Settings › Server › Backup & move's routes (`/api/admin/backup*`), which the backup plugin's
 * server module contributes. The App boots with the plugin loaded from its sources (./plugin.ts).
 *
 * - Given an admin opening the dialog, the measurement names the parts with their sizes, the
 *   counts and the secrets by kind, and proposes a folder.
 * - Given a backup started into a folder, it runs as one job — a second start while it runs is
 *   409 `backup_running` — and ends with a `.tar.gz` in that folder, which the status names and a
 *   browser downloads whole. The folder is remembered and proposed next time.
 * - Given a passphrase, the job says it carries the secrets.
 * - Given nothing running, a cancel is 404 `no_backup_running`.
 * - Given the local API token an Agent's shell holds, every write and the download are 403
 *   `human_required`; given a member, every route is 403 `admin_required`.
 * - Showing a file is the desktop app's window's: a browser's session is told so (403
 *   `desktop_shell_only`); the window shows the backup's file, and refuses a folder name that is
 *   not one a restore moved aside.
 * - Given a malformed request, the answer is a 400.
 * - Given an install that holds no conversation, the status offers the desktop app's first-run
 *   notice; once an admin dismisses it, the server keeps that for every admin (the Agent's token
 *   cannot), and an install that holds a conversation is no longer fresh.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BackupJob, BackupMeasureResponse, BackupStatus } from "./plugin.js";
import {
  apiClient,
  createTestApp,
  desktopLoginCookie,
  loginAdmin,
  provisionUser,
  tokenClient,
} from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { backupPlugin } from "./plugin.js";

describe("Backup & move", () => {
  let t: TestApp;
  let out: string;
  const opened: string[] = [];

  beforeEach(async () => {
    opened.length = 0;
    t = await createTestApp({
      plugins: backupPlugin(),
      reveal: async (filePath) => {
        opened.push(filePath);
      },
    });
    out = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-out-"));
  });
  afterEach(async () => {
    await t.cleanup();
    await fs.rm(out, { recursive: true, force: true });
  });

  type Client = ReturnType<typeof apiClient>;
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

  /** The job once it has ended. */
  async function ended(client: Client): Promise<BackupJob> {
    for (let i = 0; i < 400; i++) {
      const job = (await json<BackupStatus>(client.get("/api/admin/backup"))).job;
      if (job !== null && job.state !== "running") return job;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("the backup did not end");
  }

  it("measures what a backup would hold and proposes a folder", async () => {
    const client = await admin();
    const m = await json<BackupMeasureResponse>(client.get("/api/admin/backup/measure"));
    expect(m.job).toBeNull();
    expect(path.isAbsolute(m.folder)).toBe(true);
    expect(m.counts.projects).toBeGreaterThanOrEqual(1);
    expect(m.parts.settings).toBeGreaterThan(0);
    expect(Object.keys(m.secrets).sort()).toEqual(
      ["bots", "modelKeys", "modelSignIns", "pluginSettings", "sshPasswords", "vaults"].sort(),
    );
  });

  it("runs one backup at a time, writes the file, offers it for download and remembers the folder", async () => {
    const client = await admin();
    const body = { folder: out, includeWorkspaces: [], includeLogs: false };
    const [a, b] = await Promise.all([
      client.post("/api/admin/backup", body),
      client.post("/api/admin/backup", body),
    ]);
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    const refused = a.status === 409 ? a : b;
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "backup_running",
    );

    const job = await ended(client);
    expect(job.state, JSON.stringify(job.error)).toBe("done");
    expect(job.secrets).toBe(false);
    expect(path.dirname(job.file!)).toBe(out);
    expect(job.file!.endsWith(".tar.gz")).toBe(true);
    const size = (await fs.stat(job.file!)).size;
    expect(job.bytes).toBe(size);

    const download = await client.get("/api/admin/backup/download");
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain(path.basename(job.file!));
    expect((await download.arrayBuffer()).byteLength).toBe(size);

    expect((await json<BackupStatus>(client.get("/api/admin/backup"))).folder).toBe(out);
  });

  it("carries the secrets when given a passphrase", async () => {
    const client = await admin();
    await json(
      client.post("/api/admin/backup", {
        folder: out,
        passphrase: "correct horse",
        includeWorkspaces: [],
        includeLogs: true,
      }),
      202,
    );
    const job = await ended(client);
    expect(job.state, JSON.stringify(job.error)).toBe("done");
    expect(job.secrets).toBe(true);
  });

  it("answers a cancel with nothing running with no_backup_running", async () => {
    const client = await admin();
    expect(await code(client.delete("/api/admin/backup/current"), 404)).toBe("no_backup_running");
  });

  it("refuses the Agent's token every write and the download, and a member everything", async () => {
    const agentShell = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const body = { folder: out, includeWorkspaces: [], includeLogs: false };
    expect(await code(agentShell.post("/api/admin/backup", body), 403)).toBe("human_required");
    expect(await code(agentShell.delete("/api/admin/backup/current"), 403)).toBe("human_required");
    expect(await code(agentShell.get("/api/admin/backup/download"), 403)).toBe("human_required");
    expect(await fs.readdir(out)).toEqual([]);

    const member = apiClient(t.app, (await provisionUser(t.app, "mia")).cookie);
    expect(await code(member.get("/api/admin/backup"), 403)).toBe("admin_required");
    expect(await code(member.get("/api/admin/backup/measure"), 403)).toBe("admin_required");
    expect(await code(member.post("/api/admin/backup", body), 403)).toBe("admin_required");
  });

  it("shows files from the desktop app's window alone, and only a backup or a moved-aside root", async () => {
    const browser = await admin();
    const window = apiClient(t.app, desktopLoginCookie(t));
    expect(await code(browser.post("/api/admin/backup/reveal", { target: "backup" }), 403)).toBe(
      "desktop_shell_only",
    );
    expect(await code(window.post("/api/admin/backup/reveal", { target: "backup" }), 404)).toBe(
      "not_found",
    );

    await json(
      window.post("/api/admin/backup", { folder: out, includeWorkspaces: [], includeLogs: false }),
      202,
    );
    const job = await ended(window);
    expect((await window.post("/api/admin/backup/reveal", { target: "backup" })).status).toBe(204);
    expect(opened).toEqual([job.file]);

    const outside = await window.post("/api/admin/backup/reveal", {
      target: "aside",
      name: "../etc",
    });
    expect(outside.status).toBe(400);
    expect(opened).toHaveLength(1);
  });

  it("answers a malformed start with a 400", async () => {
    const client = await admin();
    expect(
      await code(
        client.post("/api/admin/backup", { folder: "relative/dir", includeWorkspaces: [] }),
        400,
      ),
    ).toBe("folder_not_absolute");
    expect(
      (
        await client.post("/api/admin/backup", {
          folder: out,
          includeWorkspaces: ["not/absolute"],
          includeLogs: false,
        })
      ).status,
    ).toBe(400);
  });

  it("offers the first-run notice on a fresh install until an admin dismisses it, for every admin", async () => {
    const first = await admin();
    const before = await json<BackupStatus>(first.get("/api/admin/backup"));
    expect(before).toMatchObject({ fresh: true, firstRunDismissed: false });

    const agentShell = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect(await code(agentShell.post("/api/admin/backup/first-run/dismiss", {}), 403)).toBe(
      "human_required",
    );
    expect((await json<BackupStatus>(first.get("/api/admin/backup"))).firstRunDismissed).toBe(
      false,
    );

    const dismissed = await json<BackupStatus>(
      first.post("/api/admin/backup/first-run/dismiss", {}),
    );
    expect(dismissed.firstRunDismissed).toBe(true);
    const second = await admin();
    expect((await json<BackupStatus>(second.get("/api/admin/backup"))).firstRunDismissed).toBe(
      true,
    );

    const traces = path.join(t.root, "projects", "default_project", "agents", "a1", "traces");
    await fs.mkdir(traces, { recursive: true });
    await fs.writeFile(path.join(traces, "a-conversation.jsonl"), "{}\n");
    expect((await json<BackupStatus>(first.get("/api/admin/backup"))).fresh).toBe(false);
  });
});
