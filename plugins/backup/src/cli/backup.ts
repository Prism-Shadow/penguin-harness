/**
 * `penguin backup` — Settings › Backup & move in the shell, a thin client of the server's
 * `/api/admin/backup` routes (it needs a running server, as `penguin storage` does):
 *
 *   penguin backup projects|plugins|agent-state|traces|all [--out <folder or file>]
 *   penguin backup restore <part>|all <file> [--replace] [--yes]
 *
 * A backup downloads the part's file, then reads it back: its counts, and what its summary says
 * was left out. It takes its name only once it reads back whole, so a download that fails leaves
 * an earlier backup of that name as it was. A restore reads the file through the same driver as
 * the page (../restore-driver.ts): it prints the plan, and only with `--yes` restores, keeping
 * what is already here unless `--replace`. Both take `--server`. Both need a person's sign-in
 * (`human_required` for the local API token an Agent's shell holds). An error is one line on
 * stderr, `error: <code>: <message>`, with exit code 1.
 * Docs: /docs/cli § "penguin backup".
 */
import { openAsBlob } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { atomicWriteStream } from "@prismshadow/penguin-core/plugin";
import { ApiError, ServerClient, resolveConnection } from "@prismshadow/penguin-library-cli";
import { APP_VERSION } from "../app-version.js";
import { BackupFormatError, SUMMARY_ENTRY, backupFileName } from "../format/format.js";
import { readTarGz } from "../format/tar-read.js";
import { backupPath, restoreApi } from "../restore-api.js";
import { restoresAnything, summarizePlan } from "../plan-summary.js";
import { planRestore, runRestore, scanBackup } from "../restore-driver.js";
import type { BackupScope, BackupSummary } from "../types.js";
import { BACKUP_PARTS, BACKUP_SCOPES } from "../types.js";
import type { BackupMessages } from "./backup.messages.js";
import { renderPlan, renderResult, renderSaved } from "./backup-output.js";

interface CommonOpts {
  server?: string;
}

class BackupCliError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function describeError(err: unknown, t: BackupMessages): { code: string; message: string } {
  if (err instanceof BackupCliError) return { code: err.code, message: err.message };
  if (err instanceof BackupFormatError) {
    return { code: err.problem, message: t.backup.problem[err.problem] };
  }
  if (err instanceof ApiError) {
    if (err.code === "human_required") return { code: err.code, message: t.backup.humanRequired() };
    // A server that runs no backup module answers the routes' prefix with the platform's 404.
    if (err.status === 404 && err.code === "not_found") {
      return { code: "backup_unavailable", message: t.backup.unavailable() };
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
      process.stderr.write(`${t.backup.errorLine(code, message.replace(/\s+/g, " ").trim())}\n`);
      process.exitCode = 1;
    }
  };
}

async function connect(opts: CommonOpts, t: BackupMessages): Promise<ServerClient> {
  return new ServerClient(await resolveConnection({ server: opts.server }, t), t);
}

/** Where a download goes: into a folder under the server's name for it, or to a named file. */
async function target(out: string | undefined, name: string): Promise<string> {
  const where = path.resolve(out ?? ".");
  const st = await fs.stat(where).catch(() => null);
  return st?.isDirectory() === true ? path.join(where, name) : where;
}

/** The server's name for the file, from its Content-Disposition. */
function servedName(res: Response, scope: BackupScope): string {
  const m = /filename="([^"/\\]+)"/.exec(res.headers.get("content-disposition") ?? "");
  return m?.[1] ?? backupFileName(scope, new Date());
}

const openFile = (file: string) => async () => (await openAsBlob(file)).stream();

/** The summary of the backup at `file`; null when the file does not read back whole. */
async function summaryOf(file: string): Promise<BackupSummary | null> {
  try {
    let summary: BackupSummary | null = null;
    for await (const entry of readTarGz(await openFile(file)())) {
      if (entry.name === SUMMARY_ENTRY) summary = JSON.parse(await entry.text()) as BackupSummary;
    }
    return summary;
  } catch {
    return null;
  }
}

