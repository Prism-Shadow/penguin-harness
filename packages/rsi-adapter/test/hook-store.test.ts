/**
 * The hook ledger and the spool table.
 *
 * - A spool event is keyed by `event_id`: the same shim delivery twice inserts once and reports
 *   the duplicate, so a restarted daemon can re-scan `ready/` without double-counting.
 * - Pending events are listed oldest first with a limit; consuming one hides it from the list
 *   while its row and bytes stay counted until quota reclamation.
 * - A hook's pending count and a targeted purge touch only that hook's unconsumed events; other
 *   hooks and already-consumed rows are untouched.
 * - A hook row round-trips every install detail (before/after digests, an originally absent file,
 *   backup path, marker, stage); an uninstalled hook stays readable as `removed`.
 * - Opening the same state directory again re-runs migrations without error.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import type { HookRow, SpoolEventInput } from "../src/queue/store.js";

const SOURCE = "src-1";

function spoolEvent(overrides: Partial<SpoolEventInput> = {}): SpoolEventInput {
  return {
    eventId: "evt-1",
    hookId: "stop",
    sourceId: SOURCE,
    sessionId: "sess-1",
    observedAt: "2026-12-02T10:00:00.000Z",
    transcriptPath: null,
    payloadJson: '{"hook_event_name":"Stop"}',
    ...overrides,
  };
}

function hookRow(overrides: Partial<HookRow> = {}): HookRow {
  return {
    hookId: "stop",
    sourceId: SOURCE,
    event: "Stop",
    configPath: "/home/dev/.codex/hooks.json",
    marker: "--hook-id stop",
    trustKey: "/home/dev/.codex/hooks.json:stop:0:0",
    command: "node shim.js hook --hook-id stop",
    configBeforeSha256: "sha256:before",
    configBeforeAbsent: false,
    configAfterSha256: null,
    backupPath: "/state/backups/hooks/hooks.json.stop",
    stage: "pending",
    isManaged: false,
    createdAt: "2026-12-02T09:00:00.000Z",
    updatedAt: "2026-12-02T09:00:00.000Z",
    ...overrides,
  };
}

describe("hook ledger and spool storage", () => {
  let dir: string;
  let db: AdapterDatabase;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "rsi-hook-store-"));
    db = openAdapterDatabase(dir);
  });

  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  describe("spool", () => {
    it("inserts an event once and reports the duplicate", () => {
      expect(db.queue.insertSpoolEvent(spoolEvent())).toBe(true);
      expect(db.queue.insertSpoolEvent(spoolEvent())).toBe(false);
      expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toHaveLength(1);
    });

    it("lists pending events oldest first with a limit", () => {
      db.queue.insertSpoolEvent(
        spoolEvent({ eventId: "evt-b", observedAt: "2026-12-02T10:02:00.000Z" }),
      );
      db.queue.insertSpoolEvent(
        spoolEvent({ eventId: "evt-a", observedAt: "2026-12-02T10:01:00.000Z" }),
      );
      db.queue.insertSpoolEvent(
        spoolEvent({ eventId: "evt-c", observedAt: "2026-12-02T10:03:00.000Z" }),
      );
      const page = db.queue.listPendingSpoolEvents(SOURCE, 2);
      expect(page.map((e) => e.eventId)).toEqual(["evt-a", "evt-b"]);
      expect(page[0]).toMatchObject({
        hookId: "stop",
        sessionId: "sess-1",
        payloadJson: expect.stringContaining("Stop"),
      });
    });

    it("hides a consumed event from the pending list", () => {
      db.queue.insertSpoolEvent(spoolEvent());
      db.queue.markSpoolConsumed("evt-1", "2026-12-02T10:05:00.000Z");
      expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toEqual([]);
      expect(db.queue.insertSpoolEvent(spoolEvent())).toBe(false);
    });

    it("counts only unconsumed bytes in the usage total", () => {
      const before = db.queue.queueUsage(SOURCE).totalBytes;
      db.queue.insertSpoolEvent(spoolEvent());
      const withEvent = db.queue.queueUsage(SOURCE).totalBytes;
      expect(withEvent).toBeGreaterThan(before);
      db.queue.markSpoolConsumed("evt-1", "2026-12-02T10:05:00.000Z");
      expect(db.queue.queueUsage(SOURCE).totalBytes).toBe(before);
    });

    it("counts pending events per hook only", () => {
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-1", hookId: "stop" }));
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-2", hookId: "stop" }));
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-3", hookId: "session-end" }));
      db.queue.markSpoolConsumed("evt-2", "2026-12-02T10:05:00.000Z");
      expect(db.queue.countPendingSpoolForHook("stop")).toBe(1);
      expect(db.queue.countPendingSpoolForHook("session-end")).toBe(1);
      expect(db.queue.countPendingSpoolForHook("unknown")).toBe(0);
    });

    it("purges only one hook's unconsumed events", () => {
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-1", hookId: "stop" }));
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-2", hookId: "stop" }));
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-3", hookId: "session-end" }));
      db.queue.insertSpoolEvent(spoolEvent({ eventId: "evt-4", hookId: "stop" }));
      db.queue.markSpoolConsumed("evt-4", "2026-12-02T10:05:00.000Z");
      expect(db.queue.purgeSpoolForHook("stop")).toBe(2);
      expect(db.queue.countPendingSpoolForHook("session-end")).toBe(1);
      expect(db.queue.purgeSpoolForHook("stop")).toBe(0);
    });
  });

  describe("hooks", () => {
    it("round-trips an install row, including an originally absent config", () => {
      db.queue.upsertHook(hookRow({ configBeforeAbsent: true, configBeforeSha256: null }));
      const read = db.queue.getHook("stop");
      expect(read).toEqual(hookRow({ configBeforeAbsent: true, configBeforeSha256: null }));
    });

    it("updates a row in place and lists by source", () => {
      db.queue.upsertHook(hookRow());
      db.queue.upsertHook(
        hookRow({
          stage: "installed",
          configAfterSha256: "sha256:after",
          trustKey: "/home/dev/.codex/hooks.json:stop:0:1",
          isManaged: true,
          updatedAt: "2026-12-02T09:10:00.000Z",
        }),
      );
      db.queue.upsertHook(
        hookRow({ hookId: "session-end", event: "SessionEnd", sourceId: "src-2" }),
      );
      const rows = db.queue.listHooks(SOURCE);
      expect(rows.map((r) => r.hookId)).toEqual(["stop"]);
      expect(rows[0]).toMatchObject({
        stage: "installed",
        configAfterSha256: "sha256:after",
        trustKey: "/home/dev/.codex/hooks.json:stop:0:1",
        isManaged: true,
      });
    });

    it("keeps an uninstalled hook readable as removed", () => {
      db.queue.upsertHook(hookRow({ stage: "installed" }));
      db.queue.upsertHook(hookRow({ stage: "removed" }));
      expect(db.queue.getHook("stop")?.stage).toBe("removed");
      expect(db.queue.listHooks(SOURCE)).toHaveLength(1);
    });

    it("returns null for an unknown hook", () => {
      expect(db.queue.getHook("missing")).toBeNull();
    });
  });

  it("reopens the same state directory without rerunning work", async () => {
    db.queue.upsertHook(hookRow());
    db.close();
    db = openAdapterDatabase(dir);
    expect(db.queue.getHook("stop")?.hookId).toBe("stop");
  });
});
