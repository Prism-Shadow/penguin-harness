/**
 * `penguin backup` — backs up the whole data root into one file (PRFC-0049), reading it directly:
 * no server is asked, so it works whether one runs or not, and what authorizes it is access to the
 * data root's files (the model of `api-token` and `penguin server reset-admin-password`). A server
 * that runs meanwhile goes on writing; the backup holds each file as it was when read, and web.db
 * as one transaction saw it.
 *
 *   penguin backup [--out <folder or file>] [--secrets] [--passphrase-file <file>]
 *                  [--include-workspace <path>]… [--include-logs] [--root <data root>]
 *   penguin backup verify <file>
 *   penguin backup restore <file> …   (restore.ts)
 *
 * The passphrase of `--secrets` comes from `--passphrase-file`, PENGUIN_BACKUP_PASSPHRASE, or a
 * prompt that does not echo (asked twice); never from an argument, which other users of the
 * computer could read. Without `--secrets` the secrets are left out and the command says how
 * many. An error is one line on stderr, `error: <code>: <message>`, with exit code 1.
 * Docs: /docs/cli § "penguin backup".
 */
import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import type { CliShellStep } from "@prismshadow/penguin-core/cli";
import { APP_VERSION } from "../app-version.js";
import { BackupFormatError, verifyBackup } from "../format/index.js";
import { promptPassword } from "@prismshadow/penguin-library-auth/cli";
import { terminalInput } from "@prismshadow/penguin-library-cli/console-input";
import { resolveRootOption } from "@prismshadow/penguin-library-cli/root-option";
import { readInstallId } from "@prismshadow/penguin-library-setting/install-id";
import {
  BackupError,
  measureBackup,
  measureOutsideWorkspaces,
  pluginSecretFieldsFromPrefix,
  rootLayout,
  writeBackup,
  type BackupProgress,
} from "../archive/index.js";
import { formatSize } from "./format-size.js";
import { registerRestoreCommand } from "./restore.js";
import type { BackupMessages } from "./backup.messages.js";

interface BackupOpts {
  out?: string;
  secrets?: boolean;
  passphraseFile?: string;
  includeWorkspace: string[];
  includeLogs?: boolean;
  root?: string;
}

/** A problem with what was typed, reported like any other error. */
class BackupUsageError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function ask(prompt: string): Promise<string> {
  const input = terminalInput();
  try {
    return await promptPassword(prompt, input.stream);
  } finally {
    input.release();
  }
}

/** The passphrase `--secrets` encrypts under: from the file, the environment, or asked twice. */
async function passphraseFor(opts: BackupOpts, t: BackupMessages): Promise<string> {
  let value: string | undefined;
  if (opts.passphraseFile !== undefined) {
    value = fs.readFileSync(opts.passphraseFile, "utf8").replace(/\r?\n$/, "");
  } else if ((process.env.PENGUIN_BACKUP_PASSPHRASE ?? "") !== "") {
    value = process.env.PENGUIN_BACKUP_PASSPHRASE;
  } else {
    if (process.stdin.isTTY !== true) {
      throw new BackupUsageError("passphrase_required", t.backup.passphraseNeeded);
    }
    const first = await ask(t.backup.passphrasePrompt);
    if (first === "") throw new BackupUsageError("passphrase_required", t.backup.passphraseEmpty);
    const again = await ask(t.backup.passphraseAgain);
    if (again !== first)
      throw new BackupUsageError("passphrase_mismatch", t.backup.passphraseMismatch);
    return first;
  }
  if (value === undefined || value === "") {
    throw new BackupUsageError("passphrase_required", t.backup.passphraseEmpty);
  }
  return value;
}

function dbPathOf(root: string): string {
  const env = process.env.PENGUIN_WEB_DB;
  return env !== undefined && env !== "" ? path.resolve(env) : path.join(root, "web.db");
}

