import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openBareDatabase, runMigrationPacks, type Db } from "@prismshadow/penguin-library-db";
import { SCOPE_MIGRATION_PACK } from "../src/schema.js";
import { ScopeNodesRepo } from "../src/scope-nodes-repo.js";
import { encodeServerId, isValidServerIdText } from "../src/server-id.js";
import { ServerIdentityModule, serverIdPath } from "../src/server-identity.js";

const ID_A = encodeServerId(1n);
const ID_B = encodeServerId(2n);
const TS = "2026-01-01T00:00:00Z";
const INS_ID =
  "INSERT INTO scope_server_identity (singleton, server_id, created_at) VALUES (?, ?, ?)";
const SEL_ID = "SELECT server_id FROM scope_server_identity WHERE singleton = 1";
const c = (...pairs: [string, string][]) => pairs.map(([kind, id]) => ({ kind, id }));

describe("Scope SQLite persistence (BASE-01 ServerIdentity + ScopeNodesRepo)", () => {
  let baseDir = "";
  const openDbs: DatabaseSync[] = [];

  beforeAll(async () => {
    baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-scope-db-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      try {
        db.close();
      } catch {}
    }
  });
  afterAll(async () => {
    if (baseDir) await fsp.rm(baseDir, { recursive: true, force: true });
  });

  function openCase(name: string) {
    const root = path.join(baseDir, name);
    fs.mkdirSync(root, { recursive: true });
    const db = openBareDatabase(path.join(root, "web.db"));
    openDbs.push(db);
    runMigrationPacks(db, [SCOPE_MIGRATION_PACK]);
    const repo = new ScopeNodesRepo();
    Object.assign(repo, { db: db as unknown as Db });
    repo.setup();
    return { root, db, repo };
  }

  function bootId(db: DatabaseSync, root: string): string {
    const mod = new ServerIdentityModule();
    Object.assign(mod, { db: db as unknown as Db, dataRoot: { root } });
    mod.setup();
    return mod.identity.serverId;
  }

  it("mints <root>/server-id once on fresh root, keeps destination id on DB restore, and adopts existing file", () => {
    const { root, db } = openCase("fresh-root");
    const closeSpy = vi.spyOn(db, "close");
    const id = bootId(db, root);
    expect(isValidServerIdText(id)).toBe(true);
    expect(fs.readFileSync(serverIdPath(root), "utf8")).toBe(`${id}\n`);
    expect(db.prepare(SEL_ID).get()).toEqual({ server_id: id });
    expect(bootId(db, root)).toBe(id);
    expect(closeSpy).not.toHaveBeenCalled();
    expect(() => db.prepare(INS_ID).run(2, ID_B, TS)).toThrow();

    // DB copy/restore onto destination root keeps destination's <root>/server-id and warns.
    const dest = openCase("db-restore");
    fs.writeFileSync(serverIdPath(dest.root), `${ID_A}\n`, "utf8");
    dest.db.prepare(INS_ID).run(1, ID_B, TS);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(bootId(dest.db, dest.root)).toBe(ID_A);
    expect(fs.readFileSync(serverIdPath(dest.root), "utf8")).toBe(`${ID_A}\n`);
    expect(dest.db.prepare(SEL_ID).get()).toEqual({ server_id: ID_A });
    expect(warn).toHaveBeenCalledTimes(1);

    // Pre-existing valid <root>/server-id with fresh DB keeps file identity without rotation.
    const existing = openCase("existing-file");
    fs.writeFileSync(serverIdPath(existing.root), `${ID_B}\n`, "utf8");
    expect(bootId(existing.db, existing.root)).toBe(ID_B);
    expect(existing.db.prepare(SEL_ID).get()).toEqual({ server_id: ID_B });
  });

  it.each([
    ["malformed-file", null, "BAD!\n", /malformed/],
    ["unreadable-dir", null, "DIR", /unreadable/],
    ["db-ok-file-bad", ID_A, "BAD!\n", /malformed/],
    ["missing-on-known-db-marker", ID_A, null, /missing server-id.*prior server_id=/i],
  ] as const)(
    "fails closed on %s without minting or overwriting",
    (name, dbVal, fileVal, pattern) => {
      const { root, db } = openCase(name);
      if (dbVal !== null) db.prepare(INS_ID).run(1, dbVal, TS);
      if (fileVal === "DIR") fs.mkdirSync(serverIdPath(root));
      else if (fileVal !== null) fs.writeFileSync(serverIdPath(root), fileVal, "utf8");

      expect(() => bootId(db, root)).toThrow(pattern);
      const row = db.prepare(SEL_ID).get() as { server_id: string } | undefined;
      expect(row?.server_id ?? null).toBe(dbVal);
      if (fileVal === null) expect(fs.existsSync(serverIdPath(root))).toBe(false);
      else if (fileVal !== "DIR") expect(fs.readFileSync(serverIdPath(root), "utf8")).toBe(fileVal);
    },
  );

  it("fails closed when <root>/server-id is missing on a root that already has scope_inodes", () => {
    const { root, db, repo } = openCase("missing-with-inodes");
    repo.ensure(c(["project", "existing"]));
    expect(() => bootId(db, root)).toThrow(/missing server-id.*scope_inodes/i);
    expect(fs.existsSync(serverIdPath(root))).toBe(false);
  });

  it("runs ensure/unlink inside outer transactions via SAVEPOINT and rolls back atomically", () => {
    const { db, repo } = openCase("tx-rollback");
    const rootId = repo.root().id;
    const p1 = c(["org", "o1"], ["project", "p1"]);

    db.exec("BEGIN");
    const nested = repo.ensure(p1);
    expect(repo.walk(p1)?.id).toBe(nested.id);
    db.exec("ROLLBACK");
    expect(repo.walk(c(["org", "o1"]))).toBeNull();

    const live = repo.ensure(p1);
    db.exec("BEGIN");
    expect(repo.unlink(rootId, "org", "o1")?.deletedAt).not.toBeNull();
    expect(repo.walk(c(["org", "o1"]))).toBeNull();
    db.exec("ROLLBACK");
    expect(repo.walk(p1)?.id).toBe(live.id);

    db.exec(
      "CREATE TRIGGER fail_boom BEFORE INSERT ON scope_dentries WHEN NEW.slug = 'boom' BEGIN SELECT RAISE(ABORT, 'boom'); END;",
    );
    expect(() => repo.ensure(c(["org", "partial"], ["project", "boom"]))).toThrow(/boom/);
    expect(repo.walk(c(["org", "partial"]))).toBeNull();

    db.exec("BEGIN");
    const kept = repo.ensure(c(["org", "outer"]));
    expect(() => repo.ensure(c(["org", "inner"], ["project", "boom"]))).toThrow(/boom/);
    db.exec("COMMIT");
    expect(repo.walk(c(["org", "outer"]))?.id).toBe(kept.id);
    expect(repo.walk(c(["org", "inner"]))).toBeNull();
  });

  it("matches exact literal tombstoned slugs and handles path() depth > 32 + cycles", () => {
    const { db, repo } = openCase("vfs-edges");
    const rootId = repo.root().id;
    const slugs = ["a", "a:b", "a%b", "axb", "a_b", "Foo", "foo"];
    const ids = new Map<string, number>();
    for (const s of slugs) {
      const node = repo.ensure(c(["project", s]));
      ids.set(s, node.id);
      expect(repo.unlink(rootId, "project", s)?.deletedAt).not.toBeNull();
    }
    for (const s of slugs) {
      expect(repo.tombstonedIds("project", s)).toEqual([ids.get(s)!]);
    }

    const deep = Array.from({ length: 40 }, (_, i) => ({ kind: "dir", id: `d${i}` }));
    expect(repo.path(repo.ensure(deep).id)).toEqual(deep);

    const insI = db.prepare(
      "INSERT INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, 'dir', 1, ?)",
    );
    const insD = db.prepare(
      "INSERT INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, 'dir', ?, ?)",
    );
    const a = Number(insI.run("cyc:a", TS).lastInsertRowid);
    const b = Number(insI.run("cyc:b", TS).lastInsertRowid);
    insD.run(a, "b", b);
    insD.run(b, "a", a);
    expect(repo.path(a)).toBeNull();
  });

  it("retains distinct tombstone IDs for same-named descendants under deleted parents, without preserving post-unlink parent paths", () => {
    const { repo } = openCase("same-named-descendants");
    const rootId = repo.root().id;
    const childA = repo.ensure(c(["project", "p1"], ["agent", "shared"]));
    const childB = repo.ensure(c(["project", "p2"], ["agent", "shared"]));
    expect(childA.id).not.toBe(childB.id);
    expect(repo.path(childA.id)).toEqual(c(["project", "p1"], ["agent", "shared"]));
    expect(repo.path(childB.id)).toEqual(c(["project", "p2"], ["agent", "shared"]));

    expect(repo.unlink(rootId, "project", "p1")?.deletedAt).not.toBeNull();
    expect(repo.unlink(rootId, "project", "p2")?.deletedAt).not.toBeNull();

    // Unlink deletes dentry edges and does not store trash/path history: both tombstones stay
    // distinct by inode id, but neither has an attributable original parent path via path() or
    // tombstonedIds("agent", "shared").
    expect(repo.path(childA.id)).toBeNull();
    expect(repo.path(childB.id)).toBeNull();
    expect(repo.tombstonedIds("agent", "shared")).toEqual([childA.id, childB.id]);
  });
});
