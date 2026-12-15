/**
 * The restore's routes on Settings › Server › Backup & move (`/api/admin/backup/restore*`), which
 * the backup plugin's server module contributes: what the last restore reported, what the server
 * still holds at boot, and the data roots a restore moved aside. The App boots with the plugin
 * loaded from its sources (./plugin.ts).
 *
 * - Given a data root that was never restored, the page reads nothing.
 * - Given a report, a start hold and a data root moved aside, the page reads all three; the
 *   folder's size arrives on a later read, measured in the background.
 * - Given schedules and messaging held since the server booted, enabling messaging leaves
 *   schedules held and unstarted; enabling with an empty body releases the rest, and both
 *   schedulers start at once, without a restart.
 * - Dismissing the report marks the file and keeps it; with no report it is not found.
 * - A folder moved aside is removed by its name only, and only one a restore made.
 * - Only an admin reads or changes any of it, and every change takes a person's sign-in: the
 *   local API token every Agent's shell holds is refused with `human_required`, and changes
 *   nothing.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { START_HOLDS_KEY, startHoldsValue } from "@prismshadow/penguin-library-setting/start-holds";
import {
  readRestoreReport,
  writeRestoreReport,
  type RestoreReport,
} from "../../../../plugins/backup/src/restore/report.js";
import type { AdminRestoreResponse } from "./plugin.js";
import { backupPlugin } from "./plugin.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  provisionUser,
  restartTestApp,
  tokenClient,
} from "../helpers.js";
import type { TestApp } from "../helpers.js";

const SINCE = "2026-12-14T09:30:00.000Z";
const BASE = "/api/admin/backup/restore";

function report(): RestoreReport {
  return {
    restoredAt: SINCE,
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

type Client = ReturnType<typeof apiClient>;

async function read(client: Client): Promise<AdminRestoreResponse> {
  const res = await client.get(BASE);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as AdminRestoreResponse;
}

const codeOf = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe("Settings › Backup & move: the restore's routes", () => {
  let t: TestApp;
  let admin: Client;
  let aside: string;
  const asideName = () => path.basename(aside);

  beforeAll(async () => {
    t = await createTestApp({ plugins: backupPlugin() });
    aside = `${t.root}.before-restore-20261214-093000`;
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterEach(async () => {
    await fs.rm(path.join(t.root, "restore-report.json"), { force: true });
    await fs.rm(aside, { recursive: true, force: true });
    t.deps.serverSettingsRepo.set(START_HOLDS_KEY, startHoldsValue({ since: SINCE, parts: [] }));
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

  it("shows nothing for a data root that was never restored", async () => {
    expect(await read(admin)).toEqual({ report: null, held: null, aside: [] });
  });

  it("shows the report, what is held, and the data root moved aside with its size once measured", async () => {
    await writeRestoreReport(t.root, report());
    t.deps.serverSettingsRepo.set(
      START_HOLDS_KEY,
      startHoldsValue({ since: SINCE, parts: ["schedules"] }),
    );
    await movedAside();

    const first = await read(admin);
    expect(first.report).toEqual(report());
    expect(first.held).toEqual({ since: SINCE, parts: ["schedules"] });
    expect(first.aside).toEqual([
      { name: asideName(), path: aside, bytes: null, modifiedAt: expect.any(String) as unknown },
    ]);

    // Measured in the background: a later read has the figure.
    let bytes: number | null = null;
    for (let i = 0; i < 250 && bytes === null; i++) {
      bytes = (await read(admin)).aside[0]!.bytes;
      if (bytes === null) await new Promise((r) => setTimeout(r, 20));
    }
    expect(bytes).toBe(4000);
  });

  it("dismissing the report marks the file and keeps it", async () => {
    await writeRestoreReport(t.root, report());
    const res = await admin.post(`${BASE}/report/dismiss`);
    expect(res.status).toBe(200);
    const answered = (await res.json()) as AdminRestoreResponse;
    expect(answered.report?.dismissedAt).toEqual(expect.any(String));
    expect(await readRestoreReport(t.root)).toEqual({
      ...report(),
      dismissedAt: answered.report!.dismissedAt,
    });
  });

  it("dismissing when there is no report is not found", async () => {
    const res = await admin.post(`${BASE}/report/dismiss`);
    expect(res.status).toBe(404);
    expect(await codeOf(res)).toBe("restore_report_not_found");
  });

  it("removes a data root moved aside by its name, and nothing that is not one", async () => {
    await movedAside();
    // A name a restore never gives, even for a folder that is there.
    const other = `${t.root}.backup-copy`;
    await fs.mkdir(other, { recursive: true });
    try {
      const refused = await admin.delete(
        `${BASE}/aside/${encodeURIComponent(path.basename(other))}`,
      );
      expect(refused.status).toBe(400);
      expect(await fs.stat(other)).toBeTruthy();
      // The right shape of name, but no such folder.
      const missing = await admin.delete(
        `${BASE}/aside/${path.basename(t.root)}.before-restore-20200101-000000`,
      );
      expect(missing.status).toBe(404);

      const removed = await admin.delete(`${BASE}/aside/${asideName()}`);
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
      START_HOLDS_KEY,
      startHoldsValue({ since: SINCE, parts: ["schedules", "messaging"] }),
    );

    const member = apiClient(t.app, (await provisionUser(t.app, "restore_member")).cookie);
    const memberRead = await member.get(BASE);
    expect(memberRead.status).toBe(403);
    expect(await codeOf(memberRead)).toBe("admin_required");

    const token = tokenClient(t.app, t.deps.authService.localApiToken()!);
    expect((await token.get(BASE)).status).toBe(200);
    for (const res of [
      await token.post(`${BASE}/enable`, {}),
      await token.post(`${BASE}/report/dismiss`),
      await token.delete(`${BASE}/aside/${asideName()}`),
    ]) {
      expect(res.status).toBe(403);
      expect(await codeOf(res)).toBe("human_required");
    }
    // Nothing changed.
    expect((await read(admin)).held).toEqual({ since: SINCE, parts: ["schedules", "messaging"] });
    expect((await readRestoreReport(t.root))?.dismissedAt).toBeUndefined();
    expect(await fs.stat(aside)).toBeTruthy();
  });

  it("refuses an enable body that is not a JSON object of switches", async () => {
    for (const body of [[], { schedules: "yes" }]) {
      expect((await admin.post(`${BASE}/enable`, body)).status).toBe(400);
    }
  });
});

describe("Settings › Backup & move: enabling what a restore held at boot", () => {
  let t: TestApp;
  let admin: Client;
  /** Whether each scheduler's periodic pass is armed: what `start()` does first. */
  const ticking = () =>
    [t.deps.scheduler, t.deps.tree.api("CompanyModule", "OrgScheduler")].map(
      (s) => (s as { timer: unknown }).timer != null,
    );

  beforeAll(async () => {
    const first = await createTestApp({ plugins: backupPlugin(), durableDatabase: true });
    // The hold, as the restore writes it into web.db before the next start.
    first.deps.serverSettingsRepo.set(
      START_HOLDS_KEY,
      startHoldsValue({ since: SINCE, parts: ["schedules", "messaging"] }),
    );
    t = await restartTestApp(first, { plugins: backupPlugin() });
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterAll(async () => {
    await t?.deps.manager.shutdown();
    await t?.cleanup();
  });

  it("enables the parts a person names, and starts the schedulers once they are enabled", async () => {
    expect(ticking()).toEqual([false, false]);
    expect((await read(admin)).held).toEqual({ since: SINCE, parts: ["schedules", "messaging"] });

    const bots = await admin.post(`${BASE}/enable`, { messaging: true });
    expect(bots.status).toBe(200);
    expect(((await bots.json()) as AdminRestoreResponse).held).toEqual({
      since: SINCE,
      parts: ["schedules"],
    });
    expect(ticking()).toEqual([false, false]);

    const rest = await admin.post(`${BASE}/enable`);
    expect(rest.status).toBe(200);
    expect(((await rest.json()) as AdminRestoreResponse).held).toBeNull();
    expect(ticking()).toEqual([true, true]);
  });
});
