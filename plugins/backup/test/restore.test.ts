/**
 * Restoring a data root from a backup (src/restore/, PRFC-0049), from backup files
 * built by hand and with a stand-in for web.db's half (the store) — never a real root:
 *
 * - A backup made on Windows under another user name restores here with every path it recorded
 *   under the old data root and the user's home folder given its place on this computer; Traces
 *   are left byte for byte, the database's paths go through the same mapping, and the moves are
 *   appended to the data root's relocation record, through which the paths Traces still hold are
 *   found.
 * - A data root that holds conversations is replaced and kept beside it, whole; an empty one is
 *   simply filled.
 * - A backup a newer build made — a newer format, or a database migration this build does not
 *   know — is refused, and so is a restore while a server holds the data root; nothing changes.
 *   A preview passes over the one server its caller names as the one it stops first.
 * - Secrets: a backup carrying them asks for the passphrase, refuses a wrong one, puts them back
 *   with the right one (files, TOML keys, the database's), and without one restores everything
 *   else and lists what to type in again. A backup without secrets restores as it is.
 * - A damaged backup stops before anything of the data root is touched.
 * - A restore cut short goes on from where it stopped when run again on the same backup.
 * - A Workspace the backup carried is placed where the mapping says, and kept inside the data
 *   root when that place already holds something.
 */
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isRelocated, readRelocations, relocatedPath } from "@prismshadow/penguin-core/data-root";
import { sealSecretsWithPassphrase } from "../src/format/index.js";
import {
  previewRestore,
  restoreDataRoot,
  RestoreError,
  type RestoreDatabaseWork,
  type RestoreStore,
} from "../src/restore/index.js";
import { manifestFor, writeArchive } from "./helpers/backup-archive.js";

let base: string;
let root: string;
let home: string;
let archive: string;

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-restore-"));
  root = path.join(base, "machine-b", "data");
  home = path.join(base, "home-bob");
  archive = path.join(base, "backup.tar.gz");
  await fs.mkdir(home, { recursive: true });
});

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

/** A store that records what the restore asked of the database. */
function fakeStore(opts: { fail?: boolean } = {}) {
  const calls: Array<{ dbPath: string; work: RestoreDatabaseWork; dbText: string }> = [];
  let fail = opts.fail === true;
  const store: RestoreStore = {
    knownMigrations: () => ["m1", "m2"],
    async finishDatabase(dbPath, work) {
      if (fail) {
        fail = false;
        throw new Error("the disk went away");
      }
      calls.push({ dbPath, work, dbText: await fs.readFile(dbPath, "utf8") });
      return { machines: ["build-box"] };
    },
  };
  return { store, calls };
}

const TRACE = '{"type":"session_meta","workspace":"C:\\\\Users\\\\alice\\\\code\\\\site"}\n';

const winRoot = "C:\\Users\\alice\\AppData\\Roaming\\PenguinHarness\\data";
const winHome = "C:\\Users\\alice";
const agent = "projects/default_project/agents/a1";

async function windowsBackup(extra: Partial<Parameters<typeof manifestFor>[0]> = {}) {
  await writeArchive(archive, {
    manifest: manifestFor({
      os: "win32",
      root: winRoot,
      home: winHome,
      workspaces: ["C:\\Users\\alice\\code\\site"],
      ...extra,
    }),
    data: {
      "projects/default_project/.project_config.toml": [
        "[defaults]",
        `workspace = "C:\\\\Users\\\\alice\\\\code\\\\site"`,
        `scratch = '${winRoot}\\projects\\default_project\\agents\\a1\\workspaces\\tmp-1'`,
        "",
      ].join("\n"),
      [`${agent}/traces/2026-12-01_s1.jsonl`]: TRACE,
      [`${agent}/workspaces/tmp-1/notes.md`]: "# notes\n",
      "web.db": "stand-in database",
    },
  });
}

