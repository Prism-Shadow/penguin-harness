import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { applySchemas } from "@prismshadow/penguin-library-db";
import { Directory, SCOPE_SCHEMA, ScopeNodesRepo } from "@prismshadow/penguin-library-scope";
import { MachineScopes } from "@prismshadow/penguin-library-machine/machine-scopes";

function openScopeRepo(dbPath: string): { db: DatabaseSync; repo: ScopeNodesRepo } {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  applySchemas(db, [SCOPE_SCHEMA]);
  const repo = new ScopeNodesRepo();
  Object.defineProperty(repo, "db", { value: db, configurable: true });
  repo.setup();
  return { db, repo };
}

describe("MachineScopes over SQLite WAL ScopeNodes", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("persists stable scopeId <-> machineId mappings across restarts and hot swaps without drift", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "machine-scopes-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "web.db");

    const boot1 = openScopeRepo(dbPath);
    const scopes1 = new MachineScopes(boot1.repo, "own-server-id", ["remote-a"]);
    const localId1 = scopes1.localScopeId();
    const remoteA1 = scopes1.scopeIdForMachine("remote-a");
    const remoteB1 = scopes1.scopeIdForMachine("remote-b");

    expect(new Set([localId1, remoteA1, remoteB1]).size).toBe(3);
    expect(scopes1.resolveScopeId(localId1)).toEqual({
      scopeId: localId1,
      machineId: null,
      local: true,
    });
    expect(scopes1.resolveScopeId(remoteA1)).toEqual({
      scopeId: remoteA1,
      machineId: "remote-a",
      local: false,
    });
    boot1.db.close();

    // Simulated restart / hot swap on the same web.db: IDs must remain identical.
    const boot2 = openScopeRepo(dbPath);
    const scopes2 = new MachineScopes(boot2.repo, "own-server-id");
    expect(scopes2.localScopeId()).toBe(localId1);
    expect(scopes2.scopeIdForMachine("remote-a")).toBe(remoteA1);
    expect(scopes2.resolveScopeId(remoteB1)).toEqual({
      scopeId: remoteB1,
      machineId: "remote-b",
      local: false,
    });
    boot2.db.close();
  });

  it("ignores non-machine ScopeNodes inodes and invalid scopeId values", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "machine-scopes-"));
    tempDirs.push(dir);
    const { db, repo } = openScopeRepo(path.join(dir, "web.db"));
    try {
      const projectInode = repo.register("projects", new Directory()).create("proj-1");
      const scopes = new MachineScopes(repo, "own-server-id");
      expect(scopes.resolveScopeId(projectInode.id)).toBeNull();
      expect(scopes.resolveScopeId(repo.root().id)).toBeNull();
      expect(scopes.resolveScopeId(0)).toBeNull();
      expect(scopes.resolveScopeId(-1)).toBeNull();
      expect(scopes.resolveScopeId(999_999)).toBeNull();
    } finally {
      db.close();
    }
  });
});
