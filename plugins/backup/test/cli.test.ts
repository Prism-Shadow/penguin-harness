/**
 * `penguin backup` against a stand-in server on a loopback port: what the command downloads and
 * prints, and what a restore sends.
 *
 * - Given a part, it saves the server's file under the server's name and prints its counts and the
 *   Agent the backup left out.
 * - Given a download cut short, it removes the partial file, says so and exits 1.
 * - Given a backup already saved as `--out`'s file, a new one replaces it, and a download cut
 *   short leaves it as it was.
 * - Given a restore without `--yes`, it prints the plan and sends nothing; with `--yes` it replays
 *   the file and prints what was restored.
 * - Given a file that is not a backup, it refuses before asking the server anything.
 * - Given a server that refuses an Agent's token, it says a person must sign in and exits 1.
 */
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { registerBackupCommand } from "../src/cli/backup.js";
import { backupEn, type BackupMessages } from "../src/cli/backup.messages.js";
import type { RestorePlanRequest } from "../src/types.js";
import { backupEntries, tempDir, writeBackupFile } from "./helpers/backup-file.js";

/** A stand-in for the CLI host's bundle: only what the backup command reads of it. */
const messages: BackupMessages = {
  language: "en",
  common: { json: "json", server: "server" },
  client: new Proxy({} as BackupMessages["client"], {
    get: (_target, key) => () => `client: ${String(key)}`,
  }),
  ...backupEn,
} as BackupMessages;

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
let backupFile: string;
/** How the stand-in answers a download: the whole file, or cut short. */
let cutShort: boolean;
let refuseToken: boolean;

beforeEach(async () => {
  prevHome = process.env.PENGUIN_HOME;
  home = await tempDir();
  process.env.PENGUIN_HOME = home;
  sent = [];
  cutShort = false;
  refuseToken = false;
  backupFile = path.join(home, "served.tar.gz");
  await writeBackupFile(
    backupFile,
    backupEntries(
      ["agent-state"],
      [
        {
          name: "agent-state/alpha/helper.json",
          body: JSON.stringify({
            projectId: "alpha",
            agentId: "helper",
            name: "Helper",
            vaultKeys: ["TOKEN"],
          }),
        },
        { name: "agent-state/alpha/helper.zip", body: new Uint8Array([0x50, 0x4b, 3, 4]) },
      ],
      {
        counts: { agents: 1 },
        leftOut: [
          { part: "agent-state", projectId: "alpha", agentId: "huge", reason: "too_large" },
        ],
      },
    ),
  );
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      void (async () => {
        const body: unknown = raw === "" ? undefined : JSON.parse(raw);
        sent.push({ method: req.method ?? "", url: req.url ?? "", body });
        const answer = (status: number, value: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(value));
        };
        if (refuseToken) {
          return answer(403, {
            error: { code: "human_required", message: "A person must sign in." },
          });
        }
        if (req.method === "GET" && req.url === "/api/admin/backup/agent-state") {
          const bytes = await fs.readFile(backupFile);
          res.writeHead(200, {
            "content-type": "application/gzip",
            "content-disposition":
              'attachment; filename="PenguinHarness-agent-state-2026-12-15-0930.tar.gz"',
          });
          res.end(cutShort ? bytes.subarray(0, Math.floor(bytes.length / 2)) : bytes);
          return;
        }
        if (req.method === "POST" && req.url === "/api/admin/backup/restore/plan") {
          const plan = body as RestorePlanRequest;
          return answer(200, { agents: (plan.agents ?? []).map((a) => ({ ...a, action: "add" })) });
        }
        if (req.method === "POST" && req.url === "/api/admin/backup/restore/agent-state") {
          return answer(200, {
            result: "added",
            todo: [{ kind: "vault", projectId: "alpha", agentId: "helper", keys: ["TOKEN"] }],
          });
        }
        return answer(404, { error: { code: "not_found", message: "Not found." } });
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = prevHome;
  await fs.rm(home, { recursive: true, force: true });
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

async function run(...args: string[]): Promise<{ out: string; err: string }> {
  let out = "";
  let err = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err += String(chunk);
    return true;
  });
  const program = new Command().exitOverride();
  registerBackupCommand(program.command("backup"), messages);
  await program.parseAsync(["node", "penguin", "backup", ...args, "--server", base]);
  vi.restoreAllMocks();
  return { out, err };
}

describe("penguin backup", () => {
  it("saves a part under the server's name and names the Agent it left out", async () => {
    const outDir = path.join(home, "out");
    await fs.mkdir(outDir);
    const { out } = await run("agent-state", "--out", outDir);
    const saved = path.join(outDir, "PenguinHarness-agent-state-2026-12-15-0930.tar.gz");
    expect(await fs.readFile(saved)).toEqual(await fs.readFile(backupFile));
    expect(out).toContain(saved);
    expect(out).toContain("alpha/huge");
    expect(process.exitCode).toBeUndefined();
  });

  it("removes a download cut short and exits 1", async () => {
    cutShort = true;
    const outDir = path.join(home, "out");
    await fs.mkdir(outDir);
    const { err } = await run("agent-state", "--out", outDir);
    expect(await fs.readdir(outDir)).toEqual([]);
    expect(err).toContain("backup_incomplete");
    expect(process.exitCode).toBe(1);
  });

  it("replaces the backup --out names, and keeps it when the new download is cut short", async () => {
    const outDir = path.join(home, "out");
    await fs.mkdir(outDir);
    const weekly = path.join(outDir, "weekly.tar.gz");
    await fs.writeFile(weekly, "last week's backup");
    cutShort = true;
    const { err } = await run("agent-state", "--out", weekly);
    expect(err).toContain("backup_incomplete");
    expect(await fs.readFile(weekly, "utf8")).toBe("last week's backup");
    expect(await fs.readdir(outDir)).toEqual(["weekly.tar.gz"]);
    cutShort = false;
    await run("agent-state", "--out", weekly);
    expect(await fs.readFile(weekly)).toEqual(await fs.readFile(backupFile));
    expect(await fs.readdir(outDir)).toEqual(["weekly.tar.gz"]);
  });

  it("prints the plan and sends nothing without --yes", async () => {
    const { out } = await run("restore", "agent-state", backupFile);
    expect(sent.map((s) => s.url)).toEqual(["/api/admin/backup/restore/plan"]);
    expect(out).toContain(backupEn.backup.dryRun);
  });

  it("restores with --yes and says what is left to do", async () => {
    const { out } = await run("restore", "agent-state", backupFile, "--yes");
    expect(sent.map((s) => s.url)).toEqual([
      "/api/admin/backup/restore/plan",
      "/api/admin/backup/restore/agent-state",
    ]);
    expect(sent[1]!.body).toMatchObject({ agent: { agentId: "helper" }, replace: false });
    expect(out).toContain("Helper");
    expect(out).toContain("TOKEN");
    expect(process.exitCode).toBeUndefined();
  });

  it("refuses a file that is not a backup before asking the server", async () => {
    const notes = path.join(home, "notes.tar.gz");
    await fs.writeFile(notes, "plain text");
    const { err } = await run("restore", "all", notes, "--yes");
    expect(sent).toEqual([]);
    expect(err).toContain("not_a_backup");
    expect(process.exitCode).toBe(1);
  });

  it("asks for a person's sign-in when the server refuses a token", async () => {
    refuseToken = true;
    const { err } = await run("restore", "agent-state", backupFile);
    expect(err).toContain("human_required");
    expect(process.exitCode).toBe(1);
  });
});