async function runBackup(opts: BackupOpts, t: BackupMessages): Promise<void> {
  const root = resolveRootOption(opts.root);
  if (!fs.existsSync(root)) {
    throw new BackupUsageError("no_data_root", root);
  }
  const layout = rootLayout(root);
  const dbPath = dbPathOf(root);
  const pluginSecretFields = pluginSecretFieldsFromPrefix(layout.pluginsDir());
  const include = opts.includeWorkspace.map((p) => path.resolve(p));
  const measure = await measureBackup(layout, dbPath, {
    includeLogs: opts.includeLogs === true,
    pluginSecretFields,
  });
  const lines = [
    t.backup.measured(
      measure.projects,
      measure.agents,
      measure.sessions,
      formatSize(measure.estimatedBytes),
    ),
  ];
  const outside = await measureOutsideWorkspaces(measure.workspaces);
  if (outside.length > 0) {
    lines.push(t.backup.outsideHead);
    for (const w of outside) {
      lines.push(
        t.backup.outsideLine(
          w.path,
          w.bytes === null ? null : formatSize(w.bytes),
          include.includes(w.path),
        ),
      );
    }
    lines.push(t.backup.outsideHint);
  }
  // A passphrase file asks for the secrets as plainly as --secrets does.
  const withSecrets = opts.secrets === true || opts.passphraseFile !== undefined;
  if (!withSecrets) lines.push(t.backup.noSecrets(measure.secretPlaces.length));
  process.stdout.write(`${lines.join("\n")}\n`);

  const passphrase = withSecrets ? await passphraseFor(opts, t) : undefined;
  let last = "";
  const onProgress = (p: BackupProgress) => {
    if (process.stderr.isTTY !== true) return;
    const percent =
      p.estimatedBytes > 0 ? Math.min(99, Math.floor((p.bytesRead / p.estimatedBytes) * 100)) : 0;
    const line = t.backup.progress(percent, formatSize(p.bytesRead), formatSize(p.estimatedBytes));
    if (line === last) return;
    last = line;
    process.stderr.write(`\r\x1b[2K${line}`);
  };
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  try {
    const result = await writeBackup({
      layout,
      dbPath,
      out: opts.out ?? process.cwd(),
      ...(passphrase !== undefined ? { passphrase } : {}),
      includeWorkspaces: include,
      includeLogs: opts.includeLogs === true,
      pluginSecretFields,
      appVersion: APP_VERSION,
      installId: readInstallId(root),
      signal: controller.signal,
      onProgress,
    });
    if (process.stderr.isTTY === true) process.stderr.write("\r\x1b[2K");
    const out = [
      t.backup.done(result.file, formatSize(result.bytes), Math.round(result.ms / 1000)),
    ];
    if (result.skipped.length > 0) out.push(t.backup.skipped(result.skipped));
    process.stdout.write(`${out.join("\n")}\n`);
  } finally {
    process.off("SIGINT", stop);
    if (process.stderr.isTTY === true && last !== "") process.stderr.write("\r\x1b[2K");
  }
}

async function runVerify(file: string, t: BackupMessages): Promise<void> {
  const result = await verifyBackup(file);
  const m = result.manifest;
  process.stdout.write(
    `${t.backup.verifySummary(new Date(m.createdAt).toLocaleString(), m.source.os, m.app.version, m.contents.secrets === "encrypted")}\n`,
  );
  if (result.problems.length > 0) {
    throw new BackupUsageError("damaged", t.backup.verifyProblems(result.problems));
  }
  process.stdout.write(`${t.backup.verifyOk(file, result.files, formatSize(result.bytes))}\n`);
}

function report(err: unknown, t: BackupMessages): void {
  const code =
    err instanceof BackupError || err instanceof BackupUsageError
      ? err.code
      : err instanceof BackupFormatError
        ? "not_a_backup"
        : "backup_failed";
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${t.backup.error(code, message)}\n`);
  process.exitCode = 1;
}

/**
 * Fills in `penguin backup`, `penguin backup verify` and `penguin backup restore` (restore.ts), on
 * the node the host located; `step` when the CLI runs it as the desktop shell's step, where only
 * `restore` is left runnable.
 */
export function registerBackupCommand(
  backup: Command,
  t: BackupMessages,
  step?: CliShellStep,
): void {
  backup
    .description(t.backup.desc)
    .option("--out <path>", t.backup.out)
    .option("--secrets", t.backup.secrets)
    .option("--passphrase-file <file>", t.backup.passphraseFile)
    .option(
      "--include-workspace <path>",
      t.backup.includeWorkspace,
      (v: string, all: string[]) => [...all, v],
      [],
    )
    .option("--include-logs", t.backup.includeLogs)
    .option("--root <dir>", t.backup.root)
    .action(async (opts: BackupOpts) => {
      try {
        await runBackup(opts, t);
      } catch (err) {
        report(err, t);
      }
    });
  backup
    .command("verify")
    .description(t.backup.verifyDesc)
    .argument("<file>", t.backup.file)
    .action(async (file: string) => {
      try {
        await runVerify(file, t);
      } catch (err) {
        report(err, t);
      }
    });
  registerRestoreCommand(backup.command("restore").description(t.backupRestore.desc), t, step);
}
