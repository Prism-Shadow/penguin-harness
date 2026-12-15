/**
 * `penguin restore <file>` — restores a backup of a whole data root (PRFC-0049), replacing the data
 * root of this computer; what was there is moved aside, whole, and kept.
 *
 *   penguin restore <file> [--root <data root>] [--map <old>=<new>]…
 *                   [--passphrase-file <file> | --no-secrets] [--dry-run] [--yes]
 *
 * It reads the backup's summary first and prints it with the path mapping: each Workspace outside
 * the data root that the backup names, and where it goes here (suggested by home folder, changed
 * with `--map`, left out with `--map <old>=`). `--dry-run` stops there. Replacing a data root that
 * holds conversations asks first, unless `--yes`. The passphrase of the backup's secrets comes
 * from `--passphrase-file`, PENGUIN_BACKUP_PASSPHRASE, or a prompt that does not echo; it is never
 * a command-line argument, which other users of the computer could read. `--no-secrets` restores
 * without them.
 *
 * Refused while a server runs on the data root: quit PenguinHarness or stop the server first.
 * The restore itself is `@prismshadow/penguin-server/restore` (core's data-root-restore and
 * web.db's half). Docs: /docs/cli § "penguin restore".
 */
import fs from "node:fs";
import {
  previewBackupRestore,
  restoreBackup,
  RestoreError,
  type RestorePlan,
  type RestoreProgress,
  type RestoreReport,
} from "@prismshadow/penguin-server/restore";
import {
  PromptInputEndedError,
  promptPassword,
  resolveRootOption,
  terminalInput,
} from "@prismshadow/penguin-server/cli";
import { createInterface } from "node:readline";
import { VERSION } from "@prismshadow/penguin-core";
import type { Command } from "commander";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import type { CliMessages } from "../messages/index.js";

interface RestoreOpts {
  root?: string;
  map: string[];
  passphraseFile?: string;
  secrets: boolean;
  dryRun?: boolean;
  yes?: boolean;
}

/** The size of a file, as a person reads it. */
function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u += 1;
  }
  return `${u === 0 ? n : n.toFixed(1)} ${units[u]}`;
}

