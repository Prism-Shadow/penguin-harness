/**
 * `penguin backup restore <file>` — restores a backup of a whole data root (PRFC-0049), replacing
 * the data root of this computer; what was there is moved aside, whole, and kept.
 *
 *   penguin backup restore <file> [--root <data root>] [--map <old>=<new>]…
 *                          [--passphrase-file <file> | --no-secrets] [--dry-run] [--yes]
 *
 * It reads the backup's summary first and prints it with the path mapping: each Workspace outside
 * the data root that the backup names, and where it goes here (suggested by home folder, changed
 * with `--map`, left out with `--map <old>=`). `--dry-run` stops there. Replacing a data root that
 * holds conversations asks first, unless `--yes`. The passphrase of the backup's secrets comes
 * from `--passphrase-file`, PENGUIN_BACKUP_PASSPHRASE, or a prompt that does not echo; it is never
 * a command-line argument, which other users of the computer could read. `--no-secrets` restores
 * without them.
 *
 * Refused while a server runs on the data root: quit PenguinHarness or stop the server first. It
 * needs no server and no plugin loader, so it works on a fresh data root and when the backup
 * module is turned off: the CLI compiles this command in. The restore itself is ../restore/ with
 * web.db's half (web-db-store.ts). Docs: /docs/cli § "penguin backup restore".
 *
 * It is also the desktop app's restore: the command declares itself a shell step (./index.ts), so
 * the desktop shell runs it for the page's restore steps — a dry run while its own server still
 * runs (the preview passes over that server), then the restore with the server stopped. Run so,
 * it writes JSON lines rather than the person's text, and reads the passphrase from what the
 * shell pipes in (restore-step.ts).
 */
import fs from "node:fs";
import { createInterface } from "node:readline";
import type { Command } from "commander";
import type { CliShellStep } from "@prismshadow/penguin-core/cli";
import { PromptInputEndedError, promptPassword } from "@prismshadow/penguin-library-auth/cli";
import { terminalInput } from "@prismshadow/penguin-library-cli/console-input";
import { resolveRootOption } from "@prismshadow/penguin-library-cli/root-option";
import { APP_VERSION } from "../app-version.js";
import {
  previewRestore,
  restoreDataRoot,
  RestoreError,
  type RestorePlan,
  type RestoreProgress,
  type RestoreReport,
} from "../restore/index.js";
import { webDbRestoreStore } from "../restore/web-db-store.js";
import type { BackupMessages } from "./backup.messages.js";
import { formatSize } from "./format-size.js";
import { RestoreStepWriter, pipedPassphrase, planView } from "./restore-step.js";

interface RestoreOpts {
  root?: string;
  map: string[];
  passphraseFile?: string;
  secrets: boolean;
  dryRun?: boolean;
  yes?: boolean;
}

/** `--map` values as old path → new path (null: left out). */
function parseMap(values: readonly string[], t: BackupMessages): Record<string, string | null> {
  const map: Record<string, string | null> = {};
  for (const value of values) {
    const at = value.indexOf("=");
    if (at <= 0) throw new RestoreUsageError(t.backupRestore.badMap(value));
    const to = value.slice(at + 1).trim();
    map[value.slice(0, at)] = to === "" ? null : to;
  }
  return map;
}

class RestoreUsageError extends Error {}

function confirmYes(prompt: string): Promise<boolean> {
  const input = terminalInput();
  const rl = createInterface({ input: input.stream, output: process.stderr });
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (value: boolean) => {
      if (done) return;
      done = true;
      rl.close();
      input.release();
      resolve(value);
    };
    rl.on("close", () => finish(false));
    rl.question(prompt, (answer) => finish(/^y(es)?$/i.test(answer.trim())));
  });
}

function printPlan(plan: RestorePlan, root: string, size: number, t: BackupMessages): void {
  const m = plan.manifest;
  const out: string[] = [
    t.backupRestore.summary({
      createdAt: new Date(m.createdAt).toLocaleString(),
      os: m.source.os,
      version: m.app.version,
      projects: m.counts.projects,
      agents: m.counts.agents,
      sessions: m.counts.sessions,
      size: formatSize(size),
      secrets: m.contents.secrets === "encrypted",
    }),
  ];
  if (plan.versionDiffers) out.push(t.backupRestore.versionDiffers(m.app.version, APP_VERSION));
  if (plan.workspaces.length > 0) {
    out.push(t.backupRestore.workspacesHead);
    for (const w of plan.workspaces)
      out.push(t.backupRestore.workspaceLine(w.from, w.suggested, w.packed));
  }
  if (plan.existing === "in_use") out.push(t.backupRestore.replaceInUse(root, plan.aside ?? ""));
  else if (plan.existing === "fresh")
    out.push(t.backupRestore.replaceFresh(root, plan.aside ?? ""));
  else out.push(t.backupRestore.intoEmpty(root));
  process.stdout.write(`${out.join("\n")}\n`);
}

