/**
 * Concurrent writes during plugin installs.
 *
 * - Given two requests listing packages for other machines, when both arrive together, the
 *   Project retains both entries without a re-assembly.
 * - Given a local module whose boot fails, when another request lists a remote module while
 *   that boot runs, the rollback removes only the failed module.
 * - Given a busy prefix, when the waiting install is cancelled, it ends before the active
 *   transaction does. A subsequent writer still waits for the active transaction.
 * - Given a download in progress, when another install rolls back or the App re-assembles,
 *   the download keeps its bytes until it finishes and cleans up.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { expect, it } from "vitest";
import type { PluginTables } from "@prismshadow/penguin-core";
import { withPrefixLock } from "../src/install.js";
import {
  beginInstallTransaction,
  recoverInterruptedInstalls,
  withInstallDownload,
} from "../src/install-transaction.js";
import { pluginTableEdits, type PluginTablesDeps } from "../src/plugin-tables.js";

function project(apply: PluginTablesDeps["apply"]) {
  let tables: PluginTables = { all: {}, machines: {} };
  return () =>
    pluginTableEdits({
      root: "deployments",
      machineId: "this_machine_001",
      projectConfig: {
        getPluginTables: async () => tables,
        setPluginTables: async (_, next) => (tables = next),
      },
      apply,
      isLocked: async () => false,
    });
}

it("keeps simultaneous remote listings in one Project without reassembling", async () => {
  const editor = project(async () => {
    throw new Error("unexpected re-assembly");
  });
  await Promise.all([
    editor().list("demo", "@acme/notes", {}, "another_machine1"),
    editor().list("demo", "@acme/slides", {}, "another_machine2"),
  ]);
  expect((await editor().tablesOf("demo")).machines).toEqual({
    another_machine1: { "@acme/notes": {} },
    another_machine2: { "@acme/slides": {} },
  });
});

it("keeps a remote listing submitted while another install is being rolled back", async () => {
  let started!: () => void;
  const booting = new Promise<void>((resolve) => {
    started = resolve;
  });
  let fail!: () => void;
  const failed = new Promise<void>((resolve) => {
    fail = resolve;
  });
  const editor = project(async (change) => {
    await change.write();
    started();
    await failed;
    await change.undo();
    return false;
  });
  const local = editor().list("demo", "@acme/broken", {}, null);
  await booting;
  const remote = editor().list("demo", "@acme/notes", {}, "another_machine1");
  await setImmediate();
  fail();
  expect(await Promise.all([local, remote])).toEqual([false, true]);
  expect(await editor().tablesOf("demo")).toEqual({
    all: {},
    machines: { another_machine1: { "@acme/notes": {} } },
  });
});

it("cancels a waiting install immediately without letting the next one overtake a live writer", async () => {
  const prefix = "busy-prefix";
  const changes: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = withPrefixLock(prefix, async () => {
    await gate;
    changes.push("first");
  });
  const stop = new AbortController();
  const waiting = withPrefixLock(prefix, async () => changes.push("cancelled"), stop.signal);
  stop.abort();
  await expect(waiting).rejects.toMatchObject({ name: "InstallCancelled" });
  const next = withPrefixLock(prefix, async () => changes.push("next"));
  await setImmediate();
  expect(changes).toEqual([]);
  release();
  await Promise.all([first, next]);
  expect(changes).toEqual(["first", "next"]);
});

it("keeps a live download outside another install's rollback and cleans it up afterwards", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-download-"));
  try {
    await withInstallDownload(root, async (staging) => {
      await fs.mkdir(staging, { recursive: true });
      const file = path.join(staging, "notes.tgz");
      await fs.writeFile(file, "first");
      const other = await beginInstallTransaction(root, "other-install");
      await fs.appendFile(file, " second");
      await other.rollback();
      expect(await recoverInterruptedInstalls(root)).toEqual([]);
      expect(await fs.readFile(file, "utf8")).toBe("first second");
    });
    expect(await fs.readdir(path.join(root, "plugins"))).toEqual(["package.json"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