/** `--map` values as old path → new path (null: left out). */
function parseMap(values: readonly string[], t: CliMessages): Record<string, string | null> {
  const map: Record<string, string | null> = {};
  for (const value of values) {
    const at = value.indexOf("=");
    if (at <= 0) throw new RestoreUsageError(t.restore.badMap(value));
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

function printPlan(plan: RestorePlan, root: string, size: number, t: CliMessages): void {
  const m = plan.manifest;
  const out: string[] = [
    t.restore.summary({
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
  if (plan.versionDiffers) out.push(t.restore.versionDiffers(m.app.version, VERSION));
  if (plan.workspaces.length > 0) {
    out.push(t.restore.workspacesHead);
    for (const w of plan.workspaces)
      out.push(t.restore.workspaceLine(w.from, w.suggested, w.packed));
  }
  if (plan.existing === "in_use") out.push(t.restore.replaceInUse(root, plan.aside ?? ""));
  else if (plan.existing === "fresh") out.push(t.restore.replaceFresh(root, plan.aside ?? ""));
  else out.push(t.restore.intoEmpty(root));
  process.stdout.write(`${out.join("\n")}\n`);
}

function printReport(report: RestoreReport, root: string, t: CliMessages): void {
  const out = [t.restore.done(root)];
  out.push(
    t.restore.restoredCounts(report.counts.projects, report.counts.agents, report.counts.sessions),
  );
  if (report.aside !== null) out.push(t.restore.keptAside(report.aside));
  const todo: string[] = [];
  if (report.secrets === "skipped" && report.missingSecrets.length > 0) {
    todo.push(t.restore.secretsSkipped(report.missingSecrets));
  }
  if (report.machines.length > 0) todo.push(t.restore.machines(report.machines));
  const missing = report.workspaces.filter((w) => !w.found).map((w) => w.from);
  if (missing.length > 0) todo.push(t.restore.workspacesMissing(missing));
  for (const e of report.external)
    if (e.keptInside) todo.push(t.restore.externalKept(e.from, e.to));
  if (report.conflicts.length > 0) {
    todo.push(t.restore.conflicts(report.conflicts.length, "restored-conflicts"));
  }
  if (report.links.length > 0) todo.push(t.restore.links(report.links.length));
  if (report.plugins.reinstall) todo.push(t.restore.pluginsReinstall);
  if (report.runningSessions.length > 0) {
    todo.push(t.restore.runningSessions(report.runningSessions.length));
  }
  if (report.paused) todo.push(t.restore.paused);
  todo.push(t.restore.signInAgain);
  out.push(t.restore.todoHead, ...todo);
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

async function run(file: string, opts: RestoreOpts, t: CliMessages): Promise<void> {
  const root = resolveRootOption(opts.root);
  const map = parseMap(opts.map, t);
  const plan = await previewBackupRestore({ archive: file, root });
  // The mapping printed is the one the restore applies: the suggestion unless --map says otherwise.
  plan.workspaces = plan.workspaces.map((w) =>
    w.from in map ? { ...w, suggested: map[w.from] ?? null } : w,
  );
  printPlan(plan, root, fs.statSync(file).size, t);
  if (opts.dryRun === true) {
    process.stdout.write(`${t.restore.dryRunDone}\n`);
    return;
  }
  if (plan.existing === "in_use" && opts.yes !== true) {
    if (process.stdin.isTTY !== true) {
      throw new RestoreUsageError(t.restore.needsYes);
    }
    if (!(await confirmYes(t.restore.confirm))) {
      process.stdout.write(`${t.restore.cancelled}\n`);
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
    const line = t.restore.progress(t.restore.steps[p.step], percent);
    if (line === lastLine) return;
    lastLine = line;
    if (process.stderr.isTTY) process.stderr.write(`\r\x1b[2K${line}`);
  };
  for (let attempt = 1; ; attempt += 1) {
    if (interactive && passphrase === undefined) {
      const input = terminalInput();
      try {
        passphrase = await promptPassword(t.restore.passphrasePrompt, input.stream);
      } catch (err) {
        if (err instanceof PromptInputEndedError) {
          process.stderr.write("\n");
          throw new RestoreUsageError(t.restore.passphraseNeeded);
        }
        throw err;
      } finally {
        input.release();
      }
    }
    try {
      const report = await restoreBackup({
        archive: file,
        root,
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
        process.stderr.write(`${t.restore.wrongPassphraseRetry}\n`);
        passphrase = undefined;
        continue;
      }
      throw err;
    }
  }
}

/** Fills in `penguin restore`, on the node the host located by its key. */
export function registerRestoreCommand(restore: Command, t: CliMessages): void {
  restore
    .argument("<file>", t.restore.file)
    .option("--root <dir>", t.common.root)
    .option("--map <old=new>", t.restore.map, (v: string, all: string[]) => [...all, v], [])
    .option("--passphrase-file <file>", t.restore.passphraseFile)
    .option("--no-secrets", t.restore.noSecrets)
    .option("--dry-run", t.restore.dryRun)
    .option("--yes", t.restore.yes)
    .action(async (file: string, opts: RestoreOpts) => {
      try {
        await run(file, opts, t);
      } catch (err) {
        const code =
          err instanceof RestoreError
            ? err.code
            : err instanceof RestoreUsageError
              ? "usage"
              : "restore_failed";
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`${t.restore.error(code, message)}\n`);
        process.exitCode = 1;
      }
    });
}

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;

/** `penguin restore`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.restore",
        key: "restore",
        summary: {
          en: "Restore a backup of a whole data root, replacing this one (the server must be stopped; what is here now is kept aside)",
          zh: "从整个数据根目录的备份恢复，替换本机的数据（须先停止服务；现有数据挪到旁边保留）",
        },
      },
    ],
  },
})
export class RestoreCommand {
  @Bind("cli.restore") command!: CliCommandCode<CliMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerRestoreCommand(node(command), ctx.messages);
      },
    };
  }
}