function printReport(report: RestoreReport, root: string, t: BackupMessages): void {
  const out = [t.backupRestore.done(root)];
  out.push(
    t.backupRestore.restoredCounts(
      report.counts.projects,
      report.counts.agents,
      report.counts.sessions,
    ),
  );
  if (report.aside !== null) out.push(t.backupRestore.keptAside(report.aside));
  const todo: string[] = [];
  if (report.secrets === "skipped" && report.missingSecrets.length > 0) {
    todo.push(t.backupRestore.secretsSkipped(report.missingSecrets));
  }
  if (report.machines.length > 0) todo.push(t.backupRestore.machines(report.machines));
  const missing = report.workspaces.filter((w) => !w.found).map((w) => w.from);
  if (missing.length > 0) todo.push(t.backupRestore.workspacesMissing(missing));
  for (const e of report.external)
    if (e.keptInside) todo.push(t.backupRestore.externalKept(e.from, e.to));
  if (report.conflicts.length > 0) {
    todo.push(t.backupRestore.conflicts(report.conflicts.length, "restored-conflicts"));
  }
  if (report.links.length > 0) todo.push(t.backupRestore.links(report.links.length));
  if (report.plugins.reinstall) todo.push(t.backupRestore.pluginsReinstall);
  if (report.runningSessions.length > 0) {
    todo.push(t.backupRestore.runningSessions(report.runningSessions.length));
  }
  if (report.paused) todo.push(t.backupRestore.paused);
  todo.push(t.backupRestore.signInAgain);
  out.push(t.backupRestore.todoHead, ...todo);
  process.stdout.write(`${out.join("\n")}\n`);
}

/** The passphrase from the file or the environment; undefined when neither gives one. */
function givenPassphrase(opts: RestoreOpts): string | undefined {
  if (opts.passphraseFile !== undefined) {
    return fs.readFileSync(opts.passphraseFile, "utf8").replace(/\r?\n$/, "");
  }
  const env = process.env.PENGUIN_BACKUP_PASSPHRASE;
  return env !== undefined && env !== "" ? env : undefined;
}

/** The run as the desktop shell's step: JSON lines out, the passphrase piped in. */
async function runStep(
  file: string,
  opts: RestoreOpts,
  t: BackupMessages,
  step: CliShellStep,
  out: RestoreStepWriter,
): Promise<void> {
  const root = resolveRootOption(opts.root);
  const map = parseMap(opts.map, t);
  const store = webDbRestoreStore();
  const plan = await previewRestore({
    archive: file,
    root,
    store,
    appVersion: APP_VERSION,
    // The shell's own server, which it stops before the restore itself.
    ...(step.serverPid !== null ? { stopping: step.serverPid } : {}),
  });
  plan.workspaces = plan.workspaces.map((w) =>
    w.from in map ? { ...w, suggested: map[w.from] ?? null } : w,
  );
  if (opts.dryRun === true) {
    out.plan(planView(plan, { bytes: fs.statSync(file).size, root, appVersion: APP_VERSION }));
    return;
  }
  // The page asked before it ran this; a data root in use is replaced only with --yes all the same.
  if (plan.existing === "in_use" && opts.yes !== true) {
    throw new RestoreUsageError(t.backupRestore.needsYes);
  }
  const hasSecrets = plan.manifest.contents.secrets === "encrypted";
  const passphrase =
    hasSecrets && opts.secrets ? ((await pipedPassphrase()) ?? givenPassphrase(opts)) : undefined;
  const report = await restoreDataRoot({
    archive: file,
    root,
    store,
    appVersion: APP_VERSION,
    map,
    ...(passphrase !== undefined ? { passphrase } : {}),
    skipSecrets: hasSecrets && !opts.secrets,
    onProgress: out.progress,
  });
  out.report(report);
}

