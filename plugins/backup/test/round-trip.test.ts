/**
 * A backup of a whole data root, written from a root built on disk and restored on "another
 * computer" — another data root, under another user's home folder — through the plugin's restore
 * with web.db's store, as `penguin backup restore` runs it. Never a real root.
 *
 * - Everything comes back: Projects, Agents, Traces byte for byte, Agent State, temporary
 *   Workspaces, the database's rows; every recorded path — the database's and the Project files' —
 *   points at its new place; a Workspace outside the data root the user included is placed under
 *   the new home folder; with the passphrase every secret is back (API key, vault, bot token,
 *   sign-in refresh token).
 * - What can be made again stays out: dependency folders, tool environments, logs, the server's
 *   lock and token.
 * - Without a passphrase no secret is in the file in any form; the restore then lists what to
 *   type in again.
 * - Sign-ins of the old computer are cleared, and schedules and bots are held at the next start.
 * - A server writing to the data root during the backup does not spoil it: the database copy is
 *   consistent and every file checks out.
 * - A disk without room refuses before writing, and a cancelled backup leaves no file.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { START_HOLDS_KEY, readStartHolds } from "@prismshadow/penguin-library-setting/start-holds";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { forEachBackupEntry, readBody, verifyBackup } from "../src/format/index.js";
import { restoreDataRoot, type RestoreOptions } from "../src/restore/index.js";
import { webDbRestoreStore } from "../src/restore/web-db-store.js";
import { BackupError, rootLayout, writeBackup } from "../src/archive/index.js";

const sqlite = process.getBuiltinModule("node:sqlite");

let base: string;
let aliceHome: string;
let bobHome: string;
let source: string;
let target: string;
let out: string;
let prevHome: string | undefined;
let prevProfile: string | undefined;

const agentDir = (root: string) => path.join(root, "projects", "default_project", "agents", "a1");
const TRACE = '{"type":"session_meta","session_id":"s1"}\n{"type":"user","text":"hi"}\n';

async function write(file: string, body: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
}

/** A data root as a server leaves it: two Sessions, a bot, a sign-in, secrets in four places. */
async function populate(): Promise<void> {
  const agent = agentDir(source);
  const site = path.join(aliceHome, "code", "site");
  const tmp = path.join(agent, "workspaces", "tmp-1");
  await write(
    path.join(source, "projects", "default_project", ".project_config.toml"),
    [
      "[defaults]",
      `workspace = ${JSON.stringify(site)}`,
      "",
      "[providers.openai]",
      `base_url = "https://api.example.com/v1"`,
      `api_key = "sk-live-1"`,
      "",
    ].join("\n"),
  );
  await write(path.join(agent, "traces", "2026-12-01_s1.jsonl"), TRACE);
  await write(path.join(agent, "agent_state", "notes.md"), "remember\n");
  await write(path.join(agent, "agent_state", ".vault.toml"), 'GITHUB_TOKEN = "ghp-vault-1"\n');
  await write(path.join(tmp, "draft.md"), "draft\n");
  await write(path.join(tmp, "node_modules", "left-pad", "index.js"), "module.exports = 1;\n");
  await write(path.join(agent, "shared_env", "python", "bin", "python"), "#!/bin/sh\n");
  await write(path.join(source, "logs", "server.log"), "a log line\n");
  await write(path.join(source, "api-token"), "token-1\n");
  await write(path.join(source, "machines", "ssh-passwords", "6275696c64"), "ssh-pass-1");
  await write(path.join(site, "index.html"), "<p>site</p>\n");
  await write(path.join(site, ".venv", "pyvenv.cfg"), "home = /usr\n");

  const db = openDatabase(path.join(source, "web.db"));
  const at = "2026-12-01T09:00:00.000Z";
  db.prepare(
    "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES (?,?,1,?)",
  ).run("admin", "scrypt$x", at);
  db.prepare("INSERT INTO projects (project_id, owner_user_id, created_at) VALUES (?,?,?)").run(
    "default_project",
    "admin",
    at,
  );
  const session = db.prepare(
    "INSERT INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, created_at) VALUES (?,?,?,?,?,?,?)",
  );
  session.run("s1", "default_project", "a1", "openai", "gpt-x", site, at);
  session.run("s2", "default_project", "a1", "openai", "gpt-x", tmp, at);
  db.prepare(
    "INSERT INTO messaging_bindings (session_id, channel, account_id, config_json, created_at, updated_at) VALUES (?,?,?,?,?,?)",
  ).run("s1", "telegram", "42", JSON.stringify({ botToken: "bot-secret-1" }), at, at);
  db.prepare(
    "INSERT INTO model_provider_auth_tokens (project_id, provider, refresh_token, updated_at) VALUES (?,?,?,?)",
  ).run("default_project", "openai", "refresh-secret-1", at);
  db.prepare(
    "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)",
  ).run("hash-1", "admin", at, "2099-01-01T00:00:00.000Z");
  db.close();
}

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-"));
  aliceHome = path.join(base, "alice");
  bobHome = path.join(base, "bob");
  source = path.join(aliceHome, ".penguin", "data");
  target = path.join(bobHome, ".penguin", "data");
  out = path.join(base, "backups");
  await fs.mkdir(bobHome, { recursive: true });
  prevHome = process.env.HOME;
  prevProfile = process.env.USERPROFILE;
  // The backup records the home folder it was made under (os.homedir(): HOME, or USERPROFILE on
  // Windows).
  process.env.HOME = aliceHome;
  process.env.USERPROFILE = aliceHome;
  await populate();
});