describe("restoring a backup made on another system", () => {
  it("gives every recorded path its place on this computer and leaves the Traces as they were", async () => {
    await fs.mkdir(path.join(home, "code", "site"), { recursive: true });
    await windowsBackup();
    const { store, calls } = fakeStore();

    const report = await restoreDataRoot({ archive, root, store, appVersion: "0.2.22", home });

    const config = await fs.readFile(
      path.join(root, "projects", "default_project", ".project_config.toml"),
      "utf8",
    );
    // A basic (double-quoted) TOML string escapes a backslash as JSON does.
    expect(config).toContain(`workspace = ${JSON.stringify(path.join(home, "code", "site"))}`);
    expect(config).toContain(
      `scratch = '${path.join(root, "projects", "default_project", "agents", "a1", "workspaces", "tmp-1")}'`,
    );
    expect(
      await fs.readFile(
        path.join(root, ...agent.split("/"), "traces", "2026-12-01_s1.jsonl"),
        "utf8",
      ),
    ).toBe(TRACE);
    expect(
      await fs.readFile(
        path.join(root, ...agent.split("/"), "workspaces", "tmp-1", "notes.md"),
        "utf8",
      ),
    ).toBe("# notes\n");

    // The database's paths go through the same mapping.
    expect(calls).toHaveLength(1);
    const mapPath = calls[0]!.work.mapPath;
    expect(mapPath(`${winRoot}\\projects\\default_project`)).toBe(
      path.join(root, "projects", "default_project"),
    );
    expect(mapPath("c:/users/alice/code/site/src")).toBe(path.join(home, "code", "site", "src"));
    expect(mapPath("D:\\elsewhere")).toBeNull();

    // A path a Trace recorded there is found at its new place.
    expect(readRelocations(root).map((r) => r.from)).toEqual(["win32"]);
    expect(isRelocated(root, winRoot)).toBe(true);
    expect(relocatedPath(root, "C:\\Users\\alice\\code\\site")).toBe(
      path.join(home, "code", "site"),
    );

    expect(report.workspaces).toEqual([
      { from: "C:\\Users\\alice\\code\\site", to: path.join(home, "code", "site"), found: true },
    ]);
    expect(report.machines).toEqual(["build-box"]);
    expect(report.aside).toBeNull();
    expect(report.paused).toBe(true);
    const saved = JSON.parse(await fs.readFile(path.join(root, "restore-report.json"), "utf8"));
    expect(saved.source.os).toBe("win32");
    // Nothing of the restore's own is left beside the data root.
    expect((await fs.readdir(path.dirname(root))).sort()).toEqual(["data"]);
  });

  it("follows the person's mapping, and leaves out a Workspace mapped to nothing", async () => {
    await windowsBackup();
    const { store } = fakeStore();
    const elsewhere = path.join(base, "sites", "main");

    const plan = await previewRestore({ archive, root, store, appVersion: "0.2.22", home });
    expect(plan.workspaces).toEqual([
      {
        from: "C:\\Users\\alice\\code\\site",
        suggested: path.join(home, "code", "site"),
        packed: false,
      },
    ]);

    const report = await restoreDataRoot({
      archive,
      root,
      store,
      appVersion: "0.2.22",
      home,
      map: { "C:\\Users\\alice\\code\\site": elsewhere },
    });
    const config = await fs.readFile(
      path.join(root, "projects", "default_project", ".project_config.toml"),
      "utf8",
    );
    expect(config).toContain(`workspace = ${JSON.stringify(elsewhere)}`);
    expect(report.workspaces).toEqual([
      { from: "C:\\Users\\alice\\code\\site", to: elsewhere, found: false },
    ]);
  });
});

describe("a restore into the same place", () => {
  it("says the data root did not move, and still maps a Workspace that did", async () => {
    const oldSite = path.join(base, "old-site");
    await writeArchive(archive, {
      manifest: manifestFor({ os: process.platform, root, home, workspaces: [oldSite] }),
      data: {
        "projects/default_project/.project_config.toml": "",
        [`${agent}/traces/s.jsonl`]: "{}\n",
      },
    });
    const site = path.join(base, "site");
    await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
      home,
      map: { [oldSite]: site },
    });
    expect(isRelocated(root, root)).toBe(false);
    expect(relocatedPath(root, path.join(oldSite, "index.html"))).toBe(
      path.join(site, "index.html"),
    );
  });
});

