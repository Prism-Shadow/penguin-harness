/**
 * `penguin backup` then `penguin backup restore` as a person runs them, on data roots built on
 * disk (never a real one), through the commands the CLI module registers:
 *
 * - `--dry-run` prints the summary and where the backup would go, and writes nothing.
 * - A data root that holds conversations is replaced only with `--yes` when there is no terminal
 *   to ask in; without it the command fails with one error line and nothing changes.
 * - With `--yes` the backup's data is in place and the old data root is kept beside it.
 * - A live server on the data root refuses the restore.
 * - Encrypted secrets with no passphrase and an input that gives none (stdin from /dev/null)
 *   fail with one error line, changing nothing, rather than ending as if they succeeded.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { registerBackupCommand } from "../src/cli/backup.js";
import { backupEn, type BackupMessages } from "../src/cli/backup.messages.js";
import { restoreEn } from "../src/cli/restore.messages.js";

/** A stand-in for the CLI host's bundle: only what the backup commands read of it. */
const messages: BackupMessages = {
  language: "en",
  common: { json: "json", server: "server" },
  client: new Proxy({} as BackupMessages["client"], {
    get: (_target, key) => () => `client: ${String(key)}`,
  }),
  ...backupEn,
  ...restoreEn,
};

let base: string;
let source: string;
let target: string;
let backups: string;
let stdout: string[];
let stderr: string[];
let spies: Array<{ mockRestore(): void }>;
let priorTTY: boolean | undefined;

function seed(root: string, trace: string): void {
  const project = path.join(root, "projects", "default_project");
  fs.mkdirSync(path.join(project, "agents", "a1", "traces"), { recursive: true });
  fs.writeFileSync(path.join(project, ".project_config.toml"), "");
  fs.writeFileSync(path.join(project, "agents", "a1", "traces", trace), "{}\n");
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-restore-cli-"));
  source = path.join(base, "source");
  target = path.join(base, "target");
  backups = path.join(base, "backups");
  seed(source, "from-backup.jsonl");
  stdout = [];
  stderr = [];
  spies = [
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    }),
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr.push(String(chunk));
      return true;
    }),
  ];
  priorTTY = process.stdin.isTTY;
  Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
});

afterEach(() => {
  for (const spy of spies) spy.mockRestore();
  Object.defineProperty(process.stdin, "isTTY", { value: priorTTY, configurable: true });
  process.exitCode = undefined;
  fs.rmSync(base, { recursive: true, force: true });
});

/**
 * `penguin <argv>` over the backup commands, on a program set up as the CLI host sets up its own
 * (options positional, so `restore`'s `--root` is its own): the exit code, and what it printed.
 */
async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  stdout.length = 0;
  stderr.length = 0;
  process.exitCode = undefined;
  const program = new Command().exitOverride().enablePositionalOptions();
  registerBackupCommand(program.command("backup"), messages);
  await program.parseAsync(["node", "penguin", ...argv]);
  return { code: Number(process.exitCode ?? 0), out: stdout.join(""), err: stderr.join("") };
}

async function makeBackup(): Promise<string> {
  const made = await run(["backup", "--root", source, "--out", backups]);
  expect(made.code).toBe(0);
  const [file] = fs.readdirSync(backups);
  return path.join(backups, file!);
}

describe("penguin backup restore", () => {
  it("--dry-run prints the plan and writes nothing", async () => {
    const file = await makeBackup();
    const dry = await run(["backup", "restore", file, "--root", target, "--dry-run"]);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain(`The backup will be restored into ${target}.`);
    expect(dry.out).toContain("Dry run: nothing was written.");
    expect(fs.existsSync(target)).toBe(false);
  });

  it("asks for --yes before replacing conversations when there is no terminal, changing nothing", async () => {
    const file = await makeBackup();
    seed(target, "mine.jsonl");
    const refused = await run(["backup", "restore", file, "--root", target]);
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/^error: usage: /);
    expect(
      fs.readdirSync(path.join(target, "projects", "default_project", "agents", "a1", "traces")),
    ).toEqual(["mine.jsonl"]);
  });

  it("with --yes puts the backup in place and keeps the old data root beside it", async () => {
    const file = await makeBackup();
    seed(target, "mine.jsonl");
    const done = await run(["backup", "restore", file, "--root", target, "--yes"]);
    expect(done.err).toBe("");
    expect(done.code).toBe(0);
    expect(done.out).toContain(`Restored into ${target}.`);
    const traces = (root: string) =>
      fs.readdirSync(path.join(root, "projects", "default_project", "agents", "a1", "traces"));
    expect(traces(target)).toEqual(["from-backup.jsonl"]);
    const aside = fs.readdirSync(base).find((n) => n.startsWith("target.before-restore-"));
    expect(aside).toBeDefined();
    expect(done.out).toContain(path.join(base, aside!));
    expect(traces(path.join(base, aside!))).toEqual(["mine.jsonl"]);
  });

  it("refuses while a server runs on the data root", async () => {
    const file = await makeBackup();
    seed(target, "mine.jsonl");
    const server = net.createServer();
    const port = await new Promise<number>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve((server.address() as net.AddressInfo).port)),
    );
    fs.writeFileSync(path.join(target, "server.lock"), JSON.stringify({ pid: process.pid, port }));
    try {
      const refused = await run(["backup", "restore", file, "--root", target, "--yes"]);
      expect(refused.code).toBe(1);
      expect(refused.err).toMatch(/^error: server_holds_root: /);
    } finally {
      server.close();
    }
  });

  it("fails with one error line when the secrets need a passphrase and the input gives none", async () => {
    const passFile = path.join(base, "pass.txt");
    fs.writeFileSync(passFile, "correct horse battery staple\n");
    const made = await run([
      "backup",
      "--root",
      source,
      "--out",
      backups,
      "--passphrase-file",
      passFile,
    ]);
    expect(made.code).toBe(0);
    const file = path.join(backups, fs.readdirSync(backups)[0]!);
    const empty = new PassThrough();
    empty.end();
    const realStdin = Object.getOwnPropertyDescriptor(process, "stdin")!;
    Object.defineProperty(process, "stdin", { value: empty, configurable: true });
    try {
      const refused = await run(["backup", "restore", file, "--root", target, "--yes"]);
      expect(refused.code).toBe(1);
      expect(refused.err).toMatch(/^error: usage: .*--passphrase-file/m);
      expect(fs.existsSync(target)).toBe(false);
    } finally {
      Object.defineProperty(process, "stdin", realStdin);
    }
  });
});
