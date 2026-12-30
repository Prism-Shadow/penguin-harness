/**
 * Offline admin-password reset: the full rescue round-trip (fresh initial password,
 * re-armed flag, cleared admin sessions, stored plaintext), the live-server refusal,
 * and the nothing-to-reset outcomes (no database — none created as a side effect —
 * and an unseeded database).
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/password.js";
import { ADMIN_USER_ID } from "../src/service.js";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { UsersRepo } from "@prismshadow/penguin-library-principal";
import { AUTH_SCHEMA } from "../src/schema.js";
import { AuthSessionsRepo } from "../src/repos/auth-sessions.js";
import { initialAdminPasswordPath } from "../src/initial-password.js";
import { serverLockPath } from "@prismshadow/penguin-library-cli/server-lock";
import { resetAdminPassword } from "../src/reset-admin-password.js";
import { makeTempRoot } from "./helpers.js";
import { wire } from "@prismshadow/penguin-core/kernel";

describe("resetAdminPassword", () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  async function tempRoot(): Promise<string> {
    const root = await makeTempRoot();
    roots.push(root);
    return root;
  }

  /** Seeds a web.db with the admin (password "old-password-1", already changed) plus a bystander user, each holding one login session. */
  async function seedDatabase(root: string): Promise<string> {
    const dbPath = path.join(root, "web.db");
    const db = openDatabase(dbPath, [AUTH_SCHEMA]);
    const users = wire(UsersRepo, { db: db });
    const createdAt = "2026-01-01T00:00:00.000Z";
    users.insert({
      userId: ADMIN_USER_ID,
      passwordHash: await hashPassword("old-password-1"),
      isAdmin: true,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt,
    });
    users.insert({
      userId: "alice",
      passwordHash: await hashPassword("alice-password-1"),
      isAdmin: false,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt,
    });
    const sessions = wire(AuthSessionsRepo, { db: db });
    const later = "2027-01-01T00:00:00.000Z";
    sessions.insert({
      tokenHash: "admin-session",
      userId: ADMIN_USER_ID,
      createdAt,
      expiresAt: later,
      amr: ["password"],
    });
    sessions.insert({
      tokenHash: "alice-session",
      userId: "alice",
      createdAt,
      expiresAt: later,
      amr: ["password"],
    });
    db.close();
    return dbPath;
  }

  it("returns the admin to the unclaimed state, producing no plaintext at all", async () => {
    const root = await tempRoot();
    const dbPath = await seedDatabase(root);
    // A plaintext an older build left behind must not survive the rescue.
    fs.writeFileSync(initialAdminPasswordPath(root), "penguin-0000\n");

    const result = await resetAdminPassword(root);
    expect(result).toEqual({ outcome: "reset" });
    // Nothing to write down and nothing left on disk: the next server start prints a
    // first-login link, and claiming it is what sets a real password.
    expect(fs.existsSync(initialAdminPasswordPath(root))).toBe(false);

    const db = openDatabase(dbPath, [AUTH_SCHEMA]);
    try {
      const admin = wire(UsersRepo, { db: db }).findById(ADMIN_USER_ID);
      expect(admin?.passwordIsInitial).toBe(true);
      // The old password no longer works, and the new one is a value nobody holds.
      expect(await verifyPassword("old-password-1", admin!.passwordHash)).toBe(false);
      // The admin's session rows are deleted; a bystander's are untouched.
      const sessions = wire(AuthSessionsRepo, { db: db });
      expect(sessions.findByTokenHash("admin-session")).toBeNull();
      expect(sessions.findByTokenHash("alice-session")).not.toBeNull();
      const alice = wire(UsersRepo, { db: db }).findById("alice");
      expect(await verifyPassword("alice-password-1", alice!.passwordHash)).toBe(true);
    } finally {
      db.close();
    }
  });

  it("refuses while a live server owns the data root and changes nothing", async () => {
    const root = await tempRoot();
    const dbPath = await seedDatabase(root);
    const srv = net.createServer();
    const port = await new Promise<number>((resolve) => {
      srv.listen(0, "127.0.0.1", () => resolve((srv.address() as net.AddressInfo).port));
    });
    try {
      // The lock's writer lives in the server package; this test writes the same JSON the
      // server's acquireServerLock would, at the path the CLI face's reader knows.
      fs.writeFileSync(
        serverLockPath(root),
        JSON.stringify({ pid: process.pid, port, startedAt: "2026-01-01T00:00:00Z" }) + "\n",
      );
      const result = await resetAdminPassword(root);
      expect(result).toMatchObject({ outcome: "server_running", lock: { port } });
      const db = openDatabase(dbPath, [AUTH_SCHEMA]);
      try {
        const admin = wire(UsersRepo, { db: db }).findById(ADMIN_USER_ID);
        expect(await verifyPassword("old-password-1", admin!.passwordHash)).toBe(true);
      } finally {
        db.close();
      }
      expect(fs.existsSync(initialAdminPasswordPath(root))).toBe(false);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it("reports a missing database without creating one", async () => {
    const root = await tempRoot();
    const dbPath = path.join(root, "web.db");
    const result = await resetAdminPassword(root);
    expect(result).toEqual({ outcome: "no_database", dbPath });
    expect(fs.existsSync(dbPath)).toBe(false);
  });

  it("reports an unseeded database (admin never created)", async () => {
    const root = await tempRoot();
    const db = openDatabase(path.join(root, "web.db"), [AUTH_SCHEMA]);
    db.close();
    expect(await resetAdminPassword(root)).toEqual({ outcome: "no_admin" });
  });
});