describe("replacing what is there", () => {
  async function linuxBackup() {
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/home/alice/.penguin/data", home: "/home/alice" }),
      data: { [`${agent}/traces/new.jsonl`]: "{}\n" },
    });
  }

  it("keeps a data root that holds conversations beside the restored one, whole", async () => {
    await fs.mkdir(path.join(root, ...agent.split("/"), "traces"), { recursive: true });
    await fs.writeFile(path.join(root, "projects", "default_project", ".project_config.toml"), "");
    await fs.writeFile(path.join(root, ...agent.split("/"), "traces", "old.jsonl"), "old\n");
    await linuxBackup();
    const { store } = fakeStore();

    const plan = await previewRestore({ archive, root, store, appVersion: "0.2.22", home });
    expect(plan.existing).toBe("in_use");

    const at = new Date(2026, 11, 14, 9, 30, 5);
    const report = await restoreDataRoot({
      archive,
      root,
      store,
      appVersion: "0.2.22",
      home,
      now: () => at,
    });

    expect(report.aside).toBe(`${root}.before-restore-20261214-093005`);
    expect(
      await fs.readFile(
        path.join(report.aside!, ...agent.split("/"), "traces", "old.jsonl"),
        "utf8",
      ),
    ).toBe("old\n");
    expect(await fs.readdir(path.join(root, ...agent.split("/"), "traces"))).toEqual(["new.jsonl"]);
  });

  it("fills an empty data root without moving anything aside", async () => {
    await fs.mkdir(root, { recursive: true });
    await linuxBackup();
    const report = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
      home,
    });
    expect(report.aside).toBeNull();
    expect((await fs.readdir(path.dirname(root))).sort()).toEqual(["data"]);
  });
});

describe("what a restore refuses", () => {
  async function seedRoot() {
    await fs.mkdir(path.join(root, ...agent.split("/"), "traces"), { recursive: true });
    await fs.writeFile(path.join(root, ...agent.split("/"), "traces", "old.jsonl"), "old\n");
  }

  async function unchanged() {
    expect(await fs.readdir(path.dirname(root))).toEqual(["data"]);
    expect(
      await fs.readFile(path.join(root, ...agent.split("/"), "traces", "old.jsonl"), "utf8"),
    ).toBe("old\n");
  }

  it("refuses a backup in a newer format, changing nothing", async () => {
    await seedRoot();
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/r", home: "/h", format: 2, version: "0.3.0" }),
      data: { "x.txt": "x" },
    });
    const err = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RestoreError);
    expect((err as RestoreError).code).toBe("format_too_new");
    expect((err as RestoreError).message).toContain("0.3.0");
    await unchanged();
  });

  it("refuses a backup whose database a newer build migrated, changing nothing", async () => {
    await seedRoot();
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/r", home: "/h", migrations: ["m1", "m2", "m3-from-later"] }),
      data: { "x.txt": "x" },
    });
    const err = await previewRestore({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
    }).catch((e: unknown) => e);
    expect((err as RestoreError).code).toBe("database_too_new");
    await unchanged();
  });

  it("refuses while a server holds the data root", async () => {
    await seedRoot();
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/r", home: "/h" }),
      data: { "x.txt": "x" },
    });
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as net.AddressInfo).port;
    await fs.writeFile(path.join(root, "server.lock"), JSON.stringify({ pid: process.pid, port }));
    try {
      const err = await restoreDataRoot({
        archive,
        root,
        store: fakeStore().store,
        appVersion: "0.2.22",
      }).catch((e: unknown) => e);
      expect((err as RestoreError).code).toBe("server_holds_root");
      // The desktop app previews while its own server still runs, naming it as the one it stops
      // first: that server is passed over, any other still refuses.
      const plan = await previewRestore({
        archive,
        root,
        store: fakeStore().store,
        appVersion: "0.2.22",
        stopping: process.pid,
      });
      expect(plan.aside).not.toBeNull();
      const other = await previewRestore({
        archive,
        root,
        store: fakeStore().store,
        appVersion: "0.2.22",
        stopping: process.pid + 1,
      }).catch((e: unknown) => e);
      expect((other as RestoreError).code).toBe("server_holds_root");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await fs.rm(path.join(root, "server.lock"));
    await unchanged();
  });

  it("stops at a damaged backup before touching the data root", async () => {
    await seedRoot();
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/r", home: "/h" }),
      data: { "x.txt": "x" },
      wrongChecksum: "data/x.txt",
    });
    const err = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
    }).catch((e: unknown) => e);
    expect((err as RestoreError).code).toBe("damaged");
    await unchanged();
  });

  it("refuses a file that is not a backup", async () => {
    await fs.writeFile(archive, "not a backup at all");
    const err = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
    }).catch((e: unknown) => e);
    expect((err as RestoreError).code).toBe("not_a_backup");
  });
});