afterEach(async () => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = prevProfile;
  await fs.rm(base, { recursive: true, force: true });
});

function backup(over: Partial<Parameters<typeof writeBackup>[0]> = {}) {
  return writeBackup({
    layout: rootLayout(source),
    dbPath: path.join(source, "web.db"),
    out,
    pluginSecretFields: () => [],
    appVersion: "0.2.22",
    installId: "install-a",
    ...over,
  });
}

/** Every entry name in the file, and every body as text. */
async function contents(file: string): Promise<{ names: string[]; text: string }> {
  const names: string[] = [];
  const bodies: string[] = [];
  await forEachBackupEntry(file, async (entry) => {
    names.push(entry.name);
    if (entry.kind === "file") bodies.push((await readBody(entry)).toString("latin1"));
  });
  return { names, text: bodies.join("\n") };
}

function query<T>(db: DatabaseSync, sql: string): T[] {
  return db.prepare(sql).all() as T[];
}

/** The restore as `penguin backup restore` runs it: web.db's store, this build's version. */
function restoreBackup(opts: Omit<RestoreOptions, "store" | "appVersion">) {
  return restoreDataRoot({ ...opts, store: webDbRestoreStore(), appVersion: "0.2.22" });
}

describe("a whole data root moved to another computer", () => {
  it("comes back complete, with its paths and secrets, under another user's home", async () => {
    const site = path.join(aliceHome, "code", "site");
    const made = await backup({ passphrase: "correct horse", includeWorkspaces: [site] });
    expect(path.basename(made.file)).toMatch(
      /^PenguinHarness-backup-\d{4}-\d{2}-\d{2}-\d{4}\.tar\.gz$/,
    );
    expect(made.manifest.contents.workspaces).toEqual([site]);
    expect((await verifyBackup(made.file)).problems).toEqual([]);

    const report = await restoreBackup({
      archive: made.file,
      root: target,
      passphrase: "correct horse",
      home: bobHome,
    });

    const agent = agentDir(target);
    const newSite = path.join(bobHome, "code", "site");
    const newTmp = path.join(agent, "workspaces", "tmp-1");
    expect(await fs.readFile(path.join(agent, "traces", "2026-12-01_s1.jsonl"), "utf8")).toBe(
      TRACE,
    );
    expect(await fs.readFile(path.join(agent, "agent_state", "notes.md"), "utf8")).toBe(
      "remember\n",
    );
    expect(await fs.readFile(path.join(newTmp, "draft.md"), "utf8")).toBe("draft\n");
    expect(await fs.readFile(path.join(newSite, "index.html"), "utf8")).toBe("<p>site</p>\n");

    // Secrets, with the passphrase.
    expect(await fs.readFile(path.join(agent, "agent_state", ".vault.toml"), "utf8")).toBe(
      'GITHUB_TOKEN = "ghp-vault-1"\n',
    );
    expect(
      await fs.readFile(path.join(target, "machines", "ssh-passwords", "6275696c64"), "utf8"),
    ).toBe("ssh-pass-1");
    const config = await fs.readFile(
      path.join(target, "projects", "default_project", ".project_config.toml"),
      "utf8",
    );
    expect(config).toContain('api_key = "sk-live-1"');
    expect(config).toContain(`workspace = ${JSON.stringify(newSite)}`);

    const db = new sqlite.DatabaseSync(path.join(target, "web.db"));
    try {
      expect(
        query<{ session_id: string; workspace: string }>(
          db,
          "SELECT session_id, workspace FROM sessions ORDER BY session_id",
        ),
      ).toEqual([
        { session_id: "s1", workspace: newSite },
        { session_id: "s2", workspace: newTmp },
      ]);
      const binding = query<{ config_json: string }>(
        db,
        "SELECT config_json FROM messaging_bindings",
      )[0]!;
      expect(JSON.parse(binding.config_json)).toEqual({ botToken: "bot-secret-1" });
      expect(query(db, "SELECT refresh_token FROM model_provider_auth_tokens")).toEqual([
        { refresh_token: "refresh-secret-1" },
      ]);
      // The old computer's sign-ins are gone; schedules and bots are held at the next start.
      expect(query(db, "SELECT * FROM auth_sessions")).toEqual([]);
      const stored = query<{ value: string }>(
        db,
        `SELECT value FROM server_settings WHERE key = '${START_HOLDS_KEY}'`,
      );
      expect(readStartHolds({ get: () => stored[0]?.value ?? null })?.parts).toEqual([
        "schedules",
        "messaging",
      ]);
      // The account itself came back.
      expect(query(db, "SELECT user_id FROM users")).toEqual([{ user_id: "admin" }]);
    } finally {
      db.close();
    }

    // What can be made again stayed out.
    for (const gone of [
      path.join(newTmp, "node_modules"),
      path.join(agent, "shared_env"),
      path.join(newSite, ".venv"),
      path.join(target, "logs"),
      path.join(target, "api-token"),
    ]) {
      await expect(fs.access(gone)).rejects.toThrow();
    }

    expect(report.secrets).toBe("restored");
    expect(report.external).toEqual([{ from: site, to: newSite, keptInside: false }]);
    expect(report.counts).toEqual({ projects: 1, agents: 1, sessions: 2 });
  });

  it("carries no secret in any form without a passphrase, and lists what to type in again", async () => {
    const made = await backup();
    const { names, text } = await contents(made.file);
    for (const secret of [
      "sk-live-1",
      "ghp-vault-1",
      "bot-secret-1",
      "refresh-secret-1",
      "ssh-pass-1",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(names).not.toContain("secrets.enc");
    expect(made.manifest.contents.secrets).toBe("none");
    expect(made.manifest.contents.secretPlaces).toHaveLength(5);

    const report = await restoreBackup({ archive: made.file, root: target, home: bobHome });
    expect(report.secrets).toBe("none");
    expect(report.missingSecrets).toHaveLength(5);
    const config = await fs.readFile(
      path.join(target, "projects", "default_project", ".project_config.toml"),
      "utf8",
    );
    expect(config).not.toContain("api_key");
    expect(config).toContain('base_url = "https://api.example.com/v1"');
  });

  it("encrypts the secrets it carries: none is readable in the file", async () => {
    const made = await backup({ passphrase: "correct horse" });
    const { names, text } = await contents(made.file);
    expect(names).toContain("secrets.enc");
    for (const secret of [
      "sk-live-1",
      "ghp-vault-1",
      "bot-secret-1",
      "refresh-secret-1",
      "ssh-pass-1",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("a server working during the backup", () => {
  it("leaves a consistent database copy and a file whose every entry checks out", async () => {
    // Stands in for the server: its own connection, writing while the backup reads.
    const live = new sqlite.DatabaseSync(path.join(source, "web.db"));
    live.exec("PRAGMA journal_mode = WAL");
    const trace = path.join(agentDir(source), "traces", "2026-12-01_s1.jsonl");
    let n = 0;
    const insert = live.prepare(
      "INSERT INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, created_at) VALUES (?,?,?,?,?,?,?)",
    );
    try {
      const made = await backup({
        onProgress: () => {
          n += 1;
          insert.run(
            `live-${n}`,
            "default_project",
            "a1",
            "openai",
            "gpt-x",
            "/tmp/w",
            "2026-12-01",
          );
        },
        // Each file read counts as progress in a small root: write between reads.
        freeBytes: async () => Number.MAX_SAFE_INTEGER,
      });
      await fs.appendFile(trace, '{"type":"assistant","text":"later"}\n');
      expect((await verifyBackup(made.file)).problems).toEqual([]);

      await restoreBackup({ archive: made.file, root: target, home: bobHome });
      const db = new sqlite.DatabaseSync(path.join(target, "web.db"));
      try {
        expect(query(db, "PRAGMA integrity_check")).toEqual([{ integrity_check: "ok" }]);
        const sessions = query<{ session_id: string }>(db, "SELECT session_id FROM sessions");
        expect(sessions.map((s) => s.session_id)).toEqual(expect.arrayContaining(["s1", "s2"]));
      } finally {
        db.close();
      }
      // The Trace is the one read, a prefix of what the server went on to write.
      const restored = await fs.readFile(
        path.join(agentDir(target), "traces", "2026-12-01_s1.jsonl"),
        "utf8",
      );
      expect((await fs.readFile(trace, "utf8")).startsWith(restored)).toBe(true);
    } finally {
      live.close();
    }
  });
});

describe("a backup that cannot be made", () => {
  it("refuses a disk without room before writing anything", async () => {
    const err = await backup({ freeBytes: async () => 10 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackupError);
    expect((err as BackupError).code).toBe("no_space");
    expect(await fs.readdir(out)).toEqual([]);
  });

  it("leaves no file when cancelled", async () => {
    const controller = new AbortController();
    const err = await backup({
      signal: controller.signal,
      onProgress: () => controller.abort(),
    }).catch((e: unknown) => e);
    expect((err as BackupError).code).toBe("cancelled");
    expect(await fs.readdir(out)).toEqual([]);
  });
});
