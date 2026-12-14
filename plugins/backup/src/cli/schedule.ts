/**
 * `penguin backup schedule` — automatic backups, a thin client over the server's
 * `/api/admin/backup/schedule` (Settings › Server › Backup & move's section of the same name):
 *
 *   penguin backup schedule status
 *   penguin backup schedule set --folder <dir> --every daily|weekly [--at HH:MM] [--keep N]
 *                               [--secrets] [--passphrase-file <file>]
 *   penguin backup schedule off
 *
 * Unlike `penguin backup` it goes through the server: the schedule is the server's setting, and
 * the server runs the backups. `set` saves the whole schedule and turns it on: `--at` and `--keep`
 * default to what is saved (12:00 and 7 before anything is), and without `--secrets` the backups
 * carry no secrets. `--secrets` asks for a passphrase as `penguin backup --secrets` does, and the
 * server makes a new key pair from it; the passphrase is not stored, and restoring one of these
 * backups asks for it. `off` keeps the settings for the next `set` or the page.
 *
 * The writes take a person's sign-in (`human_required` for the local API token an Agent's shell
 * holds); every one takes an admin. Each takes `--json` (the status) and `--server`. An error is
 * one line on stderr, `error: <code>: <message>`, with exit code 1.
 */
import path from "node:path";
import type { Command } from "commander";
import { ApiError, ServerClient, resolveConnection } from "@prismshadow/penguin-library-cli";
import type { BackupScheduleRequest, BackupScheduleStatus } from "../types.js";
import type { BackupMessages } from "./backup.messages.js";
import { formatSize } from "./format-size.js";
import { BackupUsageError, passphraseFor } from "./passphrase.js";

const BASE = "/api/admin/backup/schedule";

interface CommonOpts {
  json?: boolean;
  server?: string;
}

interface SetOpts extends CommonOpts {
  folder?: string;
  every?: string;
  at?: string;
  keep?: string;
  secrets?: boolean;
  passphraseFile?: string;
}

function describeError(err: unknown, t: BackupMessages): { code: string; message: string } {
  const s = t.backup.schedule;
  if (err instanceof BackupUsageError) return { code: err.code, message: err.message };
  if (err instanceof ApiError) {
    if (err.code === "human_required") return { code: err.code, message: s.humanRequired };
    // A server without the backup module answers the routes' prefix with the platform's 404.
    if (err.status === 404 && err.code === "not_found") {
      return { code: "schedule_unavailable", message: s.unavailable };
    }
    return {
      code: err.code,
      message: err.status !== 401 && err.detail !== "" ? err.detail : err.message,
    };
  }
  return { code: "request_failed", message: err instanceof Error ? err.message : String(err) };
}

function action<A extends unknown[]>(
  t: BackupMessages,
  run: (...args: A) => Promise<void>,
): (...args: A) => Promise<void> {
  return async (...args) => {
    try {
      await run(...args);
    } catch (err) {
      const { code, message } = describeError(err, t);
      process.stderr.write(`${t.backup.error(code, message.replace(/\s+/g, " ").trim())}\n`);
      process.exitCode = 1;
    }
  };
}

async function connect(opts: CommonOpts, t: BackupMessages): Promise<ServerClient> {
  return new ServerClient(await resolveConnection({ server: opts.server }, t), t);
}

const when = (iso: string) => new Date(iso).toLocaleString();

/** The status as a person reads it, one fact a line. */
export function renderSchedule(status: BackupScheduleStatus, t: BackupMessages): string {
  const s = t.backup.schedule;
  const { schedule } = status;
  const lines: string[] = [];
  if (!schedule.enabled) {
    lines.push(s.off);
  } else {
    lines.push(s.on(schedule.every, schedule.at, schedule.keep, schedule.secrets));
    lines.push(s.folder(schedule.folder));
  }
  if (status.lastSuccess !== null) {
    lines.push(
      s.lastSuccess(
        when(status.lastSuccess.at),
        status.lastSuccess.file ?? "",
        formatSize(status.lastSuccess.bytes ?? 0),
      ),
    );
  }
  if (status.lastRun?.outcome === "failed") {
    lines.push(s.lastFailed(status.failures, status.lastRun.error?.message ?? ""));
  }
  if (status.running) lines.push(s.running);
  else if (status.nextRun !== null) lines.push(s.next(when(status.nextRun)));
  return `${lines.join("\n")}\n`;
}