describe("secrets", () => {
  const vault = `${agent}/agent_state/.vault.toml`;
  const config = "projects/default_project/.project_config.toml";

  async function backupWithSecrets(passphrase: string) {
    const secrets = await sealSecretsWithPassphrase(
      {
        records: [
          {
            kind: "file",
            path: vault,
            value: Buffer.from('GITHUB_TOKEN = "ghp-1"\n').toString("base64"),
          },
          { kind: "toml", path: config, key: ["providers", "openai", "api_key"], value: "sk-1" },
          {
            kind: "db",
            table: "messaging_bindings",
            key: { session_id: "s1", channel: "telegram" },
            column: "config_json",
            field: "botToken",
            value: "bot-1",
          },
        ],
      },
      passphrase,
    );
    await writeArchive(archive, {
      manifest: manifestFor({
        root: "/home/alice/.penguin/data",
        home: "/home/alice",
        secrets: "encrypted",
        secretPlaces: [vault, `${config}: providers.openai.api_key`, "messaging bot (telegram)"],
      }),
      data: {
        [config]: '[providers.openai]\nbase_url = "https://api.example.com/v1"\n',
        [`${agent}/agent_state/notes.md`]: "hi\n",
        "web.db": "stand-in database",
      },
      secrets,
    });
  }

  it("asks for the passphrase, and refuses a wrong one without changing anything", async () => {
    await backupWithSecrets("correct horse");
    const { store } = fakeStore();
    const asked = await restoreDataRoot({ archive, root, store, appVersion: "0.2.22" }).catch(
      (e: unknown) => e,
    );
    expect((asked as RestoreError).code).toBe("passphrase_required");
    const wrong = await restoreDataRoot({
      archive,
      root,
      store,
      appVersion: "0.2.22",
      passphrase: "battery staple",
    }).catch((e: unknown) => e);
    expect((wrong as RestoreError).code).toBe("wrong_passphrase");
    expect(await fs.readdir(path.dirname(root)).catch(() => [])).not.toContain("data");
  });

  it("puts every secret back with the right passphrase", async () => {
    await backupWithSecrets("correct horse");
    const { store, calls } = fakeStore();
    const report = await restoreDataRoot({
      archive,
      root,
      store,
      appVersion: "0.2.22",
      passphrase: "correct horse",
    });
    const vaultFile = path.join(root, ...vault.split("/"));
    expect(await fs.readFile(vaultFile, "utf8")).toBe('GITHUB_TOKEN = "ghp-1"\n');
    if (process.platform !== "win32") expect((await fs.stat(vaultFile)).mode & 0o777).toBe(0o600);
    const text = await fs.readFile(path.join(root, ...config.split("/")), "utf8");
    expect(text).toContain('api_key = "sk-1"');
    expect(text).toContain('base_url = "https://api.example.com/v1"');
    expect(calls[0]!.work.secrets).toEqual([
      expect.objectContaining({ table: "messaging_bindings", field: "botToken", value: "bot-1" }),
    ]);
    expect(report.secrets).toBe("restored");
    expect(report.missingSecrets).toEqual([]);
  });

  it("restores everything else without the secrets, and lists what to type in again", async () => {
    await backupWithSecrets("correct horse");
    const { store, calls } = fakeStore();
    const report = await restoreDataRoot({
      archive,
      root,
      store,
      appVersion: "0.2.22",
      skipSecrets: true,
    });
    expect(
      await fs.readFile(path.join(root, ...agent.split("/"), "agent_state", "notes.md"), "utf8"),
    ).toBe("hi\n");
    await expect(fs.access(path.join(root, ...vault.split("/")))).rejects.toThrow();
    expect(calls[0]!.work.secrets).toEqual([]);
    expect(report.secrets).toBe("skipped");
    expect(report.missingSecrets).toHaveLength(3);
  });

  it("restores a backup made without secrets as it is", async () => {
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/home/alice/.penguin/data", home: "/home/alice" }),
      data: { [`${agent}/agent_state/notes.md`]: "hi\n" },
    });
    const report = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
    });
    expect(report.secrets).toBe("none");
  });
});

