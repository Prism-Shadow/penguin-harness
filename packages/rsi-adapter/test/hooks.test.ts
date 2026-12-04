/**
 * Hook install/status/uninstall against a real hooks.json on disk.
 *
 * - Installing into a missing file creates it, records an originally absent config, and reports
 *   `pending_trust` until the host trusts the handler.
 * - Installing into a file with user entries keeps every entry, unknown field and the order; a
 *   retry with the same id and event is a no-op; the same id with another event is refused.
 * - A dry run reports the change without writing the file or creating a ledger row.
 * - Uninstalling an untouched file restores the backup byte for byte (or removes a file this
 *   install created); uninstalling after a user edit removes only the marked handler.
 * - Status maps untrusted/modified to pending_trust + trust_hook, a matching trusted_hash to
 *   active, a disabled entry to broken, and an unknown id to hook_not_found.
 * - A crash between the intent row and the rename is settled from the disk digest.
 * - A failed install restores the original bytes through an atomic rename.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RsiError } from "@prismshadow/rsi-protocol";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import {
  createCodexHooks,
  hasHookMarker,
  readTrustedHashes,
  shimHandlerCommand,
  type HookLister,
} from "../src/drivers/codex/hooks.js";

const SOURCE = "src-1";

function handlerFor(hookId: string) {
  return {
    command: `node /opt/rsi/bin.js hook --hook-id ${hookId} --source-id ${SOURCE} --state-dir /state`,
    commandWindows: `"C:\\Program Files\\nodejs\\node.exe" "C:\\rsi\\bin.js" hook --hook-id ${hookId} --source-id ${SOURCE}`,
  };
}

/** Builds a lister answering one hooks/list result; records whether it was closed. */
function lister(...results: unknown[]): () => Promise<HookLister> {
  let index = 0;
  return async () => {
    const result = results[Math.min(index++, results.length - 1)];
    return { listHooks: async () => result, close: async () => undefined };
  };
}

const liveHook = (overrides: Record<string, unknown> = {}) => ({
  key: "/home/dev/.codex/hooks.json:stop:0:0",
  eventName: "stop",
  command: `node /opt/rsi/bin.js hook --hook-id stop --source-id ${SOURCE} --state-dir /state`,
  currentHash: "sha256:abc",
  trustStatus: "untrusted",
  enabled: true,
  isManaged: false,
  errors: [],
  ...overrides,
});