async function run(file: string, opts: RestoreOpts, t: BackupMessages): Promise<void> {
  const root = resolveRootOption(opts.root);
  const map = parseMap(opts.map, t);
  const store = webDbRestoreStore();
  const plan = await previewRestore({ archive: file, root, store, appVersion: APP_VERSION });
  // The mapping printed is the one the restore applies: the suggestion unless --map says otherwise.
  plan.workspaces = plan.workspaces.map((w) =>
    w.from in map ? { ...w, suggested: map[w.from] ?? null } : w,
  );
  printPlan(plan, root, fs.statSync(file).size, t);
  if (opts.dryRun === true) {
    process.stdout.write(`${t.backupRestore.dryRunDone}\n`);
    return;
  }
  if (plan.existing === "in_use" && opts.yes !== true) {
    if (process.stdin.isTTY !== true) {
      throw new RestoreUsageError(t.backupRestore.needsYes);
    }
    if (!(await confirmYes(t.backupRestore.confirm))) {
      process.stdout.write(`${t.backupRestore.cancelled}\n`);
      return;
    }
  }
  const hasSecrets = plan.manifest.contents.secrets === "encrypted";
  let passphrase = hasSecrets && opts.secrets ? givenPassphrase(opts) : undefined;
  const interactive = passphrase === undefined && hasSecrets && opts.secrets;
  let lastLine = "";
  const onProgress = (p: RestoreProgress) => {
    const percent =
      p.bytesRead !== undefined && p.totalBytes !== undefined && p.totalBytes > 0
        ? Math.floor((p.bytesRead / p.totalBytes) * 100)
        : null;
    const line = t.backupRestore.progress(t.backupRestore.steps[p.step], percent);
    if (line === lastLine) return;
    lastLine = line;
    if (process.stderr.isTTY) process.stderr.write(`\r\x1b[2K${line}`);
  };
  for (let attempt = 1; ; attempt += 1) {
    if (interactive && passphrase === undefined) {
      const input = terminalInput();
      try {
        passphrase = await promptPassword(t.backupRestore.passphrasePrompt, input.stream);
      } catch (err) {
        if (err instanceof PromptInputEndedError) {
          process.stderr.write("\n");
          throw new RestoreUsageError(t.backupRestore.passphraseNeeded);
        }
        throw err;
      } finally {
        input.release();
      }
    }
    try {
      const report = await restoreDataRoot({
        archive: file,
        root,
        store,
        appVersion: APP_VERSION,
        map,
        ...(passphrase !== undefined ? { passphrase } : {}),
        skipSecrets: hasSecrets && !opts.secrets,
        onProgress,
      });
      if (process.stderr.isTTY) process.stderr.write("\r\x1b[2K");
      printReport(report, root, t);
      return;
    } catch (err) {
      if (process.stderr.isTTY) process.stderr.write("\r\x1b[2K");
      if (
        interactive &&
        attempt < 3 &&
        err instanceof RestoreError &&
        err.code === "wrong_passphrase"
      ) {
        process.stderr.write(`${t.backupRestore.wrongPassphraseRetry}\n`);
        passphrase = undefined;
        continue;
      }
      throw err;
    }
  }
}

/**
 * Fills in `penguin backup restore`, on the node `penguin backup` makes for it; `step` when the
 * CLI runs it as the desktop shell's step.
 */
export function registerRestoreCommand(
  restore: Command,
  t: BackupMessages,
  step?: CliShellStep,
): void {
  restore
    .argument("<file>", t.backupRestore.file)
    .option("--root <dir>", t.backupRestore.root)
    .option("--map <old=new>", t.backupRestore.map, (v: string, all: string[]) => [...all, v], [])
    .option("--passphrase-file <file>", t.backupRestore.passphraseFile)
    .option("--no-secrets", t.backupRestore.noSecrets)
    .option("--dry-run", t.backupRestore.dryRun)
    .option("--yes", t.backupRestore.yes)
    .action(async (file: string, opts: RestoreOpts) => {
      const out = step !== undefined ? new RestoreStepWriter() : null;
      try {
        if (step !== undefined && out !== null) await runStep(file, opts, t, step, out);
        else await run(file, opts, t);
      } catch (err) {
        const code =
          err instanceof RestoreError
            ? err.code
            : err instanceof RestoreUsageError
              ? "usage"
              : "restore_failed";
        const message = err instanceof Error ? err.message : String(err);
        if (out !== null) out.error(code, message);
        else process.stderr.write(`${t.backupRestore.error(code, message)}\n`);
        process.exitCode = 1;
      }
    });
}
