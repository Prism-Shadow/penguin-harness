/**
 * `penguin backup schedule` against a stand-in server on a loopback port, through the program as
 * the CLI host builds it (options read where they stand):
 *
 * - `status` prints whether automatic backups are on, the folder, the last backup and the next.
 * - `set` saves the whole schedule, on, with `--at` and `--keep` defaulting to what is saved;
 *   `--secrets` sends the passphrase from PENGUIN_BACKUP_PASSPHRASE, and without it none is sent
 *   and the secrets are off.
 * - `off` saves the settings as they are, off.
 * - A frequency that is neither daily nor weekly fails before any request.
 * - Given a change the server refuses for want of a person's sign-in, it says what to do and
 *   exits 1.
 */
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { registerBackupCommand } from "../src/cli/backup.js";
import { backupEn, type BackupMessages } from "../src/cli/backup.messages.js";
import { restoreEn } from "../src/cli/restore.messages.js";
import type { BackupScheduleStatus } from "../src/types.js";

/** A stand-in for the CLI host's bundle: only what the backup command reads of it. */
const messages: BackupMessages = {
  language: "en",
  common: { json: "json", server: "server" },
  client: new Proxy({} as BackupMessages["client"], {
    get: (_target, key) => () => `client: ${String(key)}`,
  }),
  ...backupEn,
  ...restoreEn,
};

const SAVED: BackupScheduleStatus = {
  schedule: {
    enabled: true,
    folder: "/srv/backups",
    every: "daily",
    at: "03:30",
    keep: 5,
    secrets: true,
  },
  lastRun: {
    at: "2026-12-13T03:30:00.000Z",
    outcome: "done",
    file: "/srv/backups/PenguinHarness-backup-2026-12-13-0330.tar.gz",
    bytes: 3 * 1024 ** 2,
  },
  lastSuccess: {
    at: "2026-12-13T03:30:00.000Z",
    outcome: "done",
    file: "/srv/backups/PenguinHarness-backup-2026-12-13-0330.tar.gz",
    bytes: 3 * 1024 ** 2,
  },
  failures: 0,
  nextRun: "2026-12-14T03:30:00.000Z",
  running: false,
  suggest: false,
};

interface Sent {
  method: string;
  url: string;
  body: unknown;
}

let server: http.Server;
let base: string;
let sent: Sent[];
let home: string;
let prevHome: string | undefined;
let prevPassphrase: string | undefined;
/** The answer to a save; a function of the request body. */
let saving: (body: Record<string, unknown>) => { status: number; body: unknown };

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  prevPassphrase = process.env.PENGUIN_BACKUP_PASSPHRASE;
  delete process.env.PENGUIN_BACKUP_PASSPHRASE;
  home = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-schedule-cli-"));
  process.env.PENGUIN_HOME = home;
  sent = [];
  saving = (body) => ({
    status: 200,
    body: {
      ...SAVED,
      schedule: {
        enabled: body.enabled,
        folder: body.folder,
        every: body.every,
        at: body.at,
        keep: body.keep,
        secrets: body.secrets,
      },
    },
  });
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      const body: unknown = raw === "" ? undefined : JSON.parse(raw);
      sent.push({ method: req.method ?? "", url: req.url ?? "", body });
      const answer = (status: number, value: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (req.url === "/api/admin/backup/schedule" && req.method === "GET") {
        return answer(200, SAVED);
      }
      if (req.url === "/api/admin/backup/schedule" && req.method === "PUT") {
        const { status, body: value } = saving(body as Record<string, unknown>);
        return answer(status, value);
      }
      answer(404, { error: { code: "not_found", message: "Not found." } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  if (prevPassphrase === undefined) delete process.env.PENGUIN_BACKUP_PASSPHRASE;
  else process.env.PENGUIN_BACKUP_PASSPHRASE = prevPassphrase;
  await fs.rm(home, { recursive: true, force: true });
});

/** Runs `penguin backup schedule …`, capturing stdout, stderr and the exit code. */
async function run(args: string[]): Promise<{ out: string; err: string; code: number }> {
  // As the CLI host builds its program: an option belongs to the command it follows.
  const program = new Command().exitOverride().enablePositionalOptions();
  registerBackupCommand(program.command("backup"), messages);
  const out: string[] = [];
  const err: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err.push(String(chunk));
    return true;
  });
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", "penguin", "backup", "schedule", ...args, "--server", base]);
    return { out: out.join(""), err: err.join(""), code: Number(process.exitCode ?? 0) };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    process.exitCode = prevExitCode;
  }
}

const saves = () => sent.filter((r) => r.method === "PUT").map((r) => r.body);

describe("penguin backup schedule", () => {
  it("prints the schedule, the last backup and the next", async () => {
    const { out, err, code } = await run(["status"]);
    expect(code, err).toBe(0);
    const s = backupEn.backup.schedule;
    expect(out).toContain(s.on("daily", "03:30", 5, true));
    expect(out).toContain(s.folder("/srv/backups"));
    expect(out).toContain("PenguinHarness-backup-2026-12-13-0330.tar.gz (3 MB)");
    expect(out).toContain(s.next(new Date(SAVED.nextRun!).toLocaleString()));
    expect(saves()).toEqual([]);
  });

  it("saves the whole schedule, on, keeping the saved time and count when not given", async () => {
    const { err, code } = await run(["set", "--folder", "/mnt/drive", "--every", "weekly"]);
    expect(code, err).toBe(0);
    expect(saves()).toEqual([
      {
        enabled: true,
        folder: "/mnt/drive",
        every: "weekly",
        at: "03:30",
        keep: 5,
        secrets: false,
      },
    ]);
  });

  it("sends the passphrase with --secrets", async () => {
    process.env.PENGUIN_BACKUP_PASSPHRASE = "correct horse";
    const { out, err, code } = await run([
      "set",
      "--folder",
      "/mnt/drive",
      "--every",
      "daily",
      "--at",
      "22:15",
      "--keep",
      "12",
      "--secrets",
    ]);
    expect(code, err).toBe(0);
    expect(saves()).toEqual([
      {
        enabled: true,
        folder: "/mnt/drive",
        every: "daily",
        at: "22:15",
        keep: 12,
        secrets: true,
        passphrase: "correct horse",
      },
    ]);
    expect(out).toContain(backupEn.backup.schedule.on("daily", "22:15", 12, true));
  });

  it("turns them off with the settings as they are", async () => {
    const { err, code } = await run(["off"]);
    expect(code, err).toBe(0);
    expect(saves()).toEqual([{ ...SAVED.schedule, enabled: false }]);
  });

  it("refuses a frequency it does not know before asking the server", async () => {
    const { err, code } = await run(["set", "--folder", "/mnt/drive", "--every", "hourly"]);
    expect(code).toBe(1);
    expect(err).toContain("error: invalid_argument:");
    expect(sent).toEqual([]);
  });

  it("says what a person does when the server wants their sign-in", async () => {
    saving = () => ({
      status: 403,
      body: { error: { code: "human_required", message: "This takes a person's sign-in." } },
    });
    const { err, code } = await run(["off"]);
    expect(code).toBe(1);
    expect(err).toContain("error: human_required:");
    expect(err).toContain("penguin auth login");
  });
});