describe("a restore cut short", () => {
  it("goes on from where it stopped when run again on the same backup", async () => {
    await fs.mkdir(path.join(root, ...agent.split("/"), "traces"), { recursive: true });
    await fs.writeFile(path.join(root, ...agent.split("/"), "traces", "old.jsonl"), "old\n");
    await writeArchive(archive, {
      manifest: manifestFor({ root: "/home/alice/.penguin/data", home: "/home/alice" }),
      data: { [`${agent}/traces/new.jsonl`]: "{}\n", "web.db": "stand-in database" },
    });
    const broken = fakeStore({ fail: true });
    await expect(
      restoreDataRoot({ archive, root, store: broken.store, appVersion: "0.2.22" }),
    ).rejects.toThrow("the disk went away");
    // The data root is as it was.
    expect(await fs.readdir(path.join(root, ...agent.split("/"), "traces"))).toEqual(["old.jsonl"]);

    const steps: string[] = [];
    const report = await restoreDataRoot({
      archive,
      root: root,
      store: broken.store,
      appVersion: "0.2.22",
      onProgress: (p) => {
        if (!steps.includes(p.step)) steps.push(p.step);
      },
    });
    expect(steps).not.toContain("unpack");
    expect(await fs.readdir(path.join(root, ...agent.split("/"), "traces"))).toEqual(["new.jsonl"]);
    expect(report.aside).not.toBeNull();
    expect((await fs.readdir(path.dirname(root))).filter((n) => n.includes("restoring"))).toEqual(
      [],
    );
  });
});

describe("Workspaces the backup carried", () => {
  it("places one where the mapping says, and keeps it inside the data root when that place is taken", async () => {
    await writeArchive(archive, {
      manifest: manifestFor({
        root: "/home/alice/.penguin/data",
        home: "/home/alice",
        workspaces: ["/home/alice/code/site", "/home/alice/code/blog"],
        external: [
          { n: 0, path: "/home/alice/code/site" },
          { n: 1, path: "/home/alice/code/blog" },
        ],
      }),
      data: { [`${agent}/traces/s.jsonl`]: "{}\n" },
      external: { 0: { "index.html": "<p>site</p>" }, 1: { "post.md": "# post" } },
    });
    // The blog's place on this computer already holds something.
    await fs.mkdir(path.join(home, "code", "blog"), { recursive: true });
    await fs.writeFile(path.join(home, "code", "blog", "mine.md"), "mine");

    const report = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
      home,
    });

    expect(await fs.readFile(path.join(home, "code", "site", "index.html"), "utf8")).toBe(
      "<p>site</p>",
    );
    expect(await fs.readdir(path.join(home, "code", "blog"))).toEqual(["mine.md"]);
    const kept = report.external.find((e) => e.from === "/home/alice/code/blog")!;
    expect(kept.keptInside).toBe(true);
    expect(kept.to.startsWith(root)).toBe(true);
    // Its folder keeps the name it had, so the sidebar shows "blog" and not a number.
    expect(path.basename(kept.to)).toBe("blog");
    expect(await fs.readFile(path.join(kept.to, "post.md"), "utf8")).toBe("# post");
  });

  it("keeps a Windows Workspace that has no place here under its own folder name", async () => {
    await writeArchive(archive, {
      manifest: manifestFor({
        os: "win32",
        root: "C:\\Users\\alice\\.penguin\\data",
        home: "C:\\Users\\alice",
        workspaces: ["D:\\Projects\\Shop App"],
        external: [{ n: 0, path: "D:\\Projects\\Shop App" }],
      }),
      data: { [`${agent}/traces/s.jsonl`]: "{}\n" },
      external: { 0: { "README.md": "# shop" } },
    });
    const report = await restoreDataRoot({
      archive,
      root,
      store: fakeStore().store,
      appVersion: "0.2.22",
      home,
    });
    const [kept] = report.external;
    expect(kept!.keptInside).toBe(true);
    expect(path.basename(kept!.to)).toBe("Shop App");
    expect(await fs.readFile(path.join(kept!.to, "README.md"), "utf8")).toBe("# shop");
  });
});