describe("Codex hook lifecycle", () => {
  let root: string;
  let codexHome: string;
  let stateDir: string;
  let hooksFile: string;
  let tomlFile: string;
  let db: AdapterDatabase;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-hooks-"));
    codexHome = path.join(root, "codex");
    stateDir = path.join(root, "state");
    hooksFile = path.join(codexHome, "hooks.json");
    tomlFile = path.join(codexHome, "config.toml");
    await mkdir(codexHome, { recursive: true });
    db = openAdapterDatabase(stateDir);
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  function make(overrides: Partial<Parameters<typeof createCodexHooks>[0]> = {}) {
    return createCodexHooks({
      db,
      sourceId: SOURCE,
      stateDir,
      codexHome,
      buildHandler: handlerFor,
      now: () => new Date("2026-12-02T10:00:00.000Z"),
      ...overrides,
    });
  }

  it("creates the file, records the absent original and reports pending_trust", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    const result = await hooks.install({
      hook_id: "stop",
      event: "Stop",
      delivery: { mode: "local_buffer" },
    });

    expect(result).toMatchObject({ changed: true, dry_run: false });
    expect(result.hook.status).toBe("pending_trust");
    expect(result.hook.trust_status).toBe("untrusted");
    expect(result.hook.action_required).toBe("trust_hook");
    expect(result.hook.installed_paths).toEqual([hooksFile]);
    const written = JSON.parse(await readFile(hooksFile, "utf8"));
    expect(written.hooks.Stop.at(-1).hooks.at(-1)).toMatchObject({
      type: "command",
      command: handlerFor("stop").command,
      commandWindows: handlerFor("stop").commandWindows,
    });
    const row = db.queue.getHook("stop");
    expect(row).toMatchObject({ stage: "installed", configBeforeAbsent: true, backupPath: null });
    expect(row?.trustKey).toBe(`${hooksFile}:stop:0:0`);
  });

  it("keeps user entries, unknown fields and order while appending", async () => {
    const userDoc = {
      version: 3,
      hooks: {
        Stop: [{ matcher: "x", hooks: [{ type: "command", command: "user-stop" }] }],
        SessionEnd: [{ hooks: [{ type: "command", command: "user-end" }] }],
      },
      extra: { keep: true },
    };
    await writeFile(hooksFile, `${JSON.stringify(userDoc, null, 2)}\n`);
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });

    const written = JSON.parse(await readFile(hooksFile, "utf8"));
    expect(written.version).toBe(3);
    expect(written.extra).toEqual({ keep: true });
    expect(written.hooks.Stop[0]).toEqual(userDoc.hooks.Stop[0]);
    expect(written.hooks.SessionEnd).toEqual(userDoc.hooks.SessionEnd);
    expect(written.hooks.Stop[1].hooks).toHaveLength(1);
  });

  it("treats a retried install as a no-op and refuses a different event for the same id", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    const before = await readFile(hooksFile);
    const again = await hooks.install({
      hook_id: "stop",
      event: "Stop",
      delivery: { mode: "local_buffer" },
    });
    expect(again.changed).toBe(false);
    expect(await readFile(hooksFile)).toEqual(before);

    await expect(
      hooks.install({ hook_id: "stop", event: "SessionEnd", delivery: { mode: "local_buffer" } }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
  });

  it("reports a dry run without writing the file or a ledger row", async () => {
    const hooks = make();
    const result = await hooks.install({
      hook_id: "stop",
      event: "Stop",
      delivery: { mode: "local_buffer" },
      dry_run: true,
    });
    expect(result.changed).toBe(true);
    expect(result.dry_run).toBe(true);
    expect(result.changes.length).toBeGreaterThan(0);
    await expect(readFile(hooksFile)).rejects.toMatchObject({ code: "ENOENT" });
    expect(db.queue.getHook("stop")).toBeNull();
  });

  it("refuses corrupted JSON", async () => {
    await writeFile(hooksFile, "{ not json");
    const hooks = make();
    await expect(
      hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } }),
    ).rejects.toMatchObject({ code: "hook_config_corrupted" });
  });

  it("restores the original bytes when the file was not touched after install", async () => {
    const original = { hooks: { Stop: [{ hooks: [{ type: "command", command: "user-stop" }] }] } };
    await writeFile(hooksFile, `${JSON.stringify(original, null, 2)}\n`);
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    const removed = await hooks.remove("stop", false);
    expect(removed).toEqual({ hook_id: "stop", removed: true, purged_count: 0 });
    expect(JSON.parse(await readFile(hooksFile, "utf8"))).toEqual(original);
    expect(db.queue.getHook("stop")?.stage).toBe("removed");
    expect((await hooks.remove("stop", false)).removed).toBe(false);
  });

  it("restores the original bytes through a rename when the install fails after the write", async () => {
    const original = { hooks: { Stop: [{ hooks: [{ type: "command", command: "user-stop" }] }] } };
    const originalBytes = Buffer.from(`${JSON.stringify(original, null, 2)}\n`, "utf8");
    await writeFile(hooksFile, originalBytes);
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    const writeRow = db.queue.upsertHook.bind(db.queue);
    let calls = 0;
    const spy = vi.spyOn(db.queue, "upsertHook").mockImplementation((row) => {
      calls += 1;
      if (calls === 2) throw new Error("ledger write failed");
      writeRow(row);
    });
    try {
      await expect(
        hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } }),
      ).rejects.toThrow("ledger write failed");
    } finally {
      spy.mockRestore();
    }
    // The handler written by this attempt is gone and the original bytes are back, with no
    // temp file left behind.
    expect(await readFile(hooksFile)).toEqual(originalBytes);
    expect((await readdir(codexHome)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("removes the file this install created", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    await hooks.remove("stop", false);
    await expect(readFile(hooksFile)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("removes only its handler after a user edit", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    const edited = JSON.parse(await readFile(hooksFile, "utf8"));
    edited.hooks.Stop.unshift({ hooks: [{ type: "command", command: "user-added" }] });
    await writeFile(hooksFile, `${JSON.stringify(edited, null, 2)}\n`);

    await hooks.remove("stop", false);
    const after = JSON.parse(await readFile(hooksFile, "utf8"));
    expect(after.hooks.Stop).toHaveLength(1);
    expect(after.hooks.Stop[0].hooks[0].command).toBe("user-added");
  });

  it("does not resurrect an earlier hook when the later one is uninstalled", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    await hooks.install({
      hook_id: "session-end",
      event: "SessionEnd",
      delivery: { mode: "local_buffer" },
    });
    await hooks.remove("stop", false);
    await hooks.remove("session-end", false);
    // Both handlers came from a file the adapter created, so the file goes with them.
    await expect(readFile(hooksFile)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reports hook_not_found for an unknown id", async () => {
    const hooks = make();
    await expect(hooks.remove("missing", false)).rejects.toBeInstanceOf(RsiError);
    await expect(hooks.remove("missing", false)).rejects.toMatchObject({ code: "hook_not_found" });
  });

  it("purges only the removed hook's buffer on request", async () => {
    const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
    await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
    db.queue.insertSpoolEvent({
      eventId: "evt-1",
      hookId: "stop",
      sourceId: SOURCE,
      sessionId: "sess-1",
      observedAt: "2026-12-02T09:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });
    const removed = await hooks.remove("stop", true);
    expect(removed.purged_count).toBe(1);
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toEqual([]);
  });

  describe("status", () => {
    it("maps untrusted to pending_trust and a matching trusted_hash to active", async () => {
      const trusted = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
      await trusted.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });

      const pending = await trusted.status();
      expect(pending.hooks[0]).toMatchObject({
        status: "pending_trust",
        trust_status: "untrusted",
        action_required: "trust_hook",
      });

      await writeFile(
        tomlFile,
        `[hooks.state.'${hooksFile}:stop:0:0']\ntrusted_hash = "sha256:abc"\n`,
      );
      const live = await trusted.status();
      expect(live.hooks[0]).toMatchObject({ status: "active", trust_status: "trusted" });
      expect(live.hooks[0]?.action_required).toBeUndefined();
    });

    it("distinguishes a modified handler from an untrusted one", async () => {
      const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
      await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
      await writeFile(
        tomlFile,
        `[hooks.state.'${hooksFile}:stop:0:0']\ntrusted_hash = "sha256:stale"\n`,
      );
      const result = await hooks.status();
      expect(result.hooks[0]).toMatchObject({
        status: "pending_trust",
        trust_status: "modified",
      });
    });

    it("reports a disabled handler as broken", async () => {
      const hooks = make({
        appServer: lister({
          data: [{ hooks: [liveHook({ enabled: false, trustStatus: "trusted" })] }],
        }),
      });
      await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
      const result = await hooks.status();
      expect(result.hooks[0]).toMatchObject({ status: "broken" });
      expect(result.hooks[0]?.action_required).toContain("Fix");
    });

    it("reports not_installed after removal", async () => {
      const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
      await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
      await hooks.remove("stop", false);
      const result = await hooks.status();
      expect(result.hooks[0]).toMatchObject({
        status: "not_installed",
        trust_status: "unknown",
        current_hash: "",
      });
    });

    it("settles a pending intent from the disk digest", async () => {
      const hooks = make({ appServer: lister({ data: [{ hooks: [liveHook()] }] }) });
      await hooks.install({ hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } });
      const row = db.queue.getHook("stop");
      db.queue.upsertHook({ ...row!, stage: "pending" });
      const result = await hooks.status();
      expect(result.hooks[0]?.status).not.toBe("not_installed");
      expect(db.queue.getHook("stop")?.stage).toBe("installed");
    });
  });

  it("parses trusted_hash entries from config.toml", async () => {
    await writeFile(
      tomlFile,
      [
        'model = "gpt-5"',
        "[hooks.state.'/a/hooks.json:stop:0:0']",
        'trusted_hash = "sha256:one"',
        "[hooks.state.'/a/hooks.json:session_end:0:0']",
        'trusted_hash = "sha256:two"',
        "[other]",
        'trusted_hash = "sha256:three"',
      ].join("\n"),
    );
    const hashes = readTrustedHashes(tomlFile);
    expect(hashes.get("/a/hooks.json:stop:0:0")).toBe("sha256:one");
    expect(hashes.get("/a/hooks.json:session_end:0:0")).toBe("sha256:two");
    expect(hashes.has("other")).toBe(false);
    expect(hashes.size).toBe(2);
  });

  describe("shimHandlerCommand", () => {
    it("quotes a POSIX path with spaces and keeps the marker as tokens", () => {
      const handler = shimHandlerCommand({
        nodePath: "/usr/bin/node",
        adapterPath: "/opt/rsi adapter/dist/bin.js",
        stateDir: "/home/dev/.penguin/rsi",
        hookId: "stop",
        sourceId: SOURCE,
      });
      expect(handler.command).toContain(`'/opt/rsi adapter/dist/bin.js'`);
      expect(handler.command).toContain("'--hook-id' 'stop'");
      expect(handler.command).toContain(`'--source-id' '${SOURCE}'`);
      expect(handler.command).toContain("'--state-dir' '/home/dev/.penguin/rsi'");
      expect(handler.command).not.toContain("--profile");
      expect(hasHookMarker(handler.command, "stop", SOURCE)).toBe(true);
    });

    it("escapes a single quote inside a POSIX argument", () => {
      const handler = shimHandlerCommand({
        nodePath: "/usr/bin/node",
        adapterPath: "/opt/it's/bin.js",
        stateDir: "/s",
        hookId: "stop",
        sourceId: SOURCE,
      });
      expect(handler.command).toContain(`'/opt/it'\\''s/bin.js'`);
    });

    it("quotes the Windows command and carries the owner marker", () => {
      const handler = shimHandlerCommand({
        nodePath: "C:\\Program Files\\nodejs\\node.exe",
        adapterPath: "C:\\rsi\\bin.js",
        stateDir: "C:\\state\\dev",
        hookId: "session-end",
        sourceId: SOURCE,
      });
      expect(handler.commandWindows).toContain(`"C:\\Program Files\\nodejs\\node.exe"`);
      expect(handler.commandWindows).toContain(`"--source-id" "${SOURCE}"`);
      expect(hasHookMarker(handler.commandWindows, "session-end", SOURCE)).toBe(true);
    });
  });

  describe("hasHookMarker", () => {
    it("requires both the hook id and the source id, never a substring", () => {
      const both = `node x hook --hook-id stop --source-id ${SOURCE}`;
      expect(hasHookMarker(both, "stop", SOURCE)).toBe(true);
      expect(
        hasHookMarker(`node x hook --hook-id "stop" --source-id "${SOURCE}"`, "stop", SOURCE),
      ).toBe(true);
      expect(hasHookMarker("node x hook --hook-id stop", "stop", SOURCE)).toBe(false);
      expect(hasHookMarker(both, "stop", "another-source")).toBe(false);
      expect(
        hasHookMarker("node x hook --hook-id stop-extra --source-id src-1", "stop", SOURCE),
      ).toBe(false);
      expect(hasHookMarker("node x hook --hook-id --source-id src-1", "stop", SOURCE)).toBe(false);
      expect(hasHookMarker("node x hook", "stop", SOURCE)).toBe(false);
    });
  });
});