async function download(
  scope: BackupScope,
  opts: CommonOpts & { out?: string },
  t: BackupMessages,
) {
  const client = await connect(opts, t);
  const res = await client.raw("GET", backupPath(scope));
  const file = await target(opts.out, servedName(res, scope));
  const incomplete = () => new BackupCliError("backup_incomplete", t.backup.incomplete);
  let summary = null as BackupSummary | null;
  await atomicWriteStream(
    file,
    async (writer) => {
      if (res.body === null) throw incomplete();
      try {
        for await (const chunk of res.body) await writer.write(chunk);
      } catch {
        throw incomplete();
      }
    },
    {
      mode: 0o600,
      followSymlinks: true,
      verify: async (partial) => {
        summary = await summaryOf(partial);
        if (summary === null) throw incomplete();
      },
    },
  );
  const { size } = await fs.stat(file);
  process.stdout.write(renderSaved(file, size, summary!, t));
}

async function restore(
  scope: BackupScope,
  file: string,
  opts: CommonOpts & { replace?: boolean; yes?: boolean },
  t: BackupMessages,
) {
  const open = openFile(path.resolve(file));
  const scanned = await scanBackup(open, scope);
  const client = await connect(opts, t);
  const api = restoreApi(<T>(method: "POST", apiPath: string, body: unknown) =>
    client.request<T>(method, apiPath, body),
  );
  const plan = await planRestore(api, scanned);
  process.stdout.write(renderPlan(scanned, plan, APP_VERSION, t));
  const replace = opts.replace === true;
  if (!restoresAnything(summarizePlan(scanned, plan), replace)) {
    process.stdout.write(`${t.backup.nothingToDo}\n`);
    return;
  }
  if (opts.yes !== true) {
    process.stdout.write(`${t.backup.dryRun}\n`);
    return;
  }
  const stop = new AbortController();
  const onSignal = () => stop.abort();
  process.once("SIGINT", onSignal);
  try {
    const result = await runRestore({
      api,
      open,
      scanned,
      plan,
      replace,
      signal: stop.signal,
      onProgress: (p) => process.stderr.write(`${t.backup.progress(p.part, p.done, p.total)}\n`),
      errorText: (err) => describeError(err, t).message,
    });
    const projectNames = new Map((scanned.request.projects ?? []).map((p) => [p.id, p.name]));
    const agentNames = new Map(
      (scanned.request.agents ?? []).map((a) => [`${a.projectId}/${a.agentId}`, a.name]),
    );
    process.stdout.write(
      renderResult(
        result,
        {
          project: (id) => projectNames.get(id) ?? id,
          agent: (p, a) => agentNames.get(`${p}/${a}`) ?? a,
        },
        t,
      ),
    );
    if (result.failures.length > 0 || result.stopped) process.exitCode = 1;
  } finally {
    process.off("SIGINT", onSignal);
  }
}

function parseScope(raw: string, t: BackupMessages): BackupScope {
  if (BACKUP_SCOPES.includes(raw as BackupScope)) return raw as BackupScope;
  throw new BackupCliError("bad_request", `${t.backup.restorePart}: ${raw}`);
}

export function registerBackupCommand(backup: Command, t: BackupMessages): void {
  const b = t.backup;
  backup.description(b.desc);
  for (const scope of [...BACKUP_PARTS, "all" as const]) {
    backup
      .command(scope)
      .description(b.scopeDesc[scope])
      .option("--out <path>", b.out)
      .option("--server <url>", t.common.server)
      .action(
        action(t, async (opts: CommonOpts & { out?: string }) => {
          await download(scope, opts, t);
        }),
      );
  }
  backup
    .command("restore")
    .description(b.restoreDesc)
    .argument("<part>", b.restorePart)
    .argument("<file>", b.restoreFile)
    .option("--replace", b.replace)
    .option("--yes", b.yes)
    .option("--server <url>", t.common.server)
    .action(
      action(
        t,
        async (
          part: string,
          file: string,
          opts: CommonOpts & { replace?: boolean; yes?: boolean },
        ) => {
          await restore(parseScope(part, t), file, opts, t);
        },
      ),
    );
}
