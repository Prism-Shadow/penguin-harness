/**
 * `penguin backup`, run on a data root built on disk, no server asked:
 *
 * - With `--secrets` and the passphrase in PENGUIN_BACKUP_PASSPHRASE it writes a dated backup into
 *   `--out`, says where, and `penguin backup verify` finds it intact.
 * - It lists a Workspace outside the data root that the data names, unticked unless included.
 * - Without `--secrets` it says how many secrets it leaves out.
 * - `--secrets` with no passphrase and no terminal to ask in fails with one error line and exit 1,
 *   writing nothing.
 * - `verify` on a file that is not a backup fails the same way.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { registerBackupCommand } from "../src/cli/backup.js";
import { backupEn, type BackupMessages } from "../src/cli/backup.messages.js";
import { restoreEn } from "../src/cli/restore.messages.js";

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

let base: string;
let root: string;
let out: string;
let site: string;
let prevPassphrase: string | undefined;

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-cli-"));
  root = path.join(base, "data");
  out = path.join(base, "backups");
  site = path.join(base, "code", "site");
  const project = path.join(root, "projects", "default_project");
  await fs.mkdir(path.join(project, "agents", "a1", "traces"), { recursive: true });
  await fs.writeFile(path.join(project, "agents", "a1", "traces", "s1.jsonl"), "{}\n");
  await fs.writeFile(
    path.join(project, ".project_config.toml"),
    `[defaults]\nworkspace = ${JSON.stringify(site)}\n\n[providers.openai]\napi_key = "sk-1"\n`,
  );
  await fs.mkdir(site, { recursive: true });
  await fs.writeFile(path.join(site, "index.html"), "<p>site</p>\n");
  openDatabase(path.join(root, "web.db")).close();
  prevPassphrase = process.env.PENGUIN_BACKUP_PASSPHRASE;
  delete process.env.PENGUIN_BACKUP_PASSPHRASE;
});

afterEach(async () => {
  if (prevPassphrase === undefined) delete process.env.PENGUIN_BACKUP_PASSPHRASE;
  else process.env.PENGUIN_BACKUP_PASSPHRASE = prevPassphrase;
  await fs.rm(base, { recursive: true, force: true });
});

/** Runs `penguin backup …`, capturing stdout, stderr and the exit code. */
async function run(args: string[]): Promise<{ out: string; err: string; code: number }> {
  const program = new Command();
  program.exitOverride();
  registerBackupCommand(program.command("backup"), messages);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", "penguin", "backup", ...args]);
    return { out: stdout.join(""), err: stderr.join(""), code: Number(process.exitCode ?? 0) };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
    process.exitCode = prevExitCode;
  }
}

describe("penguin backup", () => {
  it("writes a backup with its secrets encrypted, which verify finds intact", async () => {
    process.env.PENGUIN_BACKUP_PASSPHRASE = "correct horse";
    const made = await run(["--root", root, "--out", out, "--secrets"]);
    expect(made.err).toBe("");
    expect(made.code).toBe(0);
    expect(made.out).toContain(`  [ ] ${site}`);
    const [file] = await fs.readdir(out);
    expect(file).toMatch(/^PenguinHarness-backup-.*\.tar\.gz$/);
    expect(made.out).toContain(`Backup saved: ${path.join(out, file!)}`);

    const checked = await run(["verify", path.join(out, file!)]);
    expect(checked.code).toBe(0);
    expect(checked.out).toContain("secrets encrypted inside");
    expect(checked.out).toContain("intact");
  });

  it("packs an included Workspace, and says how many secrets it leaves out without --secrets", async () => {
    const made = await run(["--root", root, "--out", out, "--include-workspace", site]);
    expect(made.code).toBe(0);
    expect(made.out).toContain(`  [x] ${site}`);
    expect(made.out).toContain("1 secret(s)");
  });

  it("fails with one error line when --secrets has no passphrase and no terminal to ask in", async () => {
    const isTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    try {
      const made = await run(["--root", root, "--out", out, "--secrets"]);
      expect(made.code).toBe(1);
      expect(made.err).toMatch(/^error: passphrase_required: /);
      expect(await fs.readdir(out).catch(() => [])).toEqual([]);
    } finally {
      Object.defineProperty(process.stdin, "isTTY", { value: isTTY, configurable: true });
    }
  });

  it("verify refuses a file that is not a backup", async () => {
    const file = path.join(base, "notes.txt");
    await fs.writeFile(file, "just notes");
    const checked = await run(["verify", file]);
    expect(checked.code).toBe(1);
    expect(checked.err).toMatch(/^error: not_a_backup: /);
  });
});
