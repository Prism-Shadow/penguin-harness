/**
 * Minting an API session while the server on the root is still starting (auth-token.ts's
 * mintApiTokenOnceSeeded, what `penguin auth token` runs): its port answers before it has
 * seeded the admin, and a controller asks the moment it answers. Liveness is the server's
 * own lock-file contract (src/lock.ts), so these cases stay with the server; the mint
 * itself — no_server, the clamp, the recorded `via`, the unopenable database — is covered
 * by the auth domain library's own auth-token.test.ts.
 *
 * - Given a live server that has not created its database yet, the mint waits through the
 *   database appearing and its schema being written, and returns a token once the seed lands.
 * - Given no live server, a root with no account fails at once, as it always has.
 * - Given a live server whose accounts do not include the one asked for, the mint fails at once.
 * - Given a live server that never seeds, the wait gives up at its bound, saying so.
 * - Given a server that exits while the mint waits, the wait ends with the ordinary answer.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { backup } from "node:sqlite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { mintApiTokenOnceSeeded } from "../src/auth-token.js";
import type { SeedWait } from "../src/auth-token.js";
import { openDatabase, openExistingDatabase } from "@prismshadow/penguin-library-db";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { acquireServerLock, releaseServerLock } from "../src/lock.js";
import { makeTempRoot } from "./helpers.js";

describe("minting while the server is still starting", () => {
  /**
   * The server's schema step, run once in memory, written out in one go and copied into each
   * case. A web.db the schema step writes statement by statement, and reopens in WAL mode on
   * every round of the wait, costs seconds of fsyncs and file churn on a Windows runner.
   */
  let schemaOnly: string;
  beforeAll(async () => {
    schemaOnly = path.join(await makeTempRoot(), "web.db");
    const schema = openDatabase(":memory:", [AUTH_SCHEMA]);
    try {
      await backup(schema, schemaOnly);
    } finally {
      schema.close();
    }
  });

  /** Listeners standing in for live servers' ports, closed after each case. */
  const listeners: net.Server[] = [];
  afterEach(async () => {
    await Promise.all(
      listeners.splice(0).map((srv) => new Promise<void>((resolve) => srv.close(() => resolve()))),
    );
  });

  /**
   * A lock the liveness probe accepts, as a server writes it the moment its port binds. Its
   * exit is the server's own: the lock removed, then the port closed (index.ts's shutdown).
   */
  async function liveServerOn(root: string): Promise<{ exit: () => Promise<void> }> {
    const srv = net.createServer();
    const port = await new Promise<number>((resolve) => {
      srv.listen(0, "127.0.0.1", () => resolve((srv.address() as net.AddressInfo).port));
    });
    listeners.push(srv);
    acquireServerLock(root, { pid: process.pid, port, startedAt: new Date().toISOString() });
    return {
      exit: () => {
        releaseServerLock(root);
        return new Promise<void>((resolve) => srv.close(() => resolve()));
      },
    };
  }

  /**
   * A clock that jumps on every sleep, so a wait of twenty seconds costs nothing. `onSleep` is
   * what the starting server gets done meanwhile; `oversleepMs` is a loaded machine's sleep
   * running long. The yield lets the liveness probe's socket events run.
   */
  function jumpingClock(
    opts: { onSleep?: (round: number) => void | Promise<void>; oversleepMs?: number } = {},
  ) {
    let now = 0;
    let rounds = 0;
    const wait: SeedWait = {
      now: () => now,
      sleep: async (ms) => {
        now += ms + (opts.oversleepMs ?? 0);
        await opts.onSleep?.(++rounds);
        await new Promise((resolve) => setImmediate(resolve));
      },
    };
    return { wait, waited: () => now };
  }

  /** The first thing a server creating web.db leaves on disk: an empty file, no tables yet. */
  const createBareFile = (dbPath: string) => fs.writeFileSync(dbPath, "");

  /** The server's schema step: tables created, no account in them yet. */
  const createSchema = (dbPath: string) => fs.copyFileSync(schemaOnly, dbPath);

  /** An account row, as the seed (or an admin adding a user) writes it, into a schema in place. */
  function addAccount(dbPath: string, userId: string): void {
    const db = openExistingDatabase(dbPath);
    try {
      wire(UsersRepo, { db: db }).insert({
        userId,
        passwordHash: "not-a-real-hash",
        isAdmin: userId === "admin",
        passwordIsInitial: true,
        displayName: null,
        avatar: null,
        createdAt: new Date().toISOString(),
      });
    } finally {
      db.close();
    }
  }

  it("a mint that arrives before the database exists waits for the seed, then returns a token", async () => {
    const root = await makeTempRoot();
    const dbPath = path.join(root, "web.db");
    await liveServerOn(root);
    const clock = jumpingClock({
      // What a fresh server does after its port binds: the file, then its schema, then the admin.
      onSleep: (round) => {
        if (round === 1) createBareFile(dbPath);
        if (round === 2) createSchema(dbPath);
        if (round === 3) addAccount(dbPath, "admin");
      },
    });
    const r = await mintApiTokenOnceSeeded(root, { dbPath }, clock.wait);
    expect(r).toMatchObject({ outcome: "minted", userId: "admin" });
  });

  it.each([
    ["has no web.db", (_dbPath: string) => {}, { outcome: "no_server" }],
    ["holds no account", createSchema, { outcome: "failed", detail: "no such account: admin" }],
  ])("with no live server, a root that %s fails at once", async (_case, prepare, expected) => {
    const root = await makeTempRoot();
    const dbPath = path.join(root, "web.db");
    prepare(dbPath);
    const clock = jumpingClock();
    expect(await mintApiTokenOnceSeeded(root, { dbPath }, clock.wait)).toEqual(expected);
    expect(clock.waited()).toBe(0);
  });

  it("a live server whose accounts do not include admin has been seeded already: the mint fails at once", async () => {
    const root = await makeTempRoot();
    const dbPath = path.join(root, "web.db");
    createSchema(dbPath);
    addAccount(dbPath, "alice");
    await liveServerOn(root);
    const clock = jumpingClock();
    expect(await mintApiTokenOnceSeeded(root, { dbPath }, clock.wait)).toEqual({
      outcome: "failed",
      detail: "no such account: admin",
    });
    expect(clock.waited()).toBe(0);
  });

  it("a live server that never seeds is waited for only so long, and the failure says it is still starting", async () => {
    const root = await makeTempRoot();
    const dbPath = path.join(root, "web.db");
    createSchema(dbPath);
    await liveServerOn(root);
    // Each sleep runs a few seconds long: the bound is on the clock, not on a count of rounds.
    const clock = jumpingClock({ oversleepMs: 3_000 });
    const r = await mintApiTokenOnceSeeded(root, { dbPath }, clock.wait);
    expect(r.outcome).toBe("failed");
    if (r.outcome !== "failed") return;
    expect(r.detail).toMatch(/not finished starting/);
    expect(r.detail).toContain("no such account: admin");
  });

  it("a server that exits while the mint waits ends the wait with the ordinary answer", async () => {
    const root = await makeTempRoot();
    const dbPath = path.join(root, "web.db");
    createSchema(dbPath);
    const server = await liveServerOn(root);
    const clock = jumpingClock({
      onSleep: async (round) => {
        if (round === 1) await server.exit();
      },
    });
    expect(await mintApiTokenOnceSeeded(root, { dbPath }, clock.wait)).toEqual({
      outcome: "failed",
      detail: "no such account: admin",
    });
  });
});
