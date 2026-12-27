/**
 * An install as a transaction over the plugin prefix (install-transaction.ts, prefix-snapshot.ts):
 *
 * - Given an install rolled back, the prefix is as it was before: a package it added is gone, a
 *   half-unpacked one too, a stray archive and a staging directory go, the prefix's package.json
 *   and npm's lockfiles hold their old bytes, and nothing of the transaction is left.
 * - Given an upgrade rolled back — npm extracted the new version into a fresh directory and
 *   retired the old one — the old version is back, byte for byte.
 * - Given an install committed, its changes stand and nothing of the transaction is left.
 * - Given a server that stopped in the middle of an install, the next start puts the prefix back
 *   from what that install left, and says which install it was; one that had not touched the
 *   prefix yet, or had committed, leaves only its directory to clear.
 * - Given an install of this process still under way, a recovery leaves it alone.
 */
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  INSTALL_DIR,
  beginInstallTransaction,
  recoverInterruptedInstalls,
} from "../src/install-transaction.js";

import { restoreSnapshot } from "../src/prefix-snapshot.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => fs.rm(r, { recursive: true, force: true })));
});

/** A data root whose prefix holds `@acme/notes` 1.0.0, recorded the way npm records it. */
async function installedRoot(): Promise<{ root: string; prefix: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-rollback-"));
  roots.push(root);
  const prefix = path.join(root, "plugins");
  await writeTree(prefix, {
    "package.json": manifest({ "@acme/notes": "^1.0.0" }),
    "package-lock.json":
      '{"lockfileVersion":3,"packages":{"node_modules/@acme/notes":{"version":"1.0.0"}}}\n',
    "node_modules/.package-lock.json": '{"lockfileVersion":3,"v":"1.0.0"}\n',
    "node_modules/@acme/notes/package.json": '{"name":"@acme/notes","version":"1.0.0"}\n',
    "node_modules/@acme/notes/skills/notes/SKILL.md": "notes 1.0.0\n",
    "archives/acme-notes-1.0.0.tgz": "tarball 1.0.0",
  });
  return { root, prefix };
}

const manifest = (deps: Record<string, string>) =>
  `${JSON.stringify({ name: "penguin-plugins", private: true, version: "0.0.0", dependencies: deps }, null, 2)}\n`;

async function writeTree(dir: string, files: Record<string, string>): Promise<void> {
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(dir, ...rel.split("/"));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  }
}

/** Every file under `dir` (relative, POSIX), with its text. */
async function readTree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (at: string, rel: string) => {
    for (const entry of await fs.readdir(at, { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) await walk(path.join(at, entry.name), child);
      else out[child] = await fs.readFile(path.join(at, entry.name), "utf8");
    }
  };
  await walk(dir, "");
  return out;
}

/** A tree read without the transactions' own directory (their journals and snapshots). */
const withoutJournals = (tree: Record<string, string>) =>
  Object.fromEntries(Object.entries(tree).filter(([k]) => !k.startsWith(`${INSTALL_DIR}/`)));

/**
 * What `npm install @acme/notes@2.0.0 @acme/extra` does to the prefix, cut off partway: the old
 * version retired by a rename and the new one extracted fresh, a second package half-unpacked,
 * the manifests rewritten in place, a new archive and a staging directory written.
 */
async function npmUpgradeCutOff(prefix: string): Promise<void> {
  const notes = path.join(prefix, "node_modules", "@acme", "notes");
  await fs.rename(notes, path.join(prefix, "node_modules", "@acme", ".notes-Xyz12"));
  await writeTree(prefix, {
    "node_modules/@acme/notes/package.json": '{"name":"@acme/notes","version":"2.0.0"}\n',
    "node_modules/@acme/notes/skills/notes/SKILL.md": "notes 2.0.0\n",
    "node_modules/@acme/extra/package.json": '{"name":"@acme/extra","version":"1.0.0"}\n',
    "archives/acme-notes-2.0.0.tgz": "tarball 2.0.0",
    ".staging/abc/package/package.json": "{}",
  });
  await fs.writeFile(
    path.join(prefix, "package.json"),
    manifest({ "@acme/extra": "^1.0.0", "@acme/notes": "^2.0.0" }),
  );
  await fs.writeFile(
    path.join(prefix, "node_modules", ".package-lock.json"),
    '{"lockfileVersion":3,"v":"2.0.0"}\n',
  );
  await fs.rm(path.join(prefix, "node_modules", "@acme", ".notes-Xyz12"), {
    recursive: true,
    force: true,
  });
}