function parseKeep(raw: string | undefined, t: BackupMessages): number | undefined {
  if (raw === undefined) return undefined;
  const n = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new BackupUsageError("invalid_argument", t.backup.schedule.keepInvalid(raw));
  }
  return n;
}

function print(status: BackupScheduleStatus, opts: CommonOpts, t: BackupMessages): void {
  process.stdout.write(
    opts.json === true ? `${JSON.stringify(status)}\n` : renderSchedule(status, t),
  );
}

/** Fills in `penguin backup schedule status | set | off`, on the `schedule` node. */
export function registerScheduleCommand(schedule: Command, t: BackupMessages): void {
  const s = t.backup.schedule;
  const leaf = (cmd: Command): Command =>
    cmd.option("--json", t.common.json).option("--server <url>", t.common.server);

  schedule.description(s.desc);

  leaf(schedule.command("status").description(s.statusDesc)).action(
    action(t, async (_own: unknown, cmd: Command) => {
      const opts = cmd.optsWithGlobals<CommonOpts>();
      const client = await connect(opts, t);
      print(await client.request<BackupScheduleStatus>("GET", BASE), opts, t);
    }),
  );

  leaf(
    schedule
      .command("set")
      .description(s.setDesc)
      .requiredOption("--folder <dir>", s.folderOpt)
      .requiredOption("--every <daily|weekly>", s.everyOpt)
      .option("--at <HH:MM>", s.atOpt)
      .option("--keep <n>", s.keepOpt)
      .option("--secrets", s.secretsOpt)
      .option("--passphrase-file <file>", t.backup.passphraseFile),
  ).action(
    action(t, async (_own: unknown, cmd: Command) => {
      const opts = cmd.optsWithGlobals<SetOpts>();
      const every = opts.every;
      if (every !== "daily" && every !== "weekly") {
        throw new BackupUsageError("invalid_argument", s.everyInvalid(String(every)));
      }
      if (opts.at !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(opts.at)) {
        throw new BackupUsageError("invalid_argument", s.atInvalid(opts.at));
      }
      const keep = parseKeep(opts.keep, t);
      const folder = opts.folder ?? "";
      const client = await connect(opts, t);
      const current = await client.request<BackupScheduleStatus>("GET", BASE);
      // A passphrase file asks for the secrets as plainly as --secrets does.
      const secrets = opts.secrets === true || opts.passphraseFile !== undefined;
      const passphrase = secrets ? await passphraseFor(opts.passphraseFile, t) : undefined;
      const body: BackupScheduleRequest = {
        enabled: true,
        folder: path.isAbsolute(folder) ? folder : path.resolve(folder),
        every,
        at: opts.at ?? current.schedule.at,
        keep: keep ?? current.schedule.keep,
        secrets,
        ...(passphrase !== undefined ? { passphrase } : {}),
      };
      print(await client.request<BackupScheduleStatus>("PUT", BASE, body), opts, t);
    }),
  );

  leaf(schedule.command("off").description(s.offDesc)).action(
    action(t, async (_own: unknown, cmd: Command) => {
      const opts = cmd.optsWithGlobals<CommonOpts>();
      const client = await connect(opts, t);
      const { schedule: saved } = await client.request<BackupScheduleStatus>("GET", BASE);
      const body: BackupScheduleRequest = { ...saved, enabled: false };
      print(await client.request<BackupScheduleStatus>("PUT", BASE, body), opts, t);
    }),
  );
}
