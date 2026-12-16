import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openBareDatabase, type Db } from "@prismshadow/penguin-library-db";
import { SCOPE_SCHEMA_SQL } from "../src/schema.js";
import { ScopeNodesRepo } from "../src/scope-nodes-repo.js";
import { encodeServerId, isValidServerIdText } from "../src/server-id.js";
import { ServerIdentityModule, serverIdPath } from "../src/server-identity.js";

const ID_A = encodeServerId(1n);
const ID_B = encodeServerId(2n);
const TS = "2026-01-01T00:00:00Z";
const INS_ID =
  "INSERT INTO scope_server_identity (singleton, server_id, created_at) VALUES (?, ?, ?)";
const SEL_ID = "SELECT server_id FROM scope_server_identity WHERE singleton = 1";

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
    db.exec(SCOPE_SCHEMA_SQL);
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
    repo.ensure(["existing"]);
    expect(() => bootId(db, root)).toThrow(/missing server-id.*scope_inodes/i);
    expect(fs.existsSync(serverIdPath(root))).toBe(false);
  });

  it("round-trips ordinary paths and rejects invalid names without creating prefixes", () => {
    const { repo } = openCase("paths");
    const root = repo.root();
    expect(repo.walk([])).toEqual(root);
    expect(repo.ensure([])).toEqual(root);
    expect(repo.path(root.id)).toEqual([]);
    const names = ["docs", "Drafts", "notes.txt"] as const;
    const node = repo.ensure(names);
    expect(repo.walk(names)).toEqual(node);
    expect(repo.path(node.id)).toEqual(names);
    expect(repo.walk(["docs", "drafts", "notes.txt"])).toBeNull();
    for (const name of ["", ".", "..", "a/b", "a\0b", "\uD800"]) {
      expect(() => repo.ensure(["partial", name])).toThrow();
      expect(repo.walk(["partial"])).toBeNull();
      expect(() => repo.walk(["partial", name])).toThrow();
      expect(() => repo.unlink(root.id, name)).toThrow();
      expect(() => repo.tombstonedIds(root.id, name)).toThrow();
    }
  });

  it("runs ensure/unlink inside outer transactions via SAVEPOINT and rolls back atomically", () => {
    const { db, repo } = openCase("tx-rollback");
    const rootId = repo.root().id;
    const p1 = ["o1", "p1"];

    db.exec("BEGIN");
    const nested = repo.ensure(p1);
    expect(repo.walk(p1)?.id).toBe(nested.id);
    db.exec("ROLLBACK");
    expect(repo.walk(["o1"])).toBeNull();

    const live = repo.ensure(p1);
    db.exec("BEGIN");
    expect(repo.unlink(rootId, "o1")?.deletedAt).not.toBeNull();
    expect(repo.walk(["o1"])).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM scope_trash").get()).toEqual({ n: 1 });
    db.exec("ROLLBACK");
    expect(repo.walk(p1)?.id).toBe(live.id);
    expect(db.prepare("SELECT COUNT(*) AS n FROM scope_trash").get()).toEqual({ n: 0 });

    db.exec(
      "CREATE TRIGGER fail_boom BEFORE INSERT ON scope_dentries WHEN NEW.name = 'boom' BEGIN SELECT RAISE(ABORT, 'boom'); END;",
    );
    expect(() => repo.ensure(["partial", "boom"])).toThrow(/boom/);
    expect(repo.walk(["partial"])).toBeNull();

    db.exec("BEGIN");
    const kept = repo.ensure(["outer"]);
    expect(() => repo.ensure(["inner", "boom"])).toThrow(/boom/);
    db.exec("COMMIT");
    expect(repo.walk(["outer"])?.id).toBe(kept.id);
    expect(repo.walk(["inner"])).toBeNull();
  });

  it("matches exact literal tombstoned names and handles path() depth > 32 + cycles", () => {
    const { db, repo } = openCase("vfs-edges");
    const rootId = repo.root().id;
    const names = ["a", "a:b", "a%b", "axb", "a_b", "Foo", "foo"];
    const ids = new Map<string, number>();
    for (const s of names) {
      const node = repo.ensure([s]);
      ids.set(s, node.id);
      expect(repo.unlink(rootId, s)?.deletedAt).not.toBeNull();
    }
    for (const s of names) {
      expect(repo.tombstonedIds(rootId, s)).toEqual([ids.get(s)!]);
    }

    const deep = Array.from({ length: 40 }, (_, i) => `d${i}`);
    expect(repo.path(repo.ensure(deep).id)).toEqual(deep);

    const insI = db.prepare("INSERT INTO scope_inodes (uid, nlink, created_at) VALUES (?, 1, ?)");
    const insD = db.prepare(
      "INSERT INTO scope_dentries (parent_id, name, target_id) VALUES (?, ?, ?)",
    );
    const a = Number(insI.run("cyc:a", TS).lastInsertRowid);
    const b = Number(insI.run("cyc:b", TS).lastInsertRowid);
    insD.run(a, "b", b);
    insD.run(b, "a", a);
    expect(repo.path(a)).toBeNull();
  });

  it("moves only the unlinked entry to logical trash, isolating detached subtrees without affecting live siblings or recreated names", () => {
    const { db, repo } = openCase("logical-trash");
    const rootId = repo.root().id;
    const p1 = repo.ensure(["p1"]);
    const childA = repo.ensure(["p1", "shared"]);
    const leafA = repo.ensure(["p1", "shared", "s1"]);
    const p2 = repo.ensure(["p2"]);
    const childB = repo.ensure(["p2", "shared"]);

    expect(repo.unlink(rootId, "p1", TS)?.deletedAt).toBe(TS);

    // Detached subtree stays intact in storage, but is unreachable and immutable via stale IDs.
    expect(
      db.prepare("SELECT target_id FROM scope_dentries WHERE parent_id = ?").all(p1.id),
    ).toEqual([{ target_id: childA.id }]);
    expect(repo.walk(["p1"])).toBeNull();
    for (const id of [p1.id, childA.id, leafA.id]) {
      expect(repo.path(id)).toBeNull();
      expect(repo.subtreeIds(id)).toEqual([]);
    }
    expect(repo.unlink(p1.id, "shared")).toBeNull();
    expect(repo.unlink(childA.id, "s1")).toBeNull();
    expect(repo.tombstonedIds(rootId, "p1")).toEqual([p1.id]);
    expect(repo.tombstonedIds(p1.id, "shared")).toEqual([]);

    // Unrelated same-named child stays live; recreating the old name yields a distinct live inode.
    expect(repo.path(childB.id)).toEqual(["p2", "shared"]);
    expect(repo.subtreeIds(p2.id)).toEqual([p2.id, childB.id]);

    expect(repo.unlink(p2.id, "shared")?.id).toBe(childB.id);
    expect(repo.tombstonedIds(p2.id, "shared")).toEqual([childB.id]);
    expect(repo.tombstonedIds(p1.id, "shared")).toEqual([]);

    const p1New = repo.ensure(["p1"]);
    expect(p1New.id).not.toBe(p1.id);
    expect(repo.path(p1New.id)).toEqual(["p1"]);
    expect(repo.tombstonedIds(rootId, "p1")).toEqual([p1.id]);
    expect(repo.unlink(rootId, "p1")?.deletedAt).not.toBeNull();
    expect(repo.tombstonedIds(rootId, "p1")).toEqual([p1.id, p1New.id]);
  });
});