describe("an install rolled back", () => {
  it("leaves the prefix as it was: the upgrade's old version back, nothing it added left", async () => {
    const { root, prefix } = await installedRoot();
    const before = await readTree(prefix);
    const tx = await beginInstallTransaction(root, "run-rollback-1");
    await npmUpgradeCutOff(prefix);

    const report = await tx.rollback();
    expect(await readTree(prefix)).toEqual(before);
    expect(existsSync(path.join(prefix, INSTALL_DIR))).toBe(false);
    expect(report.removed).toEqual(["@acme/extra"]);
    expect(report.restored).toEqual(["@acme/notes"]);
  });

  it("can be begun again at once, and a second install lands", async () => {
    const { root, prefix } = await installedRoot();
    const first = await beginInstallTransaction(root, "run-again-1");
    await npmUpgradeCutOff(prefix);
    await first.rollback();

    const second = await beginInstallTransaction(root, "run-again-2");
    await npmUpgradeCutOff(prefix);
    await second.commit();
    const after = await readTree(prefix);
    expect(after["node_modules/@acme/notes/package.json"]).toContain('"2.0.0"');
    expect(after["node_modules/@acme/extra/package.json"]).toContain('"1.0.0"');
    expect(existsSync(path.join(prefix, INSTALL_DIR))).toBe(false);
  });
});

describe("an install committed", () => {
  it("keeps its changes, and leaves nothing of the transaction", async () => {
    const { root, prefix } = await installedRoot();
    const tx = await beginInstallTransaction(root, "run-commit-1");
    await npmUpgradeCutOff(prefix);
    const changed = withoutJournals(await readTree(prefix));
    await tx.commit();
    expect(await readTree(prefix)).toEqual(changed);
    expect(existsSync(path.join(prefix, INSTALL_DIR))).toBe(false);
  });
});

describe("an install a stopped server left behind", () => {
  /** The journal as another process — the server that stopped — wrote it. */
  const leftByAnotherProcess = async (prefix: string, run: string, state?: string) => {
    const file = path.join(prefix, INSTALL_DIR, run, "journal.json");
    const journal = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
    await fs.writeFile(
      file,
      JSON.stringify({ ...journal, process: "a-server-that-stopped", ...(state ? { state } : {}) }),
    );
  };

  it("is rolled back at the next start, which names the install", async () => {
    const { root, prefix } = await installedRoot();
    const before = await readTree(prefix);
    await beginInstallTransaction(root, "run-crash-1");
    await npmUpgradeCutOff(prefix);
    await leftByAnotherProcess(prefix, "run-crash-1");

    const recovered = await recoverInterruptedInstalls(root);
    expect(recovered.map((r) => r.run)).toEqual(["run-crash-1"]);
    expect(recovered[0]!.report?.removed).toEqual(["@acme/extra"]);
    expect(await readTree(prefix)).toEqual(before);
    expect(existsSync(path.join(prefix, INSTALL_DIR))).toBe(false);
  });

  it("can replay a restore interrupted before its journal closed", async () => {
    const { root, prefix } = await installedRoot();
    const marker = path.join(prefix, "installed-manifest.json");
    await fs.writeFile(marker, "previous");
    await beginInstallTransaction(root, "replay");
    await fs.unlink(marker);
    await fs.writeFile(marker, "candidate");
    await restoreSnapshot(
      prefix,
      path.join(prefix, INSTALL_DIR, "replay", "tree"),
      new Set([INSTALL_DIR]),
    );
    await leftByAnotherProcess(prefix, "replay");
    await recoverInterruptedInstalls(root);
    expect(await fs.readFile(marker, "utf8")).toBe("previous");
  });

  it("only has its directory cleared when it had committed", async () => {
    const { root, prefix } = await installedRoot();
    await beginInstallTransaction(root, "run-crash-2");
    await npmUpgradeCutOff(prefix);
    const changed = await readTree(prefix);
    await leftByAnotherProcess(prefix, "run-crash-2", "committed");

    const recovered = await recoverInterruptedInstalls(root);
    expect(recovered).toEqual([{ run: "run-crash-2", report: null }]);
    expect(await readTree(prefix)).toEqual(withoutJournals(changed));
  });

  it("leaves an install of this process under way alone", async () => {
    const { root, prefix } = await installedRoot();
    const tx = await beginInstallTransaction(root, "run-live-1");
    await npmUpgradeCutOff(prefix);
    expect(await recoverInterruptedInstalls(root)).toEqual([]);
    // Still its to roll back.
    await tx.rollback();
    expect((await readTree(prefix))["node_modules/@acme/notes/package.json"]).toContain('"1.0.0"');
  });
});
