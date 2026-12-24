/**
 * The backup file's format: the writer's output read back by the reader the page and the CLI
 * share, over real files.
 *
 * - Given a file the writer wrote, the reader yields every entry with its bytes, in order, a long
 *   and a non-ASCII name included.
 * - Given a file cut short, or one with one byte changed, it is refused as damaged before the
 *   restore sends anything.
 * - Given a file that is not gzip, it is refused as not a backup.
 * - Given a backup of a newer format, it is refused with the update message.
 * - Given an entry this format does not know, it is passed over.
 * - Given the version that made a backup and the one that runs, only a higher number is newer: the
 *   parts count as numbers, and a pre-release tail or a missing part changes nothing.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackupFormatError, isNewerVersion } from "../src/format/format.js";
import { readTarGz } from "../src/format/tar-read.js";
import { scanBackup } from "../src/restore-driver.js";
import { backupEntries, opener, tempDir, writeBackupFile } from "./helpers/backup-file.js";

let dir: string;
beforeEach(async () => {
  dir = await tempDir();
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function readAll(file: string): Promise<Array<{ name: string; text: string }>> {
  const out: Array<{ name: string; text: string }> = [];
  for await (const entry of readTarGz(await opener(file)())) {
    out.push({ name: entry.name, text: await entry.text() });
  }
  return out;
}

async function problemOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (err) {
    if (err instanceof BackupFormatError) return err.problem;
    throw err;
  }
  return "none";
}

const project = (id: string) => [
  {
    name: `projects/${id}/project.json`,
    body: JSON.stringify({ id, name: id, ownerId: "admin", keys: [] }),
  },
  { name: `projects/${id}/config.toml`, body: `name = "${id}"\n` },
];

describe("the backup file", () => {
  it("reads back entry for entry what the writer wrote", async () => {
    const file = path.join(dir, "b.tar.gz");
    const long = `traces/p/a/${"s".repeat(120)}/2026-12-01/1.jsonl`;
    const entries = [
      { name: "backup.json", body: "{}" },
      { name: long, body: "x".repeat(70_000) },
      { name: "projects/项目/project.json", body: "中文" },
      { name: "empty", body: "" },
    ];
    await writeBackupFile(file, entries);
    expect(await readAll(file)).toEqual(entries.map((e) => ({ name: e.name, text: e.body })));
  });

  it("refuses a file cut short, before anything is restored", async () => {
    const file = path.join(dir, "b.tar.gz");
    await writeBackupFile(file, backupEntries(["projects"], project("alpha")));
    const bytes = await fs.readFile(file);
    await fs.writeFile(file, bytes.subarray(0, bytes.length - 20));
    expect(await problemOf(() => scanBackup(opener(file), "projects"))).toBe("damaged");
  });

  it("refuses a file with one changed byte", async () => {
    const file = path.join(dir, "b.tar.gz");
    await writeBackupFile(
      file,
      backupEntries(
        ["projects"],
        [...project("alpha"), { name: "pad", body: randomBytes(65_536) }],
      ),
    );
    const bytes = await fs.readFile(file);
    const at = Math.floor((bytes.length * 3) / 4);
    bytes[at] = bytes[at]! ^ 0xff;
    await fs.writeFile(file, bytes);
    expect(await problemOf(() => scanBackup(opener(file), "projects"))).toBe("damaged");
  });

  it("refuses a file that is not a backup", async () => {
    const file = path.join(dir, "notes.tar.gz");
    await fs.writeFile(file, "just some text, not gzip at all");
    expect(await problemOf(() => scanBackup(opener(file), "all"))).toBe("not_a_backup");
  });

  it("refuses a backup of a newer format with the update message", async () => {
    const file = path.join(dir, "b.tar.gz");
    await writeBackupFile(
      file,
      backupEntries(["projects"], project("alpha"), undefined, { format: 2 }),
    );
    expect(await problemOf(() => scanBackup(opener(file), "projects"))).toBe("format_too_new");
  });

  it("refuses a part the file does not hold", async () => {
    const file = path.join(dir, "b.tar.gz");
    await writeBackupFile(file, backupEntries(["projects"], project("alpha")));
    expect(await problemOf(() => scanBackup(opener(file), "traces"))).toBe("part_missing");
  });

  it("passes over entries it does not know", async () => {
    const file = path.join(dir, "b.tar.gz");
    await writeBackupFile(
      file,
      backupEntries(
        ["projects"],
        [
          { name: "notes/readme.txt", body: "hello" },
          ...project("alpha"),
          { name: "projects/alpha/extra.bin", body: "?" },
        ],
      ),
    );
    const scanned = await scanBackup(opener(file), "all");
    expect(scanned.request.projects).toEqual([{ id: "alpha", name: "alpha", ownerId: "admin" }]);
  });
});

describe("the version that made a backup", () => {
  it("is newer only by a higher number", () => {
    const newer = [
      ["0.2.22", "0.2.13"],
      ["0.2.10", "0.2.9"],
      ["1.0", "0.9.9"],
    ] as const;
    for (const [made, runs] of newer) {
      expect(isNewerVersion(made, runs), `${made} over ${runs}`).toBe(true);
      expect(isNewerVersion(runs, made), `${runs} over ${made}`).toBe(false);
    }
    for (const same of ["0.2.23", "0.2.23-beta.1", "0.2.23.0"])
      expect(isNewerVersion(same, "0.2.23"), same).toBe(false);
  });
});
